import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import {
  CART_MAX, normalizeCartInput, cartTotals, listCartLines, addCartLine, removeCartLines, mergeCartLines,
  buildCart, bundleOrderStatements, runOrderBatch,
} from "../src/cart.js";

const now = 1_800_000_000;

const memory = () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE lots (id TEXT PRIMARY KEY, seller_id TEXT, title TEXT, status TEXT, listing_type TEXT, current_bid INTEGER, effective_price_cents INTEGER, image_keys TEXT, quantity INTEGER);
    CREATE TABLE reservations (id TEXT, lot_id TEXT, buyer_id TEXT, status TEXT, expires_at INTEGER);
    CREATE TABLE orders (
      id TEXT PRIMARY KEY, lot_id TEXT NOT NULL, buyer_id TEXT NOT NULL, seller_id TEXT NOT NULL, amount INTEGER NOT NULL, fee INTEGER NOT NULL,
      shipping INTEGER, shipping_type TEXT, total INTEGER NOT NULL, source TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER, updated_at INTEGER,
      ship_name TEXT, ship_line1 TEXT, ship_line2 TEXT, ship_city TEXT, ship_state TEXT, ship_zip TEXT, ship_country TEXT, checkout_completed_at INTEGER,
      subtotal INTEGER, discount INTEGER, discount_percent INTEGER, item_count INTEGER, stock_line INTEGER
    );
    CREATE TABLE order_items (id TEXT PRIMARY KEY, order_id TEXT NOT NULL, lot_id TEXT NOT NULL, price INTEGER NOT NULL, position INTEGER, title TEXT NOT NULL, image_keys TEXT, created_at INTEGER);
  `);
  db.exec(readFileSync(new URL("../migrations/0055_cart.sql", import.meta.url), "utf8"));
  db.exec(readFileSync(new URL("../migrations/0057_cart_save_qty.sql", import.meta.url), "utf8"));
  return db;
};
const lot = (db, id, seller, price, extra = {}) =>
  db.prepare("INSERT INTO lots (id, seller_id, title, status, listing_type, current_bid, image_keys) VALUES (?, ?, ?, ?, ?, ?, '[]')")
    .run(id, seller, extra.title || `Item ${id}`, extra.status || "active", extra.type || "fixed", price);
const envOf = (db) => ({ DB: makeD1(db) });

// A stand-in for the bundle quote with the same fee rule (5% + 70c) and a flat $5 shipping per seller.
const fee = (c) => Math.round(c * 0.05) + 70;
const fakeQuote = (db) => async (sellerId, ids) => {
  const rows = ids.map((id) => db.prepare("SELECT * FROM lots WHERE id = ?").get(id));
  const gone = rows.filter((l) => l.status !== "active");
  if (gone.length) return { error: `${gone[0].title} is no longer available`, status: 409, unavailable_ids: gone.map((g) => g.id) };
  if (sellerId === "away") return { error: "This seller is away until Dec 20", status: 409 };
  const lots = rows.map((l) => ({ ...l, _unit: l.current_bid, _list: l.current_bid }));
  const subtotal = lots.reduce((n, l) => n + l._unit, 0);
  const pct = lots.length >= 2 ? 10 : 0;
  const discount = Math.round(subtotal * pct / 100);
  const item_price = subtotal - discount;
  const shipping = 500;
  const quote = { item_count: lots.length, subtotal, discount_percent: pct, discount, item_price, fee: fee(item_price), shipping, shipping_type: "flat", shipping_label: "Shipping $5.00", total: item_price + fee(item_price) + shipping, items: lots.map((l) => ({ id: l.id, title: l.title, price: l._unit })) };
  return { quote, lots, seller: { id: sellerId, name: sellerId } };
};

test("browser input is cleaned: strings only, no repeats, capped", () => {
  const many = Array.from({ length: 80 }, (_, i) => ({ lot_id: `l${i}` }));
  assert.equal(normalizeCartInput(many).length, CART_MAX);
  assert.deepEqual(normalizeCartInput([{ lot_id: "a", variant_id: "v1" }, "a", { lot_id: 5 }, null, { lot_id: "b" }]), [{ lot_id: "a", variant_id: "v1" }, { lot_id: "b", variant_id: null }]);
  assert.deepEqual(normalizeCartInput("nope"), []);
});

test("grand total adds up every seller that is ready, and leaves out a blocked seller", () => {
  const g = (p, ship) => ({ quote: { item_count: 1, subtotal: p, discount: 0, item_price: p, fee: fee(p), shipping: ship, total: p + fee(p) + ship } });
  const t = cartTotals([g(2000, 500), g(3000, 0), { error: "away", members: [] }]);
  assert.equal(t.order_count, 2);
  assert.equal(t.item_count, 2);
  assert.equal(t.item_price, 5000);
  assert.equal(t.fee, fee(2000) + fee(3000));
  assert.equal(t.shipping, 500);
  assert.equal(t.total, 5000 + fee(2000) + fee(3000) + 500);
  assert.equal(cartTotals([]).total, 0);
});

test("the cart holds 50 items, a repeat add is fine, and a 51st is refused", async () => {
  const db = memory();
  const env = envOf(db);
  for (let i = 0; i < CART_MAX; i++) assert.equal((await addCartLine(env, now + i, "u1", `l${i}`, null)).ok, true);
  assert.equal((await addCartLine(env, now, "u1", "l0", "v9")).ok, true);
  assert.equal((await listCartLines(env, "u1")).find((l) => l.lot_id === "l0").variant_id, "v9");
  assert.equal((await addCartLine(env, now, "u1", "extra", null)).full, true);
  assert.equal((await listCartLines(env, "u1")).length, CART_MAX);
  assert.equal((await addCartLine(env, now, "u2", "extra", null)).ok, true); // other shoppers have their own cart
  await removeCartLines(env, "u1", ["l1"]);
  assert.equal((await addCartLine(env, now, "u1", "extra", null)).ok, true);
});

test("signing in merges the browser cart: real, active, fixed-price items that are not yours", async () => {
  const db = memory();
  const env = envOf(db);
  lot(db, "ok1", "s1", 1000); lot(db, "ok2", "s2", 2000); lot(db, "mine", "u1", 500);
  lot(db, "sold", "s1", 500, { status: "sold" }); lot(db, "auc", "s1", 500, { type: "auction" });
  await addCartLine(env, now, "u1", "ok1", null);
  const r = await mergeCartLines(env, now, "u1", [{ lot_id: "ok1" }, { lot_id: "ok2" }, { lot_id: "mine" }, { lot_id: "sold" }, { lot_id: "auc" }, { lot_id: "ghost" }]);
  assert.equal(r.added, 1);
  assert.equal(r.skipped, 4);
  assert.deepEqual((await listCartLines(env, "u1")).map((l) => l.lot_id).sort(), ["ok1", "ok2"]);
  assert.deepEqual(await mergeCartLines(env, now, "u1", []), { added: 0, skipped: 0 });
});

test("the cart is split by seller, each with its own subtotal, shipping and bundle discount", async () => {
  const db = memory();
  const env = envOf(db);
  lot(db, "a1", "s1", 2000); lot(db, "a2", "s1", 1000); lot(db, "b1", "s2", 4000);
  for (const id of ["a1", "b1", "a2"]) await addCartLine(env, now, "u1", id, null);
  const cart = await buildCart(env, "u1", { quoteGroup: fakeQuote(db) });
  assert.equal(cart.groups.length, 2);
  const [g1, g2] = cart.groups;
  assert.equal(g1.seller_id, "s1");
  assert.equal(g1.quote.item_count, 2);
  assert.equal(g1.quote.subtotal, 3000);
  assert.equal(g1.quote.discount, 300); // 10% for two items from the same seller
  assert.equal(g2.quote.item_count, 1);
  assert.equal(g2.quote.discount, 0);
  assert.equal(cart.totals.order_count, 2);
  assert.equal(cart.totals.shipping, 1000);
  assert.equal(cart.totals.total, g1.quote.total + g2.quote.total);
  assert.equal(cart.count, 3);
  assert.deepEqual(cart.removed, []);
});

test("sold, ended, deleted and own items leave the cart with a plain note; a blocked seller stays", async () => {
  const db = memory();
  const env = envOf(db);
  lot(db, "ok", "s1", 1000, { title: "Blue vase" });
  lot(db, "sold", "s1", 1000, { title: "Red lamp", status: "sold" });
  lot(db, "ended", "s2", 1000, { title: "Old clock", status: "ended" });
  lot(db, "mine", "u1", 1000, { title: "My chair" });
  lot(db, "away1", "away", 1000, { title: "Quilt" });
  for (const id of ["ok", "sold", "ended", "mine", "away1", "ghost"]) await addCartLine(env, now, "u1", id, null);
  const cart = await buildCart(env, "u1", { quoteGroup: fakeQuote(db) });
  const notes = Object.fromEntries(cart.removed.map((r) => [r.lot_id, r.note]));
  assert.equal(notes.sold, "Red lamp sold, so we took it out of your cart.");
  assert.match(notes.ended, /Old clock isn't available any more/);
  assert.match(notes.mine, /your own listing/);
  assert.ok(notes.ghost);
  assert.equal(cart.groups.length, 2);
  assert.equal(cart.groups.find((g) => g.seller_id === "s1").quote.item_count, 1);
  assert.equal(cart.groups.find((g) => g.seller_id === "away").error, "This seller is away until Dec 20");
  assert.deepEqual((await listCartLines(env, "u1")).map((l) => l.lot_id).sort(), ["away1", "ok"]);
  assert.equal(cart.totals.order_count, 1);
});

test("an item that sells while the quote is built is dropped and the rest is quoted again", async () => {
  const db = memory();
  const env = envOf(db);
  lot(db, "x1", "s1", 1000); lot(db, "x2", "s1", 2000);
  await addCartLine(env, now, "u1", "x1", null);
  await addCartLine(env, now, "u1", "x2", null);
  let first = true;
  const quoteGroup = async (...a) => {
    if (first) { first = false; db.prepare("UPDATE lots SET status = 'sold' WHERE id = 'x2'").run(); }
    return fakeQuote(db)(...a);
  };
  const cart = await buildCart(env, "u1", { quoteGroup });
  assert.equal(cart.groups[0].quote.item_count, 1);
  assert.equal(cart.groups[0].quote.subtotal, 1000);
  assert.equal(cart.removed.length, 1);
  assert.match(cart.removed[0].note, /sold, so we took it out/);
});

const placeAll = async (db, buyer = "u1") => {
  const env = envOf(db);
  const cart = await buildCart(env, buyer, { quoteGroup: fakeQuote(db), persist: false });
  const ready = cart.groups.filter((g) => !g.error);
  const built = ready.map((g) => bundleOrderStatements(env, now, { lots: g.lots, seller: g.seller, buyerId: buyer, quote: g.quote, address: { name: "A B", line1: "1 Main", city: "Austin", state: "TX", zip: "78701", country: "US" }, source: "cart" }));
  return { env, cart, built };
};

test("checkout makes one order per seller in one batch, priced from the server quote", async () => {
  const db = memory();
  lot(db, "a1", "s1", 2000); lot(db, "a2", "s1", 1000); lot(db, "b1", "s2", 4000);
  const env0 = envOf(db);
  for (const id of ["a1", "a2", "b1"]) await addCartLine(env0, now, "u1", id, null);
  const { env, cart, built } = await placeAll(db);
  const ran = await runOrderBatch(env, built.flatMap((b) => b.stmts));
  assert.deepEqual(ran, { ok: true });
  const orders = db.prepare("SELECT * FROM orders ORDER BY seller_id").all();
  assert.equal(orders.length, 2);
  assert.deepEqual(orders.map((o) => [o.seller_id, o.source, o.status, o.item_count]), [["s1", "cart", "pending", 2], ["s2", "cart", "pending", 1]]);
  assert.equal(orders[0].amount, 2700);
  assert.equal(orders[0].discount, 300);
  assert.equal(orders[1].total, cart.groups[1].quote.total);
  assert.equal(orders[0].total + orders[1].total, cart.totals.total);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM order_items").get().n, 3);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM lots WHERE status = 'sold'").get().n, 3);
});

test("race: if one item sells after the quote, no order is created for any seller", async () => {
  const db = memory();
  lot(db, "a1", "s1", 2000); lot(db, "b1", "s2", 4000); lot(db, "c1", "s3", 1500);
  const env0 = envOf(db);
  for (const id of ["a1", "b1", "c1"]) await addCartLine(env0, now, "u1", id, null);
  const { env, built } = await placeAll(db);
  // Another buyer gets b1 first.
  db.prepare("UPDATE lots SET status = 'sold' WHERE id = 'b1'").run();
  const ran = await runOrderBatch(env, built.flatMap((b) => b.stmts));
  assert.deepEqual(ran, { conflict: true });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM orders").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM order_items").get().n, 0);
  assert.deepEqual(db.prepare("SELECT id, status FROM lots ORDER BY id").all().map((l) => [l.id, l.status]), [["a1", "active"], ["b1", "sold"], ["c1", "active"]]);
});

test("race: two shoppers check out the same item at once and only one order exists", async () => {
  const db = memory();
  lot(db, "hot", "s1", 3000);
  const env0 = envOf(db);
  await addCartLine(env0, now, "u1", "hot", null);
  await addCartLine(env0, now, "u2", "hot", null);
  const one = await placeAll(db, "u1");
  const two = await placeAll(db, "u2");
  assert.deepEqual(await runOrderBatch(one.env, one.built.flatMap((b) => b.stmts)), { ok: true });
  assert.deepEqual(await runOrderBatch(two.env, two.built.flatMap((b) => b.stmts)), { conflict: true });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM orders").get().n, 1);
  assert.equal(db.prepare("SELECT buyer_id FROM orders").get().buyer_id, "u1");
  const after = await buildCart(envOf(db), "u2", { quoteGroup: fakeQuote(db) });
  assert.equal(after.groups.length, 0);
  assert.match(after.removed[0].note, /sold, so we took it out/);
});

test("a price that changed after the quote is a conflict too (the order only takes the quoted price)", async () => {
  const db = memory();
  lot(db, "p1", "s1", 2000);
  await addCartLine(envOf(db), now, "u1", "p1", null);
  const { env, built } = await placeAll(db);
  db.prepare("UPDATE lots SET current_bid = 2500 WHERE id = 'p1'").run();
  assert.deepEqual(await runOrderBatch(env, built.flatMap((b) => b.stmts)), { conflict: true });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM orders").get().n, 0);
});
