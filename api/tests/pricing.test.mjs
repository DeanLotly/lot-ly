import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { freshPaymentsDb } from "./helpers/d1-shim.mjs";
import { titleTerms, scoreComparable, pickComparables, priceStats, friendlyCents, suggestPrice, conditionRank } from "../../shared/pricing.js";
import { similarSold, priceSuggestion, loadSoldPool, loadActivePool } from "../src/pricing.js";

// ---- pure helpers

test("titleTerms drops filler and keeps model words once", () => {
  assert.deepEqual(titleTerms("Vintage Levi's 501 Jeans, men's 32x30 jeans"), ["levi", "501", "jeans", "32x30"]);
  assert.deepEqual(titleTerms(""), []);
});

test("conditionRank understands current and legacy condition names", () => {
  assert.equal(conditionRank("new_with_tags"), 5);
  assert.equal(conditionRank("Like new"), 3);
  assert.equal(conditionRank("fair"), 1);
  assert.equal(conditionRank("mystery"), 0);
});

test("scoring: brand and shared title words match; unrelated items do not", () => {
  const target = { title: "Levi 501 original jeans", brand: "Levi's", condition: "good" };
  const same = scoreComparable(target, { title: "Levi 501 jeans blue", brand: "levi's", condition: "good" });
  assert.ok(same.matched && same.brandMatch && same.score > 8);
  const noBrand = scoreComparable(target, { title: "Original 501 jeans", brand: "Wrangler", condition: "good" });
  assert.ok(noBrand.matched, "two shared terms is enough");
  const other = scoreComparable(target, { title: "Cast iron skillet", brand: "Lodge", condition: "good" });
  assert.equal(other.matched, false);
  const shortTitle = scoreComparable({ title: "Walkman", brand: "" }, { title: "Sony Walkman cassette", brand: "Sony" });
  assert.ok(shortTitle.matched, "a one or two word title needs just one shared word");
});

test("pickComparables ranks by score then recency, skips the listing itself and caps the list", () => {
  const target = { title: "Levi 501 jeans", brand: "Levi's", condition: "good" };
  const pool = [
    { id: "a", title: "Levi 501 jeans", brand: "Levi's", condition: "good", sold_at: 100 },
    { id: "b", title: "Levi 501 jeans", brand: "Levi's", condition: "good", sold_at: 200 },
    { id: "c", title: "Levi 501 jeans", brand: "Levi's", condition: "satisfactory", sold_at: 300 },
    { id: "me", title: "Levi 501 jeans", brand: "Levi's", condition: "good", sold_at: 400 },
    { id: "x", title: "Garden hose", brand: "", condition: "good", sold_at: 500 },
  ];
  assert.deepEqual(pickComparables(target, pool, { excludeId: "me" }).map((p) => p.id), ["b", "a", "c"]);
  assert.equal(pickComparables(target, pool, { limit: 1 }).length, 1);
});

test("priceStats gives median and quartiles, and ignores wild outliers once there are 5+ prices", () => {
  assert.equal(priceStats([]), null);
  assert.deepEqual(priceStats([2500]), { n: 1, dropped: 0, min: 2500, max: 2500, q1: 2500, median: 2500, q3: 2500 });
  const s = priceStats([1000, 1200, 1500, 2000, 9900, 1100]);
  assert.equal(s.dropped, 1);
  assert.equal(s.max, 2000);
  assert.equal(s.median, 1200);
  assert.ok(s.q1 <= s.median && s.median <= s.q3);
  assert.equal(priceStats([-5, 0, "x", 100]).n, 1);
});

test("friendlyCents rounds to whole dollars, then to $5 above $100", () => {
  assert.equal(friendlyCents(1249), 1200);
  assert.equal(friendlyCents(1251), 1300);
  assert.equal(friendlyCents(12345), 12500);
  assert.equal(friendlyCents(10), 100);
});

test("suggestPrice prefers sold, falls back to active, and says what it used", () => {
  const sold = [2000, 2500, 3000, 2800].map((price) => ({ price }));
  const a = suggestPrice({ sold, active: [{ price: 9999 }] });
  assert.equal(a.source, "sold");
  assert.ok(a.low <= a.mid && a.mid <= a.high);
  assert.match(a.note, /Based on 4 similar recent sales/);
  const b = suggestPrice({ sold: [{ price: 2000 }], active: [1500, 1800, 2200].map((price) => ({ price })) });
  assert.equal(b.source, "active");
  assert.match(b.note, /3 similar active listings/);
  const c = suggestPrice({ sold: [{ price: 2000 }], active: [] });
  assert.equal(c.source, "sold");
  assert.equal(c.confidence, "low");
  assert.match(c.note, /1 similar recent sale\./);
  const none = suggestPrice({});
  assert.equal(none.source, null);
});

// ---- D1: triggers, pools, endpoints' logic

const NOW = 1_800_000_000;
const setup = () => {
  const { raw, DB } = freshPaymentsDb();
  raw.exec(`ALTER TABLE lots ADD COLUMN category TEXT; ALTER TABLE lots ADD COLUMN brand TEXT; ALTER TABLE lots ADD COLUMN condition TEXT;
    ALTER TABLE lots ADD COLUMN image_keys TEXT; ALTER TABLE lots ADD COLUMN image_width INTEGER; ALTER TABLE lots ADD COLUMN image_height INTEGER;
    ALTER TABLE lots ADD COLUMN created_at INTEGER; ALTER TABLE users ADD COLUMN is_demo INTEGER DEFAULT 0; ALTER TABLE users ADD COLUMN is_qa INTEGER DEFAULT 0; ALTER TABLE order_items ADD COLUMN created_at INTEGER;`);
  raw.exec(readFileSync(new URL("../migrations/0037_price_research.sql", import.meta.url), "utf8"));
  raw.prepare("INSERT INTO users (id, email, name, is_demo) VALUES ('s1','s@x.test','S',0), ('s2','d@x.test','D',1), ('b1','b@x.test','B',0)").run();
  let n = 0;
  const lot = (o) => {
    const id = o.id || `lot${++n}`;
    raw.prepare("INSERT INTO lots (id, seller_id, title, status, listing_type, current_bid, category, brand, condition, image_keys, image_width, image_height, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, o.seller || "s1", o.title || "Levi 501 jeans", o.status || "active", o.type || "fixed", o.price ?? 3000, o.category || "Fashion", o.brand ?? "Levi's", o.condition || "good", "k.jpg", 600, 800, o.created ?? NOW - 1000);
    return id;
  };
  const sell = (id, price, at, orderStatus = "pending") => {
    raw.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, fee, total, status, created_at) VALUES (?,?,?,?,?,?,?,?,?)").run("o_" + id, id, "b1", "s1", price, 0, price, orderStatus, at);
    raw.prepare("INSERT INTO order_items (id, order_id, lot_id, price, created_at) VALUES (?,?,?,?,?)").run("oi_" + id, "o_" + id, id, price, at);
    raw.prepare("UPDATE lots SET status = 'sold' WHERE id = ?").run(id);
  };
  return { raw, env: { DB }, lot, sell };
};

test("triggers: an order item stamps the lot's sold date and price; a refund clears them", () => {
  const { raw, lot, sell } = setup();
  const id = lot({});
  sell(id, 2750, NOW - 50);
  let row = raw.prepare("SELECT sold_at, sold_price FROM lots WHERE id = ?").get(id);
  assert.deepEqual({ ...row }, { sold_at: NOW - 50, sold_price: 2750 });
  raw.prepare("UPDATE orders SET status = 'shipped' WHERE id = ?").run("o_" + id);
  assert.equal(raw.prepare("SELECT sold_at FROM lots WHERE id = ?").get(id).sold_at, NOW - 50, "other status changes keep it");
  raw.prepare("UPDATE orders SET status = 'refunded' WHERE id = ?").run("o_" + id);
  row = raw.prepare("SELECT sold_at, sold_price FROM lots WHERE id = ?").get(id);
  assert.deepEqual({ ...row }, { sold_at: null, sold_price: null });
});

test("migration backfill: existing sold lots get a date and price, refunded ones do not", () => {
  const { raw } = setup();
  // Build the pre-migration state by hand in a second database.
  const { raw: db2 } = freshPaymentsDb();
  db2.exec(`ALTER TABLE lots ADD COLUMN category TEXT; ALTER TABLE order_items ADD COLUMN created_at INTEGER;`);
  db2.prepare("INSERT INTO users (id, email) VALUES ('b1','b@x.test')").run();
  for (const [id, st] of [["l1", "pending"], ["l2", "refunded"]]) {
    db2.prepare("INSERT INTO lots (id, seller_id, title, status) VALUES (?, 's1', 't', 'sold')").run(id);
    db2.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, total, status, created_at) VALUES (?, ?, 'b1', 's1', 1000, 1000, ?, ?)").run("o" + id, id, st, NOW);
    db2.prepare("INSERT INTO order_items (id, order_id, lot_id, price, created_at) VALUES (?, ?, ?, 1234, ?)").run("oi" + id, "o" + id, id, NOW - 5);
  }
  db2.exec(readFileSync(new URL("../migrations/0037_price_research.sql", import.meta.url), "utf8"));
  const rows = Object.fromEntries(db2.prepare("SELECT id, sold_at, sold_price FROM lots").all().map((r) => [r.id, { ...r }]));
  assert.deepEqual(rows.l1, { id: "l1", sold_at: NOW - 5, sold_price: 1234 });
  assert.deepEqual(rows.l2, { id: "l2", sold_at: null, sold_price: null });
  assert.ok(raw);
});

test("loadSoldPool: category-scoped, newest first, hides demo sellers when demo is off, and uses the partial index", async () => {
  const { raw, env, lot, sell } = setup();
  const a = lot({ category: "Fashion" }), b = lot({ category: "Fashion" }), c = lot({ category: "Home" }), d = lot({ category: "Fashion", seller: "s2" });
  sell(a, 1000, NOW - 300); sell(b, 2000, NOW - 100); sell(c, 3000, NOW - 50); sell(d, 4000, NOW - 10);
  assert.deepEqual((await loadSoldPool(env, { category: "Fashion" })).map((r) => r.id), [d, b, a]);
  assert.deepEqual((await loadSoldPool(env, { category: "Fashion", showDemo: false })).map((r) => r.id), [b, a]);
  assert.equal((await loadSoldPool(env, {})).length, 4);
  assert.equal((await loadSoldPool(env, { category: "Fashion", limit: 1 })).length, 1);
  const plan = raw.prepare("EXPLAIN QUERY PLAN SELECT l.id FROM lots l WHERE l.status = 'sold' AND l.sold_at IS NOT NULL AND l.sold_price > 0 AND l.category = ? ORDER BY l.sold_at DESC LIMIT 5").all("Fashion").map((r) => r.detail).join(" | ");
  assert.match(plan, /idx_lots_sold_category/);
  assert.doesNotMatch(plan, /TEMP B-TREE/);
});

test("similarSold: close matches only, never the listing itself, with a summary", async () => {
  const { env, lot, sell } = setup();
  const me = lot({ title: "Levi 501 jeans", status: "active" });
  const s1 = lot({ title: "Levi 501 jeans 32x30" }), s2 = lot({ title: "Levi 501 original jeans" }), s3 = lot({ title: "Levi 501 jeans faded" });
  const junk = lot({ title: "Wool coat", brand: "Zara" });
  sell(s1, 2000, NOW - 300); sell(s2, 3000, NOW - 200); sell(s3, 4000, NOW - 100); sell(junk, 9000, NOW - 50);
  const out = await similarSold(env, me);
  assert.deepEqual(out.items.map((i) => i.id), [s3, s2, s1]);
  assert.equal(out.items.length, 3);
  assert.ok(!out.items.some((i) => i.id === junk || i.id === me));
  assert.equal(out.summary.n, 3);
  assert.equal(out.summary.median, 3000);
  assert.ok(out.items.every((i) => i.price > 0 && i.sold_at && !("seller_id" in i)));
  assert.equal(await similarSold(env, "missing"), null);
});

test("priceSuggestion: sold first, active fallback, nothing when there is no evidence", async () => {
  const { env, lot, sell } = setup();
  const act = [1500, 1800, 2200].map((p) => lot({ title: "Levi 501 jeans", price: p }));
  assert.ok(act.length);
  let out = await priceSuggestion(env, { title: "Levi 501 jeans", brand: "Levi's", category: "Fashion", condition: "good" });
  assert.equal(out.source, "active");
  assert.equal(out.n, 3);
  assert.equal(out.sold_n, 0);
  for (const p of [2000, 2400, 2600, 3000]) sell(lot({ title: "Levi 501 jeans" }), p, NOW - p);
  out = await priceSuggestion(env, { title: "Levi 501 jeans", brand: "Levi's", category: "Fashion", condition: "good" });
  assert.equal(out.source, "sold");
  assert.equal(out.sold_n, 4);
  assert.ok(out.low <= out.mid && out.mid <= out.high);
  assert.match(out.note, /4 similar recent sales/);
  out = await priceSuggestion(env, { title: "Zzz quantum widget", category: "Fashion" });
  assert.equal(out.source, null);
  out = await priceSuggestion(env, { title: "", category: "Fashion" });
  assert.match(out.note, /Add a title/);
  assert.equal((await loadActivePool(env, { category: "Home" })).length, 0);
});
