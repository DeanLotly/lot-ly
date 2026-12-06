import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { freshPaymentsDb } from "./helpers/d1-shim.mjs";
import { suggestPrice } from "../../shared/pricing.js";
import {
  priceNudge, trendPoints, buildChart, shortDate, saleSourceOf, shapeBreakdown, parseRangeDays, SALE_SOURCES, SALES_RANGES,
} from "../../shared/insights.js";
import { similarSold, priceSuggestion, _resetPoolMemo } from "../src/pricing.js";
import { priceNudgesFor, salesBreakdown, watchersToNotify, forgetInsights, _resetInsightsMemo } from "../src/insights.js";
import { NOTIFY_CATEGORIES, categoryOf, INSTANT_EMAIL_TYPES } from "../../shared/notify-prefs.js";

// ---- pure helpers

const range = (prices) => suggestPrice({ sold: prices.map((price) => ({ price })) });

test("priceNudge: needs real evidence and a price well above the typical range", () => {
  const sug = range([2000, 2400, 2600, 3000, 2800]); // typical 24-28, median 26
  assert.equal(sug.source, "sold");
  assert.equal(priceNudge(2800, sug), null, "inside the range");
  assert.equal(priceNudge(3000, sug), null, "a little high is fine");
  const n = priceNudge(4500, sug);
  assert.ok(n, "well above");
  assert.equal(n.suggested, sug.high);
  assert.equal(n.saves, 4500 - sug.high);
  assert.equal(n.n, 5);
  assert.equal(n.source, "sold");
  assert.ok(n.over_pct > 50);
  assert.equal(priceNudge(4500, range([2000, 2400])), null, "two comparables is not enough evidence");
  assert.equal(priceNudge(4500, { source: null }), null);
  assert.equal(priceNudge(0, sug), null);
  assert.equal(priceNudge(NaN, sug), null);
});

test("priceNudge never suggests a drop of under a dollar", () => {
  const sug = { source: "sold", n: 5, low: 100, mid: 100, high: 100 };
  assert.equal(priceNudge(150, sug), null);
  assert.ok(priceNudge(500, sug));
});

test("trendPoints: ascending by date, drops rows without a date or price", () => {
  const pts = trendPoints([{ sold_at: 300, price: 2000 }, { sold_at: 100, price: 1000 }, { sold_at: null, price: 5 }, { sold_at: 200, price: 0 }, { sold_at: 100, price: 900 }]);
  assert.deepEqual(pts, [{ t: 100, p: 900 }, { t: 100, p: 1000 }, { t: 300, p: 2000 }]);
});

test("buildChart: scales dots into the plot area, marks the median and the owner's price, and describes itself", () => {
  const day = 86400, t0 = 1_800_000_000;
  const pts = [{ t: t0, p: 2000 }, { t: t0 + 5 * day, p: 3000 }, { t: t0 + 10 * day, p: 2500 }];
  const c = buildChart(pts, { width: 320, height: 168, marker: 4500 });
  assert.equal(c.dots.length, 3);
  assert.ok(c.dots.every((d) => d.x >= c.plot.x && d.x <= c.plot.x + c.plot.w && d.y >= c.plot.y && d.y <= c.plot.y + c.plot.h));
  assert.ok(c.dots[0].x < c.dots[1].x && c.dots[1].x < c.dots[2].x, "older sales are further left");
  assert.ok(c.dots[1].y < c.dots[0].y, "higher prices are higher up");
  assert.equal(c.median, 2500);
  assert.ok(c.markerY < c.dots[1].y, "the $45 marker sits above every sale");
  assert.equal(c.yTicks.length, 3);
  assert.equal(c.xTicks[0].label, shortDate(t0));
  assert.match(c.summary, /^3 similar items sold between .* and .*, from \$20 to \$30, typically \$25\.$/);
  assert.equal(buildChart([{ t: 1, p: 1 }]), null, "one point is not a trend");
  assert.equal(buildChart(null), null);
  const same = buildChart([{ t: t0, p: 2000 }, { t: t0, p: 2000 }]);
  assert.ok(same && same.dots.every((d) => Number.isFinite(d.x) && Number.isFinite(d.y)), "equal dates and prices do not divide by zero");
  assert.equal(buildChart(pts).markerY, null);
});

test("sales sources: bundle wins, then how the single item sold", () => {
  assert.equal(saleSourceOf({ source: "purchase", item_count: 1 }), "buy_now");
  assert.equal(saleSourceOf({ source: "auction_bin", item_count: 1 }), "buy_it_now");
  assert.equal(saleSourceOf({ source: "auction", item_count: 1 }), "auction");
  assert.equal(saleSourceOf({ source: "offer", item_count: 1 }), "offer");
  assert.equal(saleSourceOf({ source: "offer", item_count: 1, auto_offer: 1 }), "auto_offer");
  assert.equal(saleSourceOf({ source: "offer", item_count: 3, auto_offer: 1 }), "bundle");
  assert.equal(saleSourceOf({ source: "bundle", item_count: 2 }), "bundle");
  assert.equal(saleSourceOf({ source: "", item_count: 1 }), "buy_now");
  assert.deepEqual(SALE_SOURCES.map((s) => s.key), ["buy_now", "buy_it_now", "auction", "offer", "auto_offer", "bundle"]);
});

test("shapeBreakdown zero-fills, totals and gives shares", () => {
  const b = shapeBreakdown([{ k: "auction", n: 2, total: 3000 }, { k: "buy_now", n: 1, total: 1000 }]);
  assert.equal(b.rows.length, 6);
  assert.equal(b.count, 3);
  assert.equal(b.total, 4000);
  assert.deepEqual(b.rows.map((r) => r.count), [1, 0, 2, 0, 0, 0]);
  assert.equal(b.rows[2].share, 75);
  assert.equal(shapeBreakdown([]).total, 0);
  assert.equal(shapeBreakdown([]).rows[0].share, 0);
});

test("parseRangeDays only allows the offered ranges", () => {
  assert.equal(parseRangeDays("90"), 90);
  assert.equal(parseRangeDays("7"), 7);
  assert.equal(parseRangeDays("1"), 30);
  assert.equal(parseRangeDays("abc"), 30);
  assert.equal(parseRangeDays(null), 30);
  assert.deepEqual(SALES_RANGES.map((r) => r.days), [7, 30, 90, 365]);
});

test("the new watcher notice is an in-app auction notice with no instant email", () => {
  assert.equal(categoryOf("watched_auction_ended").id, "auctions");
  assert.ok(!INSTANT_EMAIL_TYPES.has("watched_auction_ended"));
  assert.ok(NOTIFY_CATEGORIES.length > 0);
});

// ---- D1

const NOW = 1_800_000_000;
const setup = () => {
  _resetPoolMemo(); _resetInsightsMemo();
  const { raw, DB } = freshPaymentsDb();
  raw.exec(`ALTER TABLE lots ADD COLUMN category TEXT; ALTER TABLE lots ADD COLUMN brand TEXT; ALTER TABLE lots ADD COLUMN condition TEXT;
    ALTER TABLE lots ADD COLUMN image_keys TEXT; ALTER TABLE lots ADD COLUMN image_width INTEGER; ALTER TABLE lots ADD COLUMN image_height INTEGER;
    ALTER TABLE lots ADD COLUMN created_at INTEGER; ALTER TABLE users ADD COLUMN is_demo INTEGER DEFAULT 0; ALTER TABLE users ADD COLUMN is_qa INTEGER DEFAULT 0; ALTER TABLE order_items ADD COLUMN created_at INTEGER;`);
  raw.exec(readFileSync(new URL("../migrations/0037_price_research.sql", import.meta.url), "utf8"));
  raw.exec(`CREATE TABLE offers (id TEXT PRIMARY KEY, lot_id TEXT, buyer_id TEXT, amount INTEGER, status TEXT, auto_action TEXT);
    CREATE TABLE favorites (user_id TEXT, lot_id TEXT);
    CREATE TABLE auction_maxes (lot_id TEXT, bidder_id TEXT);`);
  raw.prepare("INSERT INTO users (id, email, name, is_demo) VALUES ('s1','s@x.test','S',0), ('s2','o@x.test','O',0), ('b1','b@x.test','B',0)").run();
  let n = 0;
  const lot = (o) => {
    const id = o.id || `lot${++n}`;
    raw.prepare("INSERT INTO lots (id, seller_id, title, status, listing_type, current_bid, category, brand, condition, image_keys, image_width, image_height, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, o.seller || "s1", o.title || "Levi 501 jeans", o.status || "active", o.type || "fixed", o.price ?? 3000, o.category || "Fashion", o.brand ?? "Levi's", o.condition || "good", "k.jpg", 600, 800, NOW - n);
    return id;
  };
  const sell = (id, price, at, { source = "purchase", items = 1, seller = "s1", status = "pending", buyer = "b1" } = {}) => {
    raw.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, fee, total, status, source, item_count, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)").run("o_" + id, id, buyer, seller, price, 0, price, status, source, items, at);
    raw.prepare("INSERT INTO order_items (id, order_id, lot_id, price, created_at) VALUES (?,?,?,?,?)").run("oi_" + id, "o_" + id, id, price, at);
    raw.prepare("UPDATE lots SET status = 'sold' WHERE id = ?").run(id);
  };
  return { raw, env: { DB }, lot, sell };
};

test("similarSold: trend points, market range and nudge for an overpriced active listing", async () => {
  const { env, lot, sell } = setup();
  const me = lot({ title: "Levi 501 jeans", price: 9000 });
  [2000, 2400, 2600, 3000, 2800].forEach((p, i) => sell(lot({ title: "Levi 501 jeans" }), p, NOW - 1000 * (i + 1)));
  const out = await similarSold(env, me);
  assert.equal(out.trend.length, 5);
  assert.ok(out.trend.every((p, i, a) => !i || a[i - 1].t <= p.t), "oldest first");
  assert.equal(out.items.length, 5);
  assert.equal(out.market.source, "sold");
  assert.ok(out.nudge && out.nudge.price === 9000 && out.nudge.suggested === out.market.high);
  const fair = lot({ title: "Levi 501 jeans", price: 2800 });
  assert.equal((await similarSold(env, fair)).nudge, null);
  const auction = lot({ title: "Levi 501 jeans", price: 9000, type: "auction" });
  assert.equal((await similarSold(env, auction)).nudge, null, "auctions are never nudged");
  const soldOne = lot({ title: "Levi 501 jeans", price: 9000 }); sell(soldOne, 9000, NOW - 1);
  assert.equal((await similarSold(env, soldOne)).nudge, null, "sold listings are never nudged");
});

test("similarSold falls back to similar active listings when little has sold", async () => {
  const { env, lot } = setup();
  const me = lot({ title: "Levi 501 jeans", price: 9000 });
  for (const p of [1800, 2000, 2200, 2400]) lot({ title: "Levi 501 jeans", price: p });
  const out = await similarSold(env, me, { bypass: true });
  assert.equal(out.items.length, 0);
  assert.deepEqual(out.trend, []);
  assert.equal(out.market.source, "active");
  assert.ok(out.nudge && out.nudge.source === "active");
  const none = lot({ title: "Zzz quantum widget", price: 9000 });
  const o2 = await similarSold(env, none, { bypass: true });
  assert.equal(o2.market, null);
  assert.equal(o2.nudge, null);
});

test("priceSuggestion returns chart points only when the evidence is sold prices", async () => {
  const { env, lot, sell } = setup();
  for (const p of [1800, 2000, 2200]) lot({ title: "Levi 501 jeans", price: p });
  let out = await priceSuggestion(env, { title: "Levi 501 jeans", brand: "Levi's", category: "Fashion", condition: "good" });
  assert.equal(out.source, "active");
  assert.deepEqual(out.points, []);
  [2000, 2400, 2600, 3000].forEach((p, i) => sell(lot({ title: "Levi 501 jeans" }), p, NOW - 100 * (i + 1)));
  out = await priceSuggestion(env, { title: "Levi 501 jeans", brand: "Levi's", category: "Fashion", condition: "good" });
  assert.equal(out.source, "sold");
  assert.equal(out.points.length, 4);
  assert.ok(out.points.every((p) => p.t > 0 && p.p > 0));
});

test("priceNudgesFor: only my active fixed-price listings, biggest overshoot first, never auctions or other sellers", async () => {
  const { env, lot, sell } = setup();
  [2000, 2400, 2600, 3000, 2800].forEach((p, i) => sell(lot({ title: "Levi 501 jeans", seller: "s2" }), p, NOW - 1000 * (i + 1), { seller: "s2" }));
  const high = lot({ title: "Levi 501 jeans", price: 9000 });
  const higher = lot({ title: "Levi 501 original jeans", price: 12000 });
  lot({ title: "Levi 501 jeans", price: 2700 }); // fair
  lot({ title: "Levi 501 jeans", price: 20000, type: "auction" });
  lot({ title: "Levi 501 jeans", price: 20000, seller: "s2" });
  const out = await priceNudgesFor(env, "s1", {});
  assert.deepEqual(out.nudges.map((n) => n.id), [higher, high]);
  assert.equal(out.total, 2);
  assert.equal(out.checked, 3);
  assert.ok(out.nudges.every((n) => n.suggested < n.price && n.title && "image_keys" in n));
  assert.equal((await priceNudgesFor(env, "b1", {})).nudges.length, 0);
});

test("priceNudgesFor is reused briefly and dropped when the seller changes a price", async () => {
  const { raw, env, lot, sell } = setup();
  [2000, 2400, 2600, 3000, 2800].forEach((p, i) => sell(lot({ title: "Levi 501 jeans", seller: "s2" }), p, NOW - 1000 * (i + 1), { seller: "s2" }));
  const mine = lot({ title: "Levi 501 jeans", price: 9000 });
  assert.equal((await priceNudgesFor(env, "s1", {})).nudges.length, 1);
  raw.prepare("UPDATE lots SET current_bid = 2800 WHERE id = ?").run(mine);
  assert.equal((await priceNudgesFor(env, "s1", {})).nudges.length, 1, "cached");
  forgetInsights("s1");
  assert.equal((await priceNudgesFor(env, "s1", {})).nudges.length, 0, "dropped after the change");
});

test("priceNudgesFor reads a bounded number of rows (one listings read plus one pool per category)", async () => {
  const { raw, env, lot, sell } = setup();
  [2000, 2400, 2600, 3000, 2800].forEach((p, i) => sell(lot({ title: "Levi 501 jeans", seller: "s2" }), p, NOW - 1000 * (i + 1), { seller: "s2" }));
  for (let i = 0; i < 6; i++) lot({ title: "Levi 501 jeans", price: 9000 + i });
  let prepares = 0;
  const real = env.DB.prepare;
  env.DB = { ...env.DB, prepare: (sql) => { prepares++; return real(sql); } };
  await priceNudgesFor(env, "s1", {});
  assert.ok(prepares <= 3, `expected at most 3 queries, got ${prepares}`);
});

test("salesBreakdown: sorts every order into one source, ignores refunds and other sellers, and honours the range", async () => {
  const { raw, env, lot, sell } = setup();
  const day = 86400;
  const mk = (price, ago, o = {}) => { const id = lot({ title: "Thing " + price }); sell(id, price, NOW - ago * day, o); return id; };
  mk(1000, 1); // buy now
  mk(1100, 2, { source: "purchase" });
  mk(5000, 3, { source: "auction_bin" });
  mk(2000, 4, { source: "auction" });
  const o1 = mk(3000, 5, { source: "offer" });
  const o2 = mk(3500, 6, { source: "offer" });
  mk(7000, 7, { source: "bundle", items: 3 });
  mk(900, 8, { source: "offer", items: 2 }); // an accepted bundle offer is still a bundle
  mk(4000, 9, { status: "refunded" });
  mk(600, 10, { seller: "s2" });
  mk(800, 60); // outside 30 days
  raw.prepare("INSERT INTO offers (id, lot_id, buyer_id, amount, status, auto_action) VALUES ('f1', ?, 'b1', 3000, 'accepted', 'accepted'), ('f2', ?, 'b1', 3500, 'accepted', NULL)").run(o1, o2);
  const b = await salesBreakdown(env, "s1", "30", NOW);
  const by = Object.fromEntries(b.rows.map((r) => [r.key, r]));
  assert.deepEqual([by.buy_now.count, by.buy_now.total], [2, 2100]);
  assert.deepEqual([by.buy_it_now.count, by.buy_it_now.total], [1, 5000]);
  assert.deepEqual([by.auction.count, by.auction.total], [1, 2000]);
  assert.deepEqual([by.offer.count, by.offer.total], [1, 3500]);
  assert.deepEqual([by.auto_offer.count, by.auto_offer.total], [1, 3000]);
  assert.deepEqual([by.bundle.count, by.bundle.total], [2, 7900]);
  assert.equal(b.count, 8);
  assert.equal(b.total, 2100 + 5000 + 2000 + 3500 + 3000 + 7900);
  assert.equal(b.days, 30);
  const wide = await salesBreakdown(env, "s1", "365", NOW);
  assert.equal(wide.count, 9, "the 60-day-old sale shows up in a year");
  const week = await salesBreakdown(env, "s1", "7", NOW);
  assert.equal(week.count, 7, "everything from the last 7 days, bundles included");
  assert.equal((await salesBreakdown(env, "s1", "bogus", NOW)).days, 30);
  assert.equal((await salesBreakdown(env, "b1", "30", NOW)).count, 0);
  raw.exec("CREATE INDEX idx_orders_seller ON orders(seller_id, created_at DESC)"); // as in migration 0002
  const plan = raw.prepare("EXPLAIN QUERY PLAN SELECT COUNT(*) FROM orders WHERE seller_id = ? AND created_at >= ? AND status != 'refunded'").all("s1", 0).map((r) => r.detail).join(" ");
  assert.match(plan, /idx_orders_seller/);
});

test("watchersToNotify: watchers only, never the buyer, the seller, or anyone who bid", async () => {
  const { raw, env } = setup();
  for (const u of ["w1", "w2", "bidder", "buyer", "seller"]) raw.prepare("INSERT INTO favorites (user_id, lot_id) VALUES (?, 'L')").run(u);
  raw.prepare("INSERT INTO favorites (user_id, lot_id) VALUES ('other', 'M')").run();
  raw.prepare("INSERT INTO auction_maxes (lot_id, bidder_id) VALUES ('L', 'bidder'), ('L', 'bidder')").run();
  const ids = (await watchersToNotify(env, "L", "buyer", "seller")).sort();
  assert.deepEqual(ids, ["w1", "w2"]);
  assert.deepEqual(await watchersToNotify(env, "nope", "buyer", "seller"), []);
});
