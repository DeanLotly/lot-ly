import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { freshPaymentsDb } from "./helpers/d1-shim.mjs";
import {
  parseQuantity, parseVariants, variantLabel, optionState, findVariant, parseBuyQty, maxBuyQty, lineLabel, priceFromOf,
  planVariantSync, isSizeDim, unitPriceOf, MAX_BUY_QTY,
} from "../../shared/variants.js";
import { sellFromStock, stockWriteStatements, stockEditTooLow, resolveStockInput, loadVariants, decrementStatement, stockLineStatement, afterSaleStatements, purchaseLotGate } from "../src/stock.js";

// ---- pure helpers

test("parseQuantity: blank keeps the classic single item; otherwise 1..999 whole numbers", () => {
  assert.deepEqual(parseQuantity(""), { value: null });
  assert.deepEqual(parseQuantity(null), { value: null });
  assert.deepEqual(parseQuantity("5"), { value: 5 });
  assert.ok(parseQuantity(0).error);
  assert.ok(parseQuantity(1.5).error);
  assert.ok(parseQuantity(1000).error);
  assert.ok(parseQuantity("abc").error);
});

const two = { dims: ["Size", "Colour"], variants: [
  { opt1: "S", opt2: "Blue", quantity: 2 },
  { opt1: "M", opt2: "Blue", quantity: 0, price_cents: 2500 },
  { opt1: "M", opt2: "Red", quantity: 3, image_key: "k2" },
] };

test("parseVariants: two dimensions, size feeds the filter, overrides and photos validated", () => {
  const r = parseVariants(two, { basePrice: 2000, imageKeys: ["k1", "k2"] });
  assert.equal(r.error, undefined);
  assert.deepEqual(r.dims, ["Size", "Colour"]);
  assert.equal(r.total, 5);
  assert.deepEqual(r.rows.map((x) => x.size), ["s", "m", "m"]);
  assert.equal(r.rows[1].price_cents, 2500);
  assert.equal(r.rows[2].image_key, "k2");
  assert.equal(r.priceFrom, 2000, "cheapest in-stock price");
  assert.equal(parseVariants({ dims: [] }).dims, null, "no variations");
});

test("parseVariants rejects bad input with a clear message", () => {
  const bad = (input, re, opts = { basePrice: 2000, imageKeys: ["k1"] }) => assert.match(parseVariants(input, opts).error || "", re);
  bad({ dims: ["Size", "Colour", "Fit"], variants: [{ opt1: "S", opt2: "B", quantity: 1 }] }, /at most 2/);
  bad({ dims: ["Size", "size"], variants: [{ opt1: "S", opt2: "B", quantity: 1 }] }, /different names/);
  bad({ dims: [""], variants: [{ opt1: "S", quantity: 1 }] }, /name/);
  bad({ dims: ["Size"], variants: [] }, /at least one/);
  bad({ dims: ["Size"], variants: [{ opt1: "S", quantity: 1 }, { opt1: "s", quantity: 1 }] }, /listed twice/);
  bad({ dims: ["Size", "Colour"], variants: [{ opt1: "S", quantity: 1 }] }, /needs a value for Colour/);
  bad({ dims: ["Size"], variants: [{ opt1: "S", quantity: -1 }] }, /whole number/);
  bad({ dims: ["Size"], variants: [{ opt1: "S", quantity: 1, price_cents: 50 }] }, /at least \$1/);
  bad({ dims: ["Size"], variants: [{ opt1: "S", quantity: 1, image_key: "nope" }] }, /listing's photos/);
  bad({ dims: ["Size"], variants: [{ opt1: "S", quantity: 0 }] }, /quantity of 1/);
});

test("labels, size dimension detection and unit prices", () => {
  assert.equal(variantLabel('["Size","Colour"]', { opt1: "M", opt2: "Red" }), "Size: M · Colour: Red");
  assert.equal(variantLabel(["Style"], { opt1: "Oval", opt2: "" }), "Style: Oval");
  assert.equal(lineLabel("Size: M", 2), "Size: M × 2");
  assert.equal(lineLabel(null, 3), "× 3");
  assert.equal(lineLabel(null, 1), "");
  assert.ok(isSizeDim("Size") && isSizeDim("Shoe size") && !isSizeDim("Colour"));
  assert.equal(unitPriceOf({ current_bid: 2000 }, { price_cents: 2500 }), 2500);
  assert.equal(unitPriceOf({ current_bid: 2000 }, { price_cents: null }), 2000);
  assert.equal(priceFromOf([{ price_cents: null, quantity: 1 }], 2000), null, "all at the listing price");
});

test("optionState / findVariant drive the accessible picker and disable sold-out combinations", () => {
  const vs = [{ id: "a", opt1: "S", opt2: "Blue", quantity: 2 }, { id: "b", opt1: "M", opt2: "Blue", quantity: 0 }, { id: "c", opt1: "M", opt2: "Red", quantity: 3 }];
  const dims = ["Size", "Colour"];
  let st = optionState(dims, vs, []);
  assert.deepEqual(st[0], [{ value: "S", available: true }, { value: "M", available: true }]);
  st = optionState(dims, vs, ["M", null]);
  assert.deepEqual(st[1], [{ value: "Blue", available: false }, { value: "Red", available: true }], "M / Blue is sold out");
  st = optionState(dims, vs, [null, "Blue"]);
  assert.deepEqual(st[0], [{ value: "S", available: true }, { value: "M", available: false }]);
  assert.equal(findVariant(dims, vs, ["M", "Red"]).id, "c");
  assert.equal(findVariant(dims, vs, ["M", null]), null);
  assert.equal(findVariant(["Size"], [{ id: "x", opt1: "L", opt2: "" }], ["L"]).id, "x");
});

test("parseBuyQty and maxBuyQty cap a checkout by stock and the per-order limit", () => {
  assert.deepEqual(parseBuyQty(undefined, 5), { value: 1 });
  assert.deepEqual(parseBuyQty(3, 5), { value: 3 });
  assert.equal(parseBuyQty(6, 5).code, "out_of_stock");
  assert.match(parseBuyQty(1, 0).error, /Sold out/);
  assert.ok(parseBuyQty(0, 5).error);
  assert.ok(parseBuyQty(MAX_BUY_QTY + 1, 999).error);
  assert.equal(maxBuyQty(3), 3);
  assert.equal(maxBuyQty(500), MAX_BUY_QTY);
  assert.equal(maxBuyQty(0), 0);
});

test("planVariantSync keeps ids for unchanged combinations", () => {
  const existing = [{ id: "v1", opt1: "S", opt2: "" }, { id: "v2", opt1: "M", opt2: "" }];
  const rows = parseVariants({ dims: ["Size"], variants: [{ opt1: "s", quantity: 4 }, { opt1: "L", quantity: 1 }] }, {}).rows;
  const plan = planVariantSync(existing, rows);
  assert.deepEqual(plan.updates.map((u) => u.id), ["v1"]);
  assert.deepEqual(plan.inserts.map((i) => i.opt1), ["L"]);
  assert.deepEqual(plan.removes, ["v2"]);
});

// ---- D1: stock, races, restock

const NOW = 1_800_000_000;
const setup = () => {
  const { raw, DB } = freshPaymentsDb();
  raw.exec(`ALTER TABLE lots ADD COLUMN category TEXT; ALTER TABLE lots ADD COLUMN brand TEXT; ALTER TABLE lots ADD COLUMN condition TEXT;
    ALTER TABLE lots ADD COLUMN image_keys TEXT; ALTER TABLE lots ADD COLUMN image_width INTEGER; ALTER TABLE lots ADD COLUMN image_height INTEGER;
    ALTER TABLE lots ADD COLUMN created_at INTEGER; ALTER TABLE lots ADD COLUMN size TEXT; ALTER TABLE users ADD COLUMN is_demo INTEGER DEFAULT 0;
    ALTER TABLE order_items ADD COLUMN created_at INTEGER; ALTER TABLE order_items ADD COLUMN title TEXT; ALTER TABLE order_items ADD COLUMN image_keys TEXT;
    ALTER TABLE orders ADD COLUMN ship_name TEXT; ALTER TABLE orders ADD COLUMN ship_line1 TEXT; ALTER TABLE orders ADD COLUMN ship_line2 TEXT;
    ALTER TABLE orders ADD COLUMN ship_city TEXT; ALTER TABLE orders ADD COLUMN ship_state TEXT; ALTER TABLE orders ADD COLUMN ship_zip TEXT;
    ALTER TABLE orders ADD COLUMN ship_country TEXT; ALTER TABLE orders ADD COLUMN subtotal INTEGER; ALTER TABLE orders ADD COLUMN discount INTEGER;
    ALTER TABLE orders ADD COLUMN discount_percent REAL;
    CREATE TABLE offers (id TEXT PRIMARY KEY, lot_id TEXT, buyer_id TEXT, amount INTEGER, status TEXT);
    CREATE TABLE offer_items (offer_id TEXT, lot_id TEXT, price INTEGER, position INTEGER, PRIMARY KEY (offer_id, lot_id));`);
  raw.exec(readFileSync(new URL("../migrations/0037_price_research.sql", import.meta.url), "utf8"));
  raw.exec(readFileSync(new URL("../migrations/0039_multi_quantity_variations.sql", import.meta.url), "utf8"));
  raw.exec("CREATE TABLE reviews (id TEXT PRIMARY KEY, order_id TEXT, reviewer_id TEXT, reviewee_id TEXT, role TEXT, rating INTEGER, hidden_at INTEGER)");
  raw.exec(readFileSync(new URL("../migrations/0040_ratings_reservations_scheduling.sql", import.meta.url), "utf8"));
  raw.prepare("INSERT INTO users (id, email, name) VALUES ('s1','s@x.test','S'), ('b1','b1@x.test','B1'), ('b2','b2@x.test','B2')").run();
  // D1 serialises writers: a batch is one transaction and runs alone. Model that so racing calls really interleave.
  let chain = Promise.resolve();
  const realBatch = DB.batch.bind(DB);
  DB.batch = (stmts) => { const p = chain.then(() => realBatch(stmts)); chain = p.catch(() => {}); return p; };
  const env = { DB };
  const lot = (o = {}) => {
    const id = o.id || "L" + Math.random().toString(36).slice(2, 8);
    raw.prepare("INSERT INTO lots (id, seller_id, title, status, listing_type, current_bid, image_keys, quantity, variant_dims, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(id, "s1", o.title || "Tee", o.status || "active", o.type || "fixed", o.price ?? 2000, "k1", o.quantity === undefined ? null : o.quantity, o.dims ? JSON.stringify(o.dims) : null, NOW);
    return id;
  };
  const read = (sql, ...a) => raw.prepare(sql).get(...a);
  return { raw, env, lot, read };
};
const order = (o = {}) => ({ fee: 100, shipping: 0, shippingType: "free", source: "purchase", status: "pending", address: null, ...o });
const getLot = (raw, id) => ({ ...raw.prepare("SELECT * FROM lots WHERE id = ?").get(id) });

test("sellFromStock: decrements, records the line, and sells out on the last unit", async () => {
  const { raw, env, lot } = setup();
  const id = lot({ quantity: 3 });
  const l = getLot(raw, id);
  const r = await sellFromStock(env, NOW, { lot: l, qty: 2, unit: 2000, buyerId: "b1", order: order() });
  assert.ok(r.ok);
  assert.equal(getLot(raw, id).quantity, 1);
  assert.equal(getLot(raw, id).status, "active");
  const line = raw.prepare("SELECT * FROM order_items WHERE id = ?").get(r.itemId);
  assert.deepEqual([line.quantity, line.unit_price, line.price, line.stock_line], [2, 2000, 4000, 1]);
  const o = raw.prepare("SELECT * FROM orders WHERE id = ?").get(r.orderId);
  assert.deepEqual([o.amount, o.total, o.stock_line, o.item_count], [4000, 4100, 1, 1]);
  const over = await sellFromStock(env, NOW, { lot: l, qty: 2, unit: 2000, buyerId: "b2", order: order() });
  assert.deepEqual(over, { ok: false, code: "out_of_stock" }, "asking for more than is left fails cleanly");
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM orders").get().n, 1, "and leaves nothing behind");
  const last = await sellFromStock(env, NOW, { lot: l, qty: 1, unit: 2000, buyerId: "b2", order: order() });
  assert.ok(last.ok);
  assert.equal(getLot(raw, id).quantity, 0);
  assert.equal(getLot(raw, id).status, "sold", "sold out");
  assert.equal(getLot(raw, id).sold_price, 2000, "research sees the unit price");
});

test("oversell race: 12 buyers with a stale view of 5 units, exactly 5 orders", async () => {
  const { raw, env, lot } = setup();
  const id = lot({ quantity: 5 });
  const stale = getLot(raw, id); // every buyer read the listing while 5 were left
  const results = await Promise.all(Array.from({ length: 12 }, (_, i) =>
    sellFromStock(env, NOW, { lot: stale, qty: 1, unit: 2000, buyerId: i % 2 ? "b1" : "b2", order: order() })));
  assert.equal(results.filter((r) => r.ok).length, 5);
  assert.equal(results.filter((r) => !r.ok && r.code === "out_of_stock").length, 7);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM orders").get().n, 5);
  assert.equal(raw.prepare("SELECT COALESCE(SUM(quantity), 0) AS n FROM order_items").get().n, 5);
  assert.equal(getLot(raw, id).quantity, 0);
  assert.equal(getLot(raw, id).status, "sold");
});

test("oversell race on one variant with mixed quantities: never more than the variant had", async () => {
  const { raw, env, lot } = setup();
  const id = lot({ dims: ["Size"] });
  const stock = parseVariants({ dims: ["Size"], variants: [{ opt1: "S", quantity: 4 }, { opt1: "M", quantity: 2 }] }, { basePrice: 2000 });
  await env.DB.batch(stockWriteStatements(env, id, stock, [], NOW));
  const l = getLot(raw, id);
  assert.equal(l.quantity, 6);
  const [s, m] = await loadVariants(env, id);
  const asks = [3, 2, 1, 2, 1, 1, 3];
  const results = await Promise.all(asks.map((q, i) => sellFromStock(env, NOW, { lot: l, variant: s, qty: q, unit: 2000, buyerId: i % 2 ? "b1" : "b2", order: order() })));
  const sold = results.reduce((n, r, i) => n + (r.ok ? asks[i] : 0), 0);
  assert.ok(sold <= 4 && sold >= 3, "sold " + sold);
  const vs = await loadVariants(env, id);
  assert.equal(vs.find((v) => v.id === s.id).quantity, 4 - sold);
  assert.equal(vs.find((v) => v.id === m.id).quantity, 2, "the other size is untouched");
  assert.equal(getLot(raw, id).quantity, 6 - sold, "listing total kept in step");
  assert.equal(getLot(raw, id).status, "active", "still has stock in M");
  const lines = raw.prepare("SELECT variant_id, variant_label, quantity FROM order_items").all();
  assert.ok(lines.every((x) => x.variant_id === s.id && x.variant_label === "Size: S"));
});

test("a sold-out listing comes back when an order is refunded or cancelled (restock trigger)", async () => {
  const { raw, env, lot } = setup();
  const id = lot({ dims: ["Size"] });
  await env.DB.batch(stockWriteStatements(env, id, parseVariants({ dims: ["Size"], variants: [{ opt1: "S", quantity: 2 }] }, { basePrice: 2000 }), [], NOW));
  const l = getLot(raw, id);
  const [s] = await loadVariants(env, id);
  const r = await sellFromStock(env, NOW, { lot: l, variant: s, qty: 2, unit: 2000, buyerId: "b1", order: order() });
  assert.ok(r.ok);
  assert.equal(getLot(raw, id).status, "sold");
  raw.prepare("UPDATE orders SET status = 'refunded' WHERE id = ?").run(r.orderId);
  assert.equal(getLot(raw, id).status, "active");
  assert.equal(getLot(raw, id).quantity, 2);
  assert.equal((await loadVariants(env, id))[0].quantity, 2);
  raw.prepare("UPDATE orders SET status = 'refunded', updated_at = 1 WHERE id = ?").run(r.orderId);
  assert.equal(getLot(raw, id).quantity, 2, "a second refunded update does not restock twice");
});

test("an expired unpaid order that deletes its lines restocks too; a classic listing is untouched by the triggers", async () => {
  const { raw, env, lot } = setup();
  const id = lot({ quantity: 1 });
  const r = await sellFromStock(env, NOW, { lot: getLot(raw, id), qty: 1, unit: 2000, buyerId: "b1", order: order({ status: "awaiting_payment" }) });
  assert.equal(getLot(raw, id).status, "sold");
  raw.prepare("DELETE FROM order_items WHERE order_id = ?").run(r.orderId);
  raw.prepare("DELETE FROM orders WHERE id = ?").run(r.orderId);
  assert.deepEqual([getLot(raw, id).quantity, getLot(raw, id).status], [1, "active"]);

  const classic = lot({});
  raw.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, total, status, created_at) VALUES ('oc', ?, 'b1', 's1', 2000, 2000, 'pending', ?)").run(classic, NOW);
  raw.prepare("INSERT INTO order_items (id, order_id, lot_id, price, created_at) VALUES ('ic', 'oc', ?, 2000, ?)").run(classic, NOW);
  raw.prepare("UPDATE lots SET status = 'sold' WHERE id = ?").run(classic);
  raw.prepare("UPDATE orders SET status = 'refunded' WHERE id = 'oc'").run();
  assert.deepEqual([getLot(raw, classic).quantity, getLot(raw, classic).status, getLot(raw, classic).sold_at], [null, "sold", null], "classic: stays sold (relist as before), research cleared");
});

test("classic listings still sell once: the unique indexes still guard them, stocked listings can have many orders", () => {
  const { raw, lot } = setup();
  const classic = lot({});
  raw.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, total, created_at) VALUES ('o1', ?, 'b1', 's1', 1, 1, 1)").run(classic);
  assert.throws(() => raw.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, total, created_at) VALUES ('o2', ?, 'b2', 's1', 1, 1, 1)").run(classic), /UNIQUE/);
  raw.prepare("INSERT INTO order_items (id, order_id, lot_id, price) VALUES ('i1', 'o1', ?, 1)").run(classic);
  assert.throws(() => raw.prepare("INSERT INTO order_items (id, order_id, lot_id, price) VALUES ('i2', 'o1', ?, 1)").run(classic), /UNIQUE/);
  const stocked = lot({ quantity: 5 });
  for (const n of [3, 4]) {
    raw.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, total, created_at, stock_line) VALUES (?, ?, 'b1', 's1', 1, 1, 1, 1)").run("so" + n, stocked);
    raw.prepare("INSERT INTO order_items (id, order_id, lot_id, price, stock_line) VALUES (?, ?, ?, 1, 1)").run("si" + n, "so" + n, stocked);
  }
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM orders WHERE lot_id = ?").get(stocked).n, 2);
});

test("the guarded decrement refuses a listing that is not active, not fixed price, or not at the quoted price", async () => {
  const { raw, env, lot } = setup();
  for (const o of [{ status: "ended" }, { type: "auction" }]) {
    const id = lot({ quantity: 3, ...o });
    const r = await sellFromStock(env, NOW, { lot: getLot(raw, id), qty: 1, unit: 2000, buyerId: "b1", order: order() });
    assert.equal(r.ok, false);
  }
  const id = lot({ quantity: 3 });
  const res = await env.DB.batch([decrementStatement(env, { lot: { id }, qty: 1, price: 999 })]);
  assert.equal(res[0].meta.changes, 0, "price changed under the buyer");
  // Bundle-style pair: a refused decrement means the guarded line insert adds nothing.
  const pair = await env.DB.batch([
    decrementStatement(env, { lot: { id }, qty: 9 }),
    stockLineStatement(env, { itemId: "x", orderId: "o", lot: getLot(raw, id), qty: 9, unit: 2000, now: NOW }),
    ...afterSaleStatements(env, { lot: { id }, variant: null, qty: 9, itemId: "x" }),
  ]);
  assert.equal(pair[1].meta.changes, 0);
  assert.equal(getLot(raw, id).quantity, 3);
});

test("stockWriteStatements: edit quantities in place, remove variations, and reactivate a sold-out listing", async () => {
  const { raw, env, lot } = setup();
  const id = lot({ dims: ["Size"] });
  await env.DB.batch(stockWriteStatements(env, id, parseVariants({ dims: ["Size"], variants: [{ opt1: "S", quantity: 1 }, { opt1: "M", quantity: 1, price_cents: 2600 }] }, { basePrice: 2000 }), [], NOW));
  const before = await loadVariants(env, id);
  assert.equal(getLot(raw, id).price_from, 2000);
  raw.prepare("UPDATE lots SET status = 'sold', quantity = 0 WHERE id = ?").run(id);
  raw.prepare("UPDATE lot_variants SET quantity = 0 WHERE lot_id = ?").run(id);
  await env.DB.batch(stockWriteStatements(env, id, parseVariants({ dims: ["Size"], variants: [{ opt1: "S", quantity: 5 }] }, { basePrice: 2000 }), before, NOW));
  const after = await loadVariants(env, id);
  assert.deepEqual(after.map((v) => [v.id, v.quantity]), [[before[0].id, 5]], "S kept its id, M removed");
  assert.deepEqual([getLot(raw, id).quantity, getLot(raw, id).status, getLot(raw, id).price_from], [5, "active", null]);
  await env.DB.batch(stockWriteStatements(env, id, { quantity: 7 }, after, NOW));
  assert.deepEqual([getLot(raw, id).quantity, getLot(raw, id).variant_dims, (await loadVariants(env, id)).length], [7, null, 0]);
});

test("purchaseLotGate: a sold listing tells the next buyer it sold out (409), not a vague 400", () => {
  assert.deepEqual(purchaseLotGate({ status: "sold", quantity: 0 }), { error: "Sorry, that just sold out.", code: "out_of_stock", status: 409 });
  assert.deepEqual(purchaseLotGate({ status: "sold", quantity: null }), { error: "Sorry, that just sold out.", code: "out_of_stock", status: 409 }, "classic single-item sales also end as sold");
  assert.deepEqual(purchaseLotGate({ status: "ended" }), { error: "Lot not available", status: 400 });
  assert.equal(purchaseLotGate({ status: "active" }), null);
  assert.deepEqual(purchaseLotGate(null), { error: "Lot not found", status: 404 });
});


test("resolveStockInput: quantity 1 is a classic single item; more than 1 is stocked", () => {
  assert.deepEqual(resolveStockInput({ quantity: 1 }, { listingType: "fixed" }), { touched: true, stock: { quantity: null } });
  assert.deepEqual(resolveStockInput({ quantity: 5 }, { listingType: "fixed" }), { touched: true, stock: { quantity: 5 } });
  assert.deepEqual(resolveStockInput({ quantity: null }, { listingType: "fixed" }), { touched: true, stock: { quantity: null } });
  assert.equal(resolveStockInput({}, { listingType: "fixed" }).touched, false);
});

test("stockEditTooLow: cannot drop stock below units reserved for buyers", async () => {
  const { raw, env, lot } = setup();
  const id = lot({ quantity: 5 });
  assert.equal(await stockEditTooLow(env, { id }, { quantity: 1 }, NOW), null, "nothing reserved");
  raw.prepare("INSERT INTO reservations (id, lot_id, seller_id, buyer_id, scope, quantity, hours, status, created_at, expires_at) VALUES ('r1', ?, 's1', 'b1', 'units', 3, 24, 'active', ?, ?)")
    .run(id, NOW, NOW + 3600);
  assert.match(await stockEditTooLow(env, { id }, { quantity: 1 }, NOW), /keep at least 3/);
  assert.match(await stockEditTooLow(env, { id }, { quantity: null }, NOW), /keep at least 3/, "classic single item is quantity 1");
  assert.equal(await stockEditTooLow(env, { id }, { quantity: 3 }, NOW), null, "equal to reserved is fine");
  assert.equal(await stockEditTooLow(env, { id }, { quantity: 4 }, NOW), null);
  raw.prepare("UPDATE reservations SET status = 'released', ended_at = ? WHERE id = 'r1'").run(NOW);
  assert.equal(await stockEditTooLow(env, { id }, { quantity: 1 }, NOW), null, "released hold does not count");
});

