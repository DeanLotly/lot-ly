import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { freshPaymentsDb } from "./helpers/d1-shim.mjs";
import { parseSubRatings, subRatingSummary, SUB_RATING_MIN_COUNT } from "../../shared/ratings.js";
import { zonedToUtcSeconds, utcToLocalInput, parseGoLive, isValidTimeZone, formatInZone, MIN_LEAD_SECONDS } from "../../shared/schedule.js";
import { sellFromStock, decrementStatement, pickStock } from "../src/stock.js";
import {
  createReservation, releaseReservation, sweepExpired, heldByOthers, reservationBlock, reservationView, completeReservation,
  activeReservations, NOT_RESERVED_BY_OTHERS_SQL, RESERVE_HOURS,
} from "../src/reservations.js";

const NOW = 1_800_000_000;

// ---- (a) sub-ratings

test("parseSubRatings: optional 1-5, blank means not rated, junk is refused", () => {
  assert.deepEqual(parseSubRatings({}), { rating_item: null, rating_shipping: null, rating_comms: null });
  assert.deepEqual(parseSubRatings({ sub_ratings: { item: 5, shipping: "4", comms: "" } }), { rating_item: 5, rating_shipping: 4, rating_comms: null });
  assert.deepEqual(parseSubRatings({ rating_item: 3 }), { rating_item: 3, rating_shipping: null, rating_comms: null });
  assert.match(parseSubRatings({ sub_ratings: { item: 6 } }).error, /Item as described/);
  assert.match(parseSubRatings({ sub_ratings: { shipping: 2.5 } }).error, /Shipping speed/);
  assert.match(parseSubRatings({ sub_ratings: { comms: -1 } }).error, /Communication/);
  assert.equal(parseSubRatings({ sub_ratings: { item: 0 } }).rating_item, null, "0 is how an empty star control reads");
});

test("subRatingSummary only shows a dimension once it has 3 or more ratings", () => {
  assert.equal(SUB_RATING_MIN_COUNT, 3);
  const row = { sub_item_avg: 4.666, sub_item_n: 3, sub_ship_avg: 5, sub_ship_n: 2, sub_comm_avg: 3.25, sub_comm_n: 8 };
  const out = subRatingSummary(row);
  assert.deepEqual(out.map((s) => [s.key, s.avg, s.count]), [["item", 4.7, 3], ["comms", 3.3, 8]]);
  assert.deepEqual(subRatingSummary({}), []);
  assert.deepEqual(subRatingSummary(null), []);
});

// ---- (c) schedule helpers

test("a go-live time on the seller's clock is stored in UTC, across daylight saving", () => {
  assert.equal(zonedToUtcSeconds("2026-12-10T09:30", "America/Chicago"), Date.UTC(2026, 11, 10, 15, 30) / 1000, "CST is UTC-6");
  assert.equal(zonedToUtcSeconds("2026-07-10T09:30", "America/Chicago"), Date.UTC(2026, 6, 10, 14, 30) / 1000, "CDT is UTC-5");
  assert.equal(zonedToUtcSeconds("2026-12-10T09:30", "Asia/Tokyo"), Date.UTC(2026, 11, 10, 0, 30) / 1000);
  assert.equal(zonedToUtcSeconds("2026-12-10T09:30", "UTC"), Date.UTC(2026, 11, 10, 9, 30) / 1000);
  assert.equal(zonedToUtcSeconds("2026-02-31T10:00", "UTC"), null, "not a real date");
  assert.equal(zonedToUtcSeconds("2026-12-10T25:00", "UTC"), null);
  assert.equal(zonedToUtcSeconds("nope", "UTC"), null);
  assert.equal(zonedToUtcSeconds("2026-12-10T09:30", "Mars/Base"), null);
  const t = Date.UTC(2026, 11, 10, 15, 30) / 1000;
  assert.equal(utcToLocalInput(t, "America/Chicago"), "2026-12-10T09:30");
  assert.match(formatInZone(t, "America/Chicago"), /9:30 AM/);
  assert.ok(isValidTimeZone("Europe/London") && !isValidTimeZone("") && !isValidTimeZone("x".repeat(80)));
});

test("parseGoLive: needs a zone, a future time within 60 days, and ignores bodies that don't ask", () => {
  assert.equal(parseGoLive({}, NOW), null);
  assert.equal(parseGoLive({ title: "x" }, NOW), null);
  const at = NOW + 3 * 86400;
  const local = utcToLocalInput(at, "America/Chicago");
  const ok = parseGoLive({ go_live_local: local, timezone: "America/Chicago" }, NOW);
  assert.deepEqual(ok, { at, tz: "America/Chicago" });
  assert.deepEqual(parseGoLive({ go_live_at: new Date(at * 1000).toISOString() }, NOW), { at, tz: "UTC" });
  assert.deepEqual(parseGoLive({ go_live_at: at }, NOW), { at, tz: "UTC" });
  assert.match(parseGoLive({ go_live_local: local }, NOW).error, /time zone/i);
  assert.match(parseGoLive({ go_live_local: local, timezone: "Nope/Zone" }, NOW).error, /time zone/i);
  assert.match(parseGoLive({ go_live_at: "2026-12-10T09:30:00" }, NOW).error, /offset/);
  assert.match(parseGoLive({ go_live_at: NOW + 10 }, NOW).error, /couple of minutes/);
  assert.ok(MIN_LEAD_SECONDS >= 60);
  assert.match(parseGoLive({ go_live_at: NOW + 90 * 86400 }, NOW).error, /60 days/);
  assert.match(parseGoLive({ go_live_local: "2026-13-40T10:00", timezone: "UTC" }, NOW).error, /isn't valid/);
});

// ---- (b) reservations, on the real schema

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
    CREATE TABLE offer_items (offer_id TEXT, lot_id TEXT, price INTEGER, position INTEGER, PRIMARY KEY (offer_id, lot_id));
    CREATE TABLE reviews (id TEXT PRIMARY KEY, order_id TEXT, reviewer_id TEXT, reviewee_id TEXT, role TEXT, rating INTEGER, hidden_at INTEGER);`);
  for (const f of ["0037_price_research", "0039_multi_quantity_variations", "0040_ratings_reservations_scheduling"]) {
    raw.exec(readFileSync(new URL(`../migrations/${f}.sql`, import.meta.url), "utf8"));
  }
  raw.prepare("INSERT INTO users (id, email, name) VALUES ('s1','s@x.test','S'), ('a','a@x.test','A'), ('b','b@x.test','B'), ('c','c@x.test','C')").run();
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
  const variant = (lotId, id, opt1, quantity) => raw.prepare("INSERT INTO lot_variants (id, lot_id, opt1, opt2, quantity, position) VALUES (?,?,?,?,?,0)").run(id, lotId, opt1, "", quantity);
  const getLot = (id) => ({ ...raw.prepare("SELECT * FROM lots WHERE id = ?").get(id) });
  return { raw, env, lot, variant, getLot };
};
const order = (o = {}) => ({ fee: 100, shipping: 0, shippingType: "free", source: "purchase", status: "pending", address: null, ...o });

test("a single-item hold: only one at a time, only the held buyer passes the sale guard, expiry frees it", async () => {
  const { raw, env, lot, getLot } = setup();
  const id = lot();
  const l = getLot(id);
  assert.deepEqual(RESERVE_HOURS, [24, 48]);
  assert.match((await createReservation(env, NOW, { lot: l, buyerId: "a", hours: 12 })).error, /24 or 48/);
  const r = await createReservation(env, NOW, { lot: l, buyerId: "a", hours: 24 });
  assert.ok(r.ok);
  assert.equal(r.expires_at, NOW + 24 * 3600);
  assert.equal((await createReservation(env, NOW, { lot: l, buyerId: "b", hours: 24 })).code, "already_reserved", "a second hold on the same item is refused");
  assert.equal((await createReservation(env, NOW, { lot: l, buyerId: "a", hours: 48 })).code, "already_reserved_for_buyer");
  assert.equal(await heldByOthers(env, id, { exceptBuyer: "b", now: NOW + 10 }), 1);
  assert.equal(await heldByOthers(env, id, { exceptBuyer: "a", now: NOW + 10 }), 0, "the held buyer isn't blocked by their own hold");
  assert.equal((await reservationBlock(env, l, "b", NOW + 10)).code, "reserved");
  assert.equal(await reservationBlock(env, l, "a", NOW + 10), null);
  // The single-item sale statement used by checkout and accepted offers.
  const sale = (who, at) => raw.prepare(`UPDATE lots SET status = 'sold' WHERE id = ? AND status = 'active' AND ${NOT_RESERVED_BY_OTHERS_SQL}`).run(id, at, who).changes;
  assert.equal(sale("b", NOW + 10), 0, "another buyer can't buy a held item");
  assert.equal(getLot(id).status, "active");
  // After the hold lapses (even before the cron sweeps it) everyone can buy.
  assert.equal(await heldByOthers(env, id, { exceptBuyer: "b", now: NOW + 24 * 3600 }), 0);
  assert.equal(sale("b", NOW + 24 * 3600), 1);
  assert.equal(getLot(id).status, "sold");
});

test("the cron sweep expires lapsed holds and a new hold can follow", async () => {
  const { raw, env, lot, getLot } = setup();
  const id = lot();
  await createReservation(env, NOW, { lot: getLot(id), buyerId: "a", hours: 24 });
  assert.deepEqual(await sweepExpired(env, NOW + 100), [], "nothing lapsed yet");
  const gone = await sweepExpired(env, NOW + 24 * 3600 + 1);
  assert.equal(gone.length, 1);
  assert.deepEqual([gone[0].buyer_id, gone[0].seller_id, gone[0].lot_id], ["a", "s1", id]);
  assert.equal(raw.prepare("SELECT status FROM reservations").get().status, "expired");
  assert.deepEqual(await sweepExpired(env, NOW + 30 * 3600), [], "swept once");
  const again = await createReservation(env, NOW + 30 * 3600, { lot: getLot(id), buyerId: "b", hours: 48 });
  assert.ok(again.ok);
  // A lapsed row the cron hasn't swept yet never blocks a new hold either.
  const id2 = lot();
  await createReservation(env, NOW, { lot: getLot(id2), buyerId: "a", hours: 24 });
  assert.ok((await createReservation(env, NOW + 25 * 3600, { lot: getLot(id2), buyerId: "b", hours: 24 })).ok);
});

test("release ends a hold early and frees the item; completing marks it bought", async () => {
  const { raw, env, lot, getLot } = setup();
  const id = lot();
  const r = await createReservation(env, NOW, { lot: getLot(id), buyerId: "a", hours: 24 });
  assert.ok(await releaseReservation(env, NOW + 5, r.id));
  assert.equal(await releaseReservation(env, NOW + 6, r.id), null, "already ended");
  assert.equal(await reservationBlock(env, getLot(id), "b", NOW + 7), null);
  const r2 = await createReservation(env, NOW + 8, { lot: getLot(id), buyerId: "b", hours: 24 });
  await completeReservation(env, NOW + 9, id, "b");
  assert.equal(raw.prepare("SELECT status FROM reservations WHERE id = ?").get(r2.id).status, "completed");
  assert.equal((await activeReservations(env, id, NOW + 10)).length, 0);
});

test("not allowed on a sold, ended, auction or already-sold-out listing", async () => {
  const { env, lot, getLot } = setup();
  assert.equal((await createReservation(env, NOW, { lot: getLot(lot({ status: "sold" })), buyerId: "a", hours: 24 })).code, "unavailable");
  assert.equal((await createReservation(env, NOW, { lot: getLot(lot({ type: "auction" })), buyerId: "a", hours: 24 })).code, "unavailable");
  assert.equal((await createReservation(env, NOW, { lot: getLot(lot({ quantity: 3 })), buyerId: "a", hours: 24, quantity: 4 })).code, "not_enough_stock");
});

test("a held variant: others can still buy the rest, never the held unit; the held buyer can buy theirs", async () => {
  const { raw, env, lot, variant, getLot } = setup();
  const id = lot({ quantity: 3, dims: ["Size"] });
  variant(id, "vM", "M", 2); variant(id, "vL", "L", 1);
  const l = getLot(id);
  const vM = raw.prepare("SELECT * FROM lot_variants WHERE id = 'vM'").get();
  const vL = raw.prepare("SELECT * FROM lot_variants WHERE id = 'vL'").get();
  assert.ok((await createReservation(env, NOW, { lot: l, buyerId: "a", hours: 24, variant: vL, quantity: 1 })).ok);
  assert.equal((await createReservation(env, NOW, { lot: l, buyerId: "b", hours: 24, variant: vL, quantity: 1 })).code, "not_enough_stock", "the only L is already held");
  assert.ok((await createReservation(env, NOW, { lot: l, buyerId: "b", hours: 24, variant: vM, quantity: 1 })).ok, "one of two M held for B");
  // C wants M: only one is free; two fails, one works, the next fails.
  assert.equal((await sellFromStock(env, NOW + 1, { lot: l, variant: vM, qty: 2, unit: 2000, buyerId: "c", order: order() })).ok, false);
  assert.equal((await sellFromStock(env, NOW + 1, { lot: l, variant: vM, qty: 1, unit: 2000, buyerId: "c", order: order() })).ok, true);
  assert.equal((await sellFromStock(env, NOW + 1, { lot: l, variant: vM, qty: 1, unit: 2000, buyerId: "c", order: order() })).ok, false, "the last M is B's");
  assert.equal((await sellFromStock(env, NOW + 1, { lot: l, variant: vL, qty: 1, unit: 2000, buyerId: "c", order: order() })).ok, false, "the L is A's");
  // pickStock explains it.
  const pick = await pickStock(env, l, "vL", 1, { buyerId: "c", now: NOW + 1 });
  assert.equal(pick.code, "reserved");
  const mine = await pickStock(env, l, "vL", 1, { buyerId: "a", now: NOW + 1 });
  assert.equal(mine.error, undefined);
  // The held buyers buy their own units.
  assert.equal((await sellFromStock(env, NOW + 2, { lot: l, variant: vL, qty: 1, unit: 2000, buyerId: "a", order: order() })).ok, true);
  assert.equal((await sellFromStock(env, NOW + 2, { lot: l, variant: vM, qty: 1, unit: 2000, buyerId: "b", order: order() })).ok, true);
  assert.equal(getLot(id).status, "sold", "everything is gone");
  assert.equal(raw.prepare("SELECT SUM(quantity) AS n FROM lot_variants").get().n, 0);
});

test("race: buyers rush a pool of 4 units while 1 is held for A; others get exactly 3, A still gets theirs", async () => {
  const { raw, env, lot, getLot } = setup();
  const id = lot({ quantity: 4 });
  const l = getLot(id);
  assert.ok((await createReservation(env, NOW, { lot: l, buyerId: "a", hours: 24, quantity: 1 })).ok);
  const rush = await Promise.all(["b", "c", "b", "c", "b", "c", "b", "c"].map((who) =>
    sellFromStock(env, NOW + 1, { lot: l, qty: 1, unit: 2000, buyerId: who, order: order() })));
  assert.equal(rush.filter((r) => r.ok).length, 3, "never more than the units not held for A");
  assert.equal(getLot(id).quantity, 1);
  assert.equal((await sellFromStock(env, NOW + 2, { lot: l, qty: 1, unit: 2000, buyerId: "a", order: order() })).ok, true);
  assert.equal(getLot(id).quantity, 0);
  assert.equal(getLot(id).status, "sold");
});

test("race: two reserve requests for the last free unit, exactly one wins", async () => {
  const { raw, env, lot, variant, getLot } = setup();
  const id = lot({ quantity: 1, dims: ["Size"] });
  variant(id, "vS", "S", 1);
  const l = getLot(id);
  const vS = raw.prepare("SELECT * FROM lot_variants WHERE id = 'vS'").get();
  const res = await Promise.all(["a", "b", "c"].map((who) => createReservation(env, NOW, { lot: l, buyerId: who, hours: 24, variant: vS, quantity: 1 })));
  assert.equal(res.filter((r) => r.ok).length, 1);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM reservations WHERE status = 'active'").get().n, 1);
});

test("a buy that races a reserve of a single item can't end with both", async () => {
  const { raw, env, lot, getLot } = setup();
  const id = lot();
  const l = getLot(id);
  // The sale statement runs first (buyer b), then the seller's hold is attempted: the hold sees a sold listing.
  raw.prepare(`UPDATE lots SET status = 'sold' WHERE id = ? AND status = 'active' AND ${NOT_RESERVED_BY_OTHERS_SQL}`).run(id, NOW, "b");
  assert.equal((await createReservation(env, NOW, { lot: l, buyerId: "a", hours: 24 })).code, "unavailable");
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM reservations").get().n, 0);
});

test("reservationView: what each viewer sees, per variant and for the listing", async () => {
  const { raw, env, lot, variant, getLot } = setup();
  // single item
  const one = lot();
  await createReservation(env, NOW, { lot: getLot(one), buyerId: "a", hours: 48 });
  const forB = await reservationView(env, getLot(one), [], "b", NOW + 5);
  assert.equal(forB.reserved, true); assert.equal(forB.mine, null); assert.equal(forB.reservations, undefined);
  const forA = await reservationView(env, getLot(one), [], "a", NOW + 5);
  assert.equal(forA.reserved, false); assert.equal(forA.mine.quantity, 1); assert.equal(forA.mine.expires_at, NOW + 48 * 3600);
  const forSeller = await reservationView(env, getLot(one), [], "s1", NOW + 5);
  assert.equal(forSeller.reserved, false); assert.equal(forSeller.reservations.length, 1); assert.equal(forSeller.reservations[0].buyer_id, "a");
  assert.equal((await reservationView(env, getLot(one), [], null, NOW + 5)).reserved, true, "anonymous visitors see Reserved");
  // variations: Reserved only when every variant with stock is held
  const id = lot({ quantity: 2, dims: ["Size"] });
  variant(id, "x1", "S", 1); variant(id, "x2", "M", 1);
  const vs = () => raw.prepare("SELECT * FROM lot_variants WHERE lot_id = ? ORDER BY opt1").all(id).map((v) => ({ ...v }));
  const vS = vs().find((v) => v.opt1 === "S"), vM = vs().find((v) => v.opt1 === "M");
  await createReservation(env, NOW, { lot: getLot(id), buyerId: "a", hours: 24, variant: vS, quantity: 1 });
  let rows = vs();
  let view = await reservationView(env, getLot(id), rows, "c", NOW + 5);
  assert.equal(view.reserved, false, "M is still free");
  assert.deepEqual(rows.map((v) => [v.opt1, v.held]), [["M", 0], ["S", 1]]);
  await createReservation(env, NOW, { lot: getLot(id), buyerId: "b", hours: 24, variant: vM, quantity: 1 });
  rows = vs();
  view = await reservationView(env, getLot(id), rows, "c", NOW + 5);
  assert.equal(view.reserved, true, "every unit is held");
  rows = vs();
  view = await reservationView(env, getLot(id), rows, "a", NOW + 5);
  assert.equal(view.reserved, false, "A can still buy the S held for them");
  assert.equal(view.mine.variant_label, "Size: S");
});

test("decrementStatement is unchanged for buyers when nothing is held", async () => {
  const { raw, env, lot, getLot } = setup();
  const id = lot({ quantity: 2 });
  const l = getLot(id);
  const res = await env.DB.batch([decrementStatement(env, { lot: l, qty: 2, buyerId: "b", now: NOW })]);
  assert.equal(res[0].meta.changes, 1);
  assert.equal(getLot(id).quantity, 0);
});

test("migration 0040: existing reviews keep NULL sub-ratings, new tables and indexes exist", () => {
  const { raw } = setup();
  raw.prepare("INSERT INTO reviews (id, reviewee_id, role, rating) VALUES ('r1','s1','buyer',5)").run();
  const r = raw.prepare("SELECT rating, rating_item, rating_shipping, rating_comms FROM reviews WHERE id = 'r1'").get();
  assert.deepEqual({ ...r }, { rating: 5, rating_item: null, rating_shipping: null, rating_comms: null });
  const idx = raw.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name IN ('reservations','lots')").all().map((x) => x.name);
  for (const n of ["idx_resv_active_buyer", "idx_resv_active_item", "idx_resv_expiry", "idx_lots_scheduled"]) assert.ok(idx.includes(n), n);
  const cols = raw.prepare("PRAGMA table_info(lots)").all().map((c) => c.name);
  assert.ok(cols.includes("scheduled_at") && cols.includes("scheduled_tz"));
  const u = raw.prepare("SELECT sub_item_n, sub_ship_n, sub_comm_n FROM users WHERE id = 's1'").get();
  assert.deepEqual({ ...u }, { sub_item_n: 0, sub_ship_n: 0, sub_comm_n: 0 });
});
