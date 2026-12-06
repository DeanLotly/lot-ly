import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import {
  CART_MAX, SAVED_MAX, SAVED_FULL_MSG, addCartLine, listCartLines, setCartSaved, setCartQty,
  buildCart, bundleOrderStatements, runOrderBatch, countUnits, isSaved, mergeCartLines,
} from "../src/cart.js";
import { cartPriceDropNote, priceDropEventKey, underDropCap, DROP_NOTE_CAP, isMeaningfulDrop } from "../src/price-drop.js";

const now = 1_800_000_000;

const memory = () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE lots (
      id TEXT PRIMARY KEY, seller_id TEXT, title TEXT, status TEXT, listing_type TEXT,
      current_bid INTEGER, effective_price_cents INTEGER, image_keys TEXT, quantity INTEGER, variant_dims TEXT
    );
    CREATE TABLE reservations (id TEXT, lot_id TEXT, buyer_id TEXT, status TEXT, expires_at INTEGER, quantity INTEGER, variant_id TEXT);
    CREATE TABLE orders (
      id TEXT PRIMARY KEY, lot_id TEXT NOT NULL, buyer_id TEXT NOT NULL, seller_id TEXT NOT NULL, amount INTEGER NOT NULL, fee INTEGER NOT NULL,
      shipping INTEGER, shipping_type TEXT, total INTEGER NOT NULL, source TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER, updated_at INTEGER,
      ship_name TEXT, ship_line1 TEXT, ship_line2 TEXT, ship_city TEXT, ship_state TEXT, ship_zip TEXT, ship_country TEXT, checkout_completed_at INTEGER,
      subtotal INTEGER, discount INTEGER, discount_percent INTEGER, item_count INTEGER, stock_line INTEGER
    );
    CREATE TABLE order_items (
      id TEXT PRIMARY KEY, order_id TEXT NOT NULL, lot_id TEXT NOT NULL, price INTEGER NOT NULL, position INTEGER, title TEXT NOT NULL, image_keys TEXT, created_at INTEGER,
      variant_id TEXT, variant_label TEXT, quantity INTEGER, unit_price INTEGER, stock_line INTEGER
    );
  `);
  db.exec(readFileSync(new URL("../migrations/0055_cart.sql", import.meta.url), "utf8"));
  db.exec(readFileSync(new URL("../migrations/0057_cart_save_qty.sql", import.meta.url), "utf8"));
  return db;
};
const lot = (db, id, seller, price, extra = {}) =>
  db.prepare("INSERT INTO lots (id, seller_id, title, status, listing_type, current_bid, effective_price_cents, image_keys, quantity) VALUES (?, ?, ?, ?, ?, ?, ?, '[]', ?)")
    .run(id, seller, extra.title || `Item ${id}`, extra.status || "active", extra.type || "fixed", price, extra.effective != null ? extra.effective : price, extra.quantity != null ? extra.quantity : null);
const envOf = (db) => ({ DB: makeD1(db) });

const fee = (c) => Math.round(c * 0.05) + 70;
const fakeQuote = (db) => async (sellerId, ids, _variants, quantities = {}) => {
  const rows = ids.map((id) => db.prepare("SELECT * FROM lots WHERE id = ?").get(id));
  const gone = rows.filter((l) => l.status !== "active");
  if (gone.length) return { error: `${gone[0].title} is no longer available`, status: 409, unavailable_ids: gone.map((g) => g.id) };
  const lots = rows.map((l) => {
    const qty = Math.max(1, Math.round(Number(quantities[l.id]) || 1));
    const stock = l.quantity != null ? Number(l.quantity) : null;
    if (stock != null && qty > stock) return { error: true, id: l.id, title: l.title, stock };
    return { ...l, _unit: l.effective_price_cents != null ? l.effective_price_cents : l.current_bid, _list: l.current_bid, _qty: qty, _stock: stock };
  });
  const blocked = lots.find((l) => l.error);
  if (blocked) return { error: `Only ${blocked.stock} left of ${blocked.title}`, code: "out_of_stock", status: 409, lot_id: blocked.id, stock: blocked.stock, unavailable_ids: blocked.stock < 1 ? [blocked.id] : [] };
  const units = lots.reduce((n, l) => n + l._qty, 0);
  const subtotal = lots.reduce((n, l) => n + l._unit * l._qty, 0);
  const pct = units >= 2 ? 10 : 0;
  const discount = Math.round(subtotal * pct / 100);
  const item_price = subtotal - discount;
  const shipping = 500;
  const quote = {
    item_count: units, subtotal, discount_percent: pct, discount, item_price, fee: fee(item_price), shipping, shipping_type: "flat",
    shipping_label: "Shipping $5.00", total: item_price + fee(item_price) + shipping,
    items: lots.map((l) => ({ id: l.id, title: l.title, price: l._unit * l._qty, unit_price: l._unit, qty: l._qty, max_qty: l._stock || 1 })),
  };
  return { quote, lots, seller: { id: sellerId, name: sellerId } };
};

test("a line can move to Saved for later and back, and saved items are left out of totals", async () => {
  const db = memory();
  const env = envOf(db);
  lot(db, "a1", "s1", 2000); lot(db, "a2", "s1", 3000);
  await addCartLine(env, now, "u1", "a1", null);
  await addCartLine(env, now, "u1", "a2", null);
  assert.equal((await setCartSaved(env, now, "u1", "a2", true)).ok, true);
  const lines = await listCartLines(env, "u1");
  assert.equal(isSaved(lines.find((l) => l.lot_id === "a2")), true);
  assert.equal(isSaved(lines.find((l) => l.lot_id === "a1")), false);
  const cart = await buildCart(env, "u1", { quoteGroup: fakeQuote(db) });
  assert.equal(cart.groups.length, 1);
  assert.equal(cart.groups[0].quote.item_count, 1);
  assert.equal(cart.groups[0].quote.subtotal, 2000);
  assert.equal(cart.saved.length, 1);
  assert.equal(cart.saved[0].lot_id, "a2");
  assert.equal(cart.saved[0].price, 3000);
  assert.equal(cart.count, 1);
  assert.equal(cart.totals.item_count, 1);
  assert.equal((await setCartSaved(env, now, "u1", "a2", false)).ok, true);
  const back = await buildCart(env, "u1", { quoteGroup: fakeQuote(db) });
  assert.equal(back.saved.length, 0);
  assert.equal(back.count, 2);
  assert.equal(back.groups[0].quote.subtotal, 5000);
  assert.equal(back.groups[0].quote.discount, 500);
});

test("adding an item that was saved for later moves it back into the cart", async () => {
  const db = memory();
  const env = envOf(db);
  lot(db, "a1", "s1", 2000);
  await addCartLine(env, now, "u1", "a1", null);
  await setCartSaved(env, now, "u1", "a1", true);
  assert.equal((await addCartLine(env, now, "u1", "a1", null)).ok, true);
  const lines = await listCartLines(env, "u1");
  assert.equal(lines.length, 1);
  assert.equal(isSaved(lines[0]), false);
});

test("a sold saved item is removed with a Saved for later note and does not block the cart total", async () => {
  const db = memory();
  const env = envOf(db);
  lot(db, "ok", "s1", 2000, { title: "Blue vase" });
  lot(db, "gone", "s1", 1500, { title: "Red lamp", status: "sold" });
  await addCartLine(env, now, "u1", "ok", null);
  await addCartLine(env, now, "u1", "gone", null);
  await setCartSaved(env, now, "u1", "gone", true);
  const cart = await buildCart(env, "u1", { quoteGroup: fakeQuote(db) });
  assert.equal(cart.groups[0].quote.subtotal, 2000);
  assert.equal(cart.saved.length, 0);
  assert.equal(cart.removed[0].scope, "saved");
  assert.equal(cart.removed[0].note, "Red lamp sold, so we took it out of Saved for later.");
  assert.deepEqual((await listCartLines(env, "u1")).map((l) => l.lot_id), ["ok"]);
});

test("Saved for later has its own cap of 50, separate from the cart cap", async () => {
  const db = memory();
  const env = envOf(db);
  for (let i = 0; i < SAVED_MAX; i++) {
    await addCartLine(env, now, "u1", `s${i}`, null);
    assert.equal((await setCartSaved(env, now, "u1", `s${i}`, true)).ok, true);
  }
  await addCartLine(env, now, "u1", "extra", null);
  const full = await setCartSaved(env, now, "u1", "extra", true);
  assert.equal(full.saved_full, true);
  assert.match(SAVED_FULL_MSG, /50/);
  // The cart itself still has room, and the 50 saved rows do not count toward the cart cap.
  for (let i = 0; i < CART_MAX - 1; i++) assert.equal((await addCartLine(env, now, "u1", `c${i}`, null)).ok, true);
  assert.equal((await addCartLine(env, now, "u1", "overflow", null)).full, true);
});

test("quantity is capped at stock, and a one-of-a-kind listing stays at 1", async () => {
  const db = memory();
  const env = envOf(db);
  lot(db, "mugs", "s1", 1200, { title: "Mugs", quantity: 5 });
  lot(db, "vase", "s1", 4000, { title: "Vase" });
  await addCartLine(env, now, "u1", "mugs", null);
  await addCartLine(env, now, "u1", "vase", null);
  assert.equal((await setCartQty(env, "u1", "mugs", 3, 5)).ok, true);
  assert.equal((await setCartQty(env, "u1", "mugs", 9, 5)).code, "out_of_stock");
  assert.equal((await setCartQty(env, "u1", "mugs", 0, 5)).error.includes("at least 1"), true);
  const cart = await buildCart(env, "u1", { quoteGroup: fakeQuote(db) });
  assert.equal(cart.count, 4); // 3 mugs + 1 vase
  assert.equal(cart.groups[0].quote.item_count, 4);
  assert.equal(cart.groups[0].quote.subtotal, 1200 * 3 + 4000);
  assert.equal(countUnits(await listCartLines(env, "u1")), 4);
});

test("if stock falls below the cart quantity, the quantity is lowered with a plain note", async () => {
  const db = memory();
  const env = envOf(db);
  lot(db, "mugs", "s1", 1200, { title: "Stone mugs", quantity: 5 });
  await addCartLine(env, now, "u1", "mugs", null);
  await setCartQty(env, "u1", "mugs", 4, 5);
  db.prepare("UPDATE lots SET quantity = 2 WHERE id = 'mugs'").run();
  const cart = await buildCart(env, "u1", { quoteGroup: fakeQuote(db) });
  assert.equal(cart.groups[0].quote.item_count, 2);
  assert.equal(cart.groups[0].quote.subtotal, 2400);
  assert.match(cart.removed[0].note, /Only 2 left of Stone mugs/);
  assert.equal((await listCartLines(env, "u1"))[0].qty, 2);
});

test("checkout of a stocked listing decrements stock by the cart quantity, atomically", async () => {
  const db = memory();
  const env = envOf(db);
  lot(db, "mugs", "s1", 1200, { title: "Stone mugs", quantity: 5 });
  await addCartLine(env, now, "u1", "mugs", null);
  await setCartQty(env, "u1", "mugs", 2, 5);
  const cart = await buildCart(env, "u1", { quoteGroup: fakeQuote(db), persist: false });
  const built = bundleOrderStatements(env, now, {
    lots: cart.groups[0].lots, seller: cart.groups[0].seller, buyerId: "u1", quote: cart.groups[0].quote,
    address: { name: "A B", line1: "1 Main", city: "Austin", state: "TX", zip: "78701", country: "US" }, source: "cart",
  });
  assert.deepEqual(await runOrderBatch(env, built.stmts), { ok: true });
  const order = db.prepare("SELECT * FROM orders").get();
  assert.equal(order.item_count, 2);
  assert.equal(order.source, "cart");
  const line = db.prepare("SELECT * FROM order_items").get();
  assert.equal(line.quantity, 2);
  assert.equal(line.unit_price, 1200);
  assert.equal(line.price, 2400);
  assert.equal(db.prepare("SELECT quantity, status FROM lots WHERE id = 'mugs'").get().quantity, 3);
  assert.equal(db.prepare("SELECT status FROM lots WHERE id = 'mugs'").get().status, "active");
});

test("checkout is refused when there is not enough stock left, and nothing is written", async () => {
  const db = memory();
  const env = envOf(db);
  lot(db, "mugs", "s1", 1200, { title: "Stone mugs", quantity: 5 });
  await addCartLine(env, now, "u1", "mugs", null);
  await setCartQty(env, "u1", "mugs", 2, 5);
  const cart = await buildCart(env, "u1", { quoteGroup: fakeQuote(db), persist: false });
  const built = bundleOrderStatements(env, now, {
    lots: cart.groups[0].lots, seller: cart.groups[0].seller, buyerId: "u1", quote: cart.groups[0].quote,
    address: { name: "A B", line1: "1 Main", city: "Austin", state: "TX", zip: "78701", country: "US" }, source: "cart",
  });
  db.prepare("UPDATE lots SET quantity = 1 WHERE id = 'mugs'").run();
  const ran = await runOrderBatch(env, built.stmts);
  assert.deepEqual(ran, { conflict: true });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM orders").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM order_items").get().n, 0);
  assert.equal(db.prepare("SELECT quantity FROM lots WHERE id = 'mugs'").get().quantity, 1);
});

test("a saved item on sale shows the sale price, and merging a guest cart unsaves a matching row", async () => {
  const db = memory();
  const env = envOf(db);
  lot(db, "a1", "s1", 5000, { title: "Desk", effective: 4000 });
  await addCartLine(env, now, "u1", "a1", null);
  await setCartSaved(env, now, "u1", "a1", true);
  const cart = await buildCart(env, "u1", { quoteGroup: fakeQuote(db) });
  assert.equal(cart.saved[0].price, 4000);
  assert.equal(cart.saved[0].list_price, 5000);
  const m = await mergeCartLines(env, now, "u1", [{ lot_id: "a1" }]);
  assert.equal(m.added, 0);
  assert.equal(isSaved((await listCartLines(env, "u1"))[0]), false);
});

test("the cart price-drop note mentions the cart and links to /cart, and is de-duplicated and rate-capped", () => {
  const n = cartPriceDropNote({ id: "abc 1", title: "Oak stool" }, 9000, 7200);
  assert.equal(n.title, "Price dropped · 20% off");
  assert.match(n.body, /Oak stool in your cart dropped from \$90\.00 to \$72\.00\. You save \$18\.00\./);
  assert.equal(n.link, "/cart");
  assert.equal(priceDropEventKey("abc 1", 7200), "price_drop:abc 1:7200");
  // Same listing and new price share one key, whether the shopper favorited it or has it in the cart.
  assert.equal(priceDropEventKey("x", 1000), "price_drop:x:1000");
  assert.equal(underDropCap(0), true);
  assert.equal(underDropCap(DROP_NOTE_CAP - 1), true);
  assert.equal(underDropCap(DROP_NOTE_CAP), false);
  assert.equal(isMeaningfulDrop(5000, 4000), true);
});
