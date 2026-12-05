import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { freshPaymentsDb } from "./helpers/d1-shim.mjs";
import {
  buyerGate, strikeCount, parseRequirements, requirementsOf, voidUnpaidOrder, sweepUnpaidOrders,
  STRIKE_LIMIT, CHECKOUT_WINDOW_SEC, POLITE_MSG, BLOCKED_BY_YOU_MSG,
} from "../src/protections.js";
import { eligibility, createSecondChance, acceptSecondChance, closeSecondChance, sweepSecondChances, activeOffer, offersForViewer, SECOND_CHANCE_HOURS } from "../src/second-chance.js";
import { parseSalesRange, salesCsvLine, salesCsvStream, csvCell, CSV_HEADER, CSV_MAX_DAYS } from "../src/sales-csv.js";
import { cancelledSummary, cancelReasonLabel } from "../../shared/cancel.js";
import { orderThreadBody } from "../src/thread.js";
import { saleSourceOf } from "../../shared/insights.js";
import { NOTIFY_CATEGORIES } from "../../shared/notify-prefs.js";

const NOW = 1_800_000_000;
const DAY = 86400;

const setup = () => {
  const { raw, DB } = freshPaymentsDb();
  raw.exec(`ALTER TABLE lots ADD COLUMN category TEXT; ALTER TABLE lots ADD COLUMN brand TEXT; ALTER TABLE lots ADD COLUMN condition TEXT;
    ALTER TABLE lots ADD COLUMN image_keys TEXT; ALTER TABLE lots ADD COLUMN image_width INTEGER; ALTER TABLE lots ADD COLUMN image_height INTEGER;
    ALTER TABLE lots ADD COLUMN created_at INTEGER; ALTER TABLE lots ADD COLUMN size TEXT; ALTER TABLE users ADD COLUMN is_demo INTEGER DEFAULT 0;
    ALTER TABLE users ADD COLUMN email_verified_at INTEGER; ALTER TABLE users ADD COLUMN username TEXT;
    ALTER TABLE lots ADD COLUMN reserve_price INTEGER; ALTER TABLE lots ADD COLUMN relisted_from TEXT; ALTER TABLE lots ADD COLUMN relisted_to TEXT;
    ALTER TABLE lots ADD COLUMN closed_reason TEXT; ALTER TABLE lots ADD COLUMN ends_at INTEGER;
    ALTER TABLE order_items ADD COLUMN created_at INTEGER; ALTER TABLE order_items ADD COLUMN title TEXT; ALTER TABLE order_items ADD COLUMN image_keys TEXT;
    ALTER TABLE orders ADD COLUMN ship_name TEXT; ALTER TABLE orders ADD COLUMN ship_line1 TEXT; ALTER TABLE orders ADD COLUMN ship_line2 TEXT;
    ALTER TABLE orders ADD COLUMN ship_city TEXT; ALTER TABLE orders ADD COLUMN ship_state TEXT; ALTER TABLE orders ADD COLUMN ship_zip TEXT;
    ALTER TABLE orders ADD COLUMN ship_country TEXT; ALTER TABLE orders ADD COLUMN subtotal INTEGER; ALTER TABLE orders ADD COLUMN discount INTEGER;
    ALTER TABLE orders ADD COLUMN discount_percent REAL;
    CREATE TABLE offers (id TEXT PRIMARY KEY, lot_id TEXT, buyer_id TEXT, amount INTEGER, status TEXT, auto_action TEXT);
    CREATE TABLE offer_items (offer_id TEXT, lot_id TEXT, price INTEGER, position INTEGER, PRIMARY KEY (offer_id, lot_id));
    CREATE TABLE reviews (id TEXT PRIMARY KEY, order_id TEXT, reviewer_id TEXT, reviewee_id TEXT, role TEXT, rating INTEGER, hidden_at INTEGER);
    CREATE TABLE blocks (blocker_id TEXT NOT NULL, blocked_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (blocker_id, blocked_id));
    CREATE TABLE auction_maxes (lot_id TEXT NOT NULL, bidder_id TEXT NOT NULL, max_amount INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (lot_id, bidder_id));`);
  for (const f of ["0036_order_cancellation", "0037_price_research", "0039_multi_quantity_variations", "0040_ratings_reservations_scheduling", "0041_seller_protections"]) {
    raw.exec(readFileSync(new URL(`../migrations/${f}.sql`, import.meta.url), "utf8"));
  }
  raw.prepare("INSERT INTO users (id, email, name, username, email_verified_at) VALUES ('s1','s@x.test','Seller','shop',?), ('a','a@x.test','A','alice',?), ('b','b@x.test','B','bob',NULL), ('c','c@x.test','C','carol',?), ('d','d@x.test','D','dave',?)").run(NOW, NOW, NOW, NOW);
  const env = { DB };
  const sent = [];
  const deps = {
    notify: async (_env, _now, rec) => { sent.push(rec); return true; },
    postOrderThreadEvent: async () => true,
    postThreadEvent: async () => true,
    unarchiveThread: async () => true,
    createOrder: async (e, now, { lot, buyerId, amount, source, id }) => {
      raw.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, fee, total, source, status, created_at, shipping, item_count) VALUES (?,?,?,?,?,?,?,?, 'awaiting_checkout', ?, 0, 1)")
        .run(id, lot.id, buyerId, lot.seller_id, amount, 0, amount, source, now);
      raw.prepare("INSERT INTO order_items (id, order_id, lot_id, price, position, title, created_at) VALUES (?,?,?,?,0,?,?)").run("oi_" + id, id, lot.id, amount, lot.title, now);
      return { id, amount, fee: 0, shipping: 0, total: amount, status: "awaiting_checkout" };
    },
  };
  const lot = (o = {}) => {
    const id = o.id || "L" + Math.random().toString(36).slice(2, 8);
    raw.prepare("INSERT INTO lots (id, seller_id, title, status, listing_type, current_bid, image_keys, created_at, reserve_price, closed_reason, ends_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, "s1", o.title || "Vase", o.status || "active", o.type || "auction", o.price ?? 5000, "k1", NOW - 10 * DAY, o.reserve ?? null, o.closed ?? null, NOW - DAY);
    return id;
  };
  const maxes = (lotId, rows) => { for (const [who, amt] of rows) raw.prepare("INSERT INTO auction_maxes VALUES (?,?,?,?,?)").run(lotId, who, amt, NOW - 5 * DAY, NOW - 5 * DAY); };
  const getLot = (id) => ({ ...raw.prepare("SELECT * FROM lots WHERE id = ?").get(id) });
  const insertOrder = (o) => {
    const id = o.id || "O" + Math.random().toString(36).slice(2, 8);
    raw.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, fee, total, source, status, created_at, shipping, item_count, checkout_due_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,1,?)")
      .run(id, o.lot, o.buyer, "s1", o.amount ?? 5000, 0, o.amount ?? 5000, o.source || "auction", o.status || "awaiting_checkout", o.at ?? NOW, o.shipping ?? 0, o.due ?? null);
    raw.prepare("INSERT INTO order_items (id, order_id, lot_id, price, position, title, created_at) VALUES (?,?,?,?,0,?,?)").run("oi_" + id, id, o.lot, o.amount ?? 5000, "Vase", o.at ?? NOW);
    return id;
  };
  return { raw, env, deps, sent, lot, maxes, getLot, insertOrder };
};

// ---- (a) gates

test("a blocked buyer can't buy, bid, offer or message, and the message does not say who blocked whom", async () => {
  const { raw, env } = setup();
  raw.prepare("INSERT INTO blocks VALUES ('s1','a',?)").run(NOW);
  for (const action of ["buy", "offer", "bid"]) {
    const g = await buyerGate(env, NOW, { actorId: "a", otherId: "s1", action });
    assert.equal(g.status, 403);
    assert.equal(g.error, POLITE_MSG);
    assert.equal(g.code, "unavailable");
    assert.doesNotMatch(g.error, /block/i);
  }
  const m = await buyerGate(env, NOW, { actorId: "a", otherId: "s1", action: "message" });
  assert.doesNotMatch(m.error, /block/i);
  assert.equal((await buyerGate(env, NOW, { actorId: "a", otherId: "s1", action: "checkout" })).code, "unavailable");
  // The seller who set the block hears the truth, and can unblock.
  const mine = await buyerGate(env, NOW, { actorId: "s1", otherId: "a", action: "message" });
  assert.equal(mine.code, "blocked_by_you");
  assert.equal(mine.error, BLOCKED_BY_YOU_MSG);
  // Others are not affected, and you can always act on your own things.
  assert.equal(await buyerGate(env, NOW, { actorId: "b", otherId: "s1", action: "buy" }), null);
  assert.equal(await buyerGate(env, NOW, { actorId: "s1", otherId: "s1", action: "buy" }), null);
});

test("shop-wide unpaid rule: 2 strikes in 90 days blocks buying, bidding and offers; old strikes and other sellers' switches don't", async () => {
  const { raw, env } = setup();
  const strike = (id, buyer, at) => raw.prepare("INSERT INTO buyer_strikes (id, buyer_id, seller_id, order_id, lot_id, amount, reason, created_at) VALUES (?,?,?,?,?,?,?,?)").run(id, buyer, "s1", "o_" + id, "L", 100, "expired", at);
  strike("1", "a", NOW - 10 * DAY); strike("2", "a", NOW - 80 * DAY);
  strike("3", "b", NOW - 10 * DAY); strike("4", "b", NOW - 95 * DAY);
  assert.equal(STRIKE_LIMIT, 2);
  assert.equal(await strikeCount(env, "a", NOW), 2);
  assert.equal(await strikeCount(env, "b", NOW), 1, "a strike older than 90 days is forgotten");
  // Off by default: nobody is turned away.
  assert.equal(await buyerGate(env, NOW, { actorId: "a", otherId: "s1", action: "buy" }), null);
  raw.prepare("UPDATE users SET req_unpaid_block = 1 WHERE id = 's1'").run();
  for (const action of ["buy", "offer", "bid"]) assert.equal((await buyerGate(env, NOW, { actorId: "a", otherId: "s1", action })).error, POLITE_MSG);
  assert.equal(await buyerGate(env, NOW, { actorId: "b", otherId: "s1", action: "buy" }), null, "one strike in the window is fine");
  assert.equal(await buyerGate(env, NOW, { actorId: "c", otherId: "s1", action: "bid" }), null);
  // Messaging an unpaid-rule seller is still allowed: it is how a buyer can sort things out.
  assert.equal(await buyerGate(env, NOW, { actorId: "a", otherId: "s1", action: "message" }), null);
  // The rule belongs to the seller who turned it on.
  assert.equal(await buyerGate(env, NOW, { actorId: "a", otherId: "c", action: "buy" }), null);
  assert.equal(await buyerGate(env, NOW + 20 * DAY, { actorId: "a", otherId: "s1", action: "buy" }), null, "once the older strike ages out, the buyer is welcome again");
});

test("bidding requirements: verified email and a completed purchase, only above the threshold, bids only", async () => {
  const { raw, env, lot } = setup();
  const l = lot({ price: 3000 });
  const lotRow = raw.prepare("SELECT * FROM lots WHERE id = ?").get(l);
  raw.prepare("UPDATE users SET req_verified_email = 1, req_bid_threshold_cents = 5000 WHERE id = 's1'").run();
  const bid = (who, amountCents, cur = 3000) => buyerGate(env, NOW, { actorId: who, otherId: "s1", action: "bid", amountCents, lot: { ...lotRow, current_bid: cur } });
  assert.equal(await bid("b", 4000), null, "under the threshold: no requirement");
  const g = await bid("b", 6000);
  assert.equal(g.code, "verify_email");
  assert.match(g.error, /verify their email/);
  assert.match(g.error, /\$50\.00/);
  assert.equal(await bid("a", 6000), null, "a verified bidder passes");
  assert.equal((await bid("b", 4000, 7000)).code, "verify_email", "the current price above the threshold counts too");
  assert.equal(await buyerGate(env, NOW, { actorId: "b", otherId: "s1", action: "buy" }), null, "buying outright is not bidding");
  assert.equal(await buyerGate(env, NOW, { actorId: "b", otherId: "s1", action: "offer" }), null);
  // Prior purchase: needs a delivered / picked-up / confirmed order.
  raw.prepare("UPDATE users SET req_verified_email = 0, req_prior_purchase = 1 WHERE id = 's1'").run();
  assert.equal((await bid("a", 6000)).code, "needs_purchase");
  const other = lot({ title: "Past" });
  raw.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, fee, total, source, status, created_at, shipping, item_count) VALUES ('p1',?, 'a','c',100,0,100,'purchase','shipped',?,0,1)").run(other, NOW);
  assert.equal((await bid("a", 6000)).code, "needs_purchase", "shipped is not completed yet");
  raw.prepare("UPDATE orders SET status = 'delivered' WHERE id = 'p1'").run();
  assert.equal(await bid("a", 6000), null);
  // threshold 0 means every bid
  raw.prepare("UPDATE users SET req_bid_threshold_cents = 0 WHERE id = 's1'").run();
  assert.equal((await bid("c", 100)).code, "needs_purchase");
});

test("parseRequirements and requirementsOf round-trip and refuse junk", () => {
  assert.deepEqual(parseRequirements({}), { sets: [] });
  assert.deepEqual(parseRequirements({ req_unpaid_block: true, req_verified_email: 0, req_prior_purchase: "yes", req_bid_threshold: "25.50" }).sets,
    [["req_unpaid_block", 1], ["req_verified_email", 0], ["req_prior_purchase", 1], ["req_bid_threshold_cents", 2550]]);
  assert.deepEqual(parseRequirements({ req_bid_threshold_cents: "" }).sets, [["req_bid_threshold_cents", 0]]);
  assert.match(parseRequirements({ req_bid_threshold: "abc" }).error, /valid amount/);
  assert.match(parseRequirements({ req_bid_threshold_cents: -5 }).error, /valid amount/);
  assert.deepEqual(requirementsOf({ req_unpaid_block: 1, req_bid_threshold_cents: 900 }), { unpaid_block: true, verified_email: false, prior_purchase: false, bid_threshold_cents: 900 });
});

// ---- unpaid orders and strikes

test("an unpaid order is cancelled once, the buyer gets exactly one strike and both sides are told", async () => {
  const { raw, env, deps, sent, lot, insertOrder, getLot } = setup();
  const l = lot({ status: "sold" });
  const o = insertOrder({ lot: l, buyer: "a" });
  const row = { ...raw.prepare("SELECT * FROM orders WHERE id = ?").get(o), title: "Vase" };
  assert.equal(await voidUnpaidOrder(env, NOW + 5 * DAY, row, { reason: "expired" }, deps), true);
  const after = raw.prepare("SELECT * FROM orders WHERE id = ?").get(o);
  assert.equal(after.status, "refunded");
  assert.equal(after.cancel_reason, "nonpayment");
  assert.equal(after.cancel_by, "buyer", "not seller-fault: it must stay out of the seller cancellation rate");
  assert.ok(after.cancelled_at);
  assert.equal(await strikeCount(env, "a", NOW + 5 * DAY), 1);
  assert.deepEqual(sent.map((s) => [s.userId, s.type]).sort(), [["a", "unpaid_order_cancelled"], ["s1", "unpaid_order_seller"]]);
  // Idempotent: a second pass neither re-cancels nor adds a strike or notices.
  assert.equal(await voidUnpaidOrder(env, NOW + 5 * DAY, row, { reason: "expired" }, deps), false);
  assert.equal(await strikeCount(env, "a", NOW + 5 * DAY), 1);
  assert.equal(sent.length, 2);
  assert.equal(getLot(l).sold_at ?? null, null, "the sold marker is cleared so the listing can be relisted");
});

test("the cron sweep stamps deadlines on old rows, then only cancels orders past their deadline", async () => {
  const { raw, env, deps, lot, insertOrder } = setup();
  const l1 = lot({ status: "sold" }), l2 = lot({ status: "sold" }), l3 = lot({ status: "sold" });
  const stale = insertOrder({ lot: l1, buyer: "a", at: NOW - 4 * DAY });                 // no deadline stored yet
  const fresh = insertOrder({ lot: l2, buyer: "b", at: NOW - 1 * DAY });
  const due = insertOrder({ lot: l3, buyer: "c", at: NOW - 5 * DAY, due: NOW - 60 });    // stamped and lapsed
  assert.equal(await sweepUnpaidOrders(env, NOW, deps), 2);
  const status = (id) => raw.prepare("SELECT status FROM orders WHERE id = ?").get(id).status;
  assert.equal(status(stale), "refunded");
  assert.equal(status(due), "refunded");
  assert.equal(status(fresh), "awaiting_checkout");
  assert.equal(raw.prepare("SELECT checkout_due_at FROM orders WHERE id = ?").get(fresh).checkout_due_at, NOW - 1 * DAY + CHECKOUT_WINDOW_SEC);
  assert.equal(await sweepUnpaidOrders(env, NOW, deps), 0, "nothing left to do");
  assert.equal(await sweepUnpaidOrders(env, NOW + 3 * DAY, deps), 1, "the fresh one lapses three days after it was placed");
});

test("paid orders and other statuses are never swept", async () => {
  const { raw, env, deps, lot, insertOrder } = setup();
  const l = lot({ status: "sold" });
  const o = insertOrder({ lot: l, buyer: "a", status: "pending", at: NOW - 30 * DAY, due: NOW - 20 * DAY });
  assert.equal(await sweepUnpaidOrders(env, NOW, deps), 0);
  assert.equal(raw.prepare("SELECT status FROM orders WHERE id = ?").get(o).status, "pending");
});

// ---- (b) second-chance offers

test("after a non-paying winner: the next bidder is the candidate, at their own highest bid; the winner and blocked buyers are not", async () => {
  const { raw, env, deps, lot, maxes, insertOrder } = setup();
  const l = lot({ status: "sold", price: 9000 });
  maxes(l, [["a", 9000], ["b", 7000], ["c", 6000], ["d", 5000]]);
  raw.prepare("INSERT INTO blocks VALUES ('s1','c',?)").run(NOW);
  const o = insertOrder({ lot: l, buyer: "a", amount: 9000 });
  let el = await eligibility(env, NOW, raw.prepare("SELECT * FROM lots WHERE id = ?").get(l));
  assert.equal(el.eligible, false, "the winner's order is still waiting for checkout");
  assert.equal(el.code, "not_eligible");
  await voidUnpaidOrder(env, NOW, { ...raw.prepare("SELECT * FROM orders WHERE id = ?").get(o), title: "Vase" }, { reason: "expired" }, deps);
  el = await eligibility(env, NOW, raw.prepare("SELECT * FROM lots WHERE id = ?").get(l));
  assert.equal(el.eligible, true);
  assert.equal(el.kind, "nonpayment");
  assert.deepEqual(el.candidates.map((c) => [c.buyer_id, c.amount]), [["b", 7000], ["d", 5000]]);
});

test("reserve not met: bidders below the reserve can be offered the item; fixed price and relisted listings can't", async () => {
  const { raw, env, lot, maxes } = setup();
  const l = lot({ status: "ended", reserve: 20000, closed: "reserve_not_met", price: 9000 });
  maxes(l, [["a", 9000], ["b", 7000]]);
  const el = await eligibility(env, NOW, raw.prepare("SELECT * FROM lots WHERE id = ?").get(l));
  assert.equal(el.eligible, true);
  assert.equal(el.kind, "reserve_not_met");
  assert.equal(el.candidates[0].buyer_id, "a");
  const fixed = lot({ type: "fixed", status: "sold" });
  assert.equal((await eligibility(env, NOW, raw.prepare("SELECT * FROM lots WHERE id = ?").get(fixed))).code, "not_auction");
  raw.prepare("UPDATE lots SET relisted_to = 'X' WHERE id = ?").run(l);
  assert.equal((await eligibility(env, NOW, raw.prepare("SELECT * FROM lots WHERE id = ?").get(l))).code, "relisted");
  const noBids = lot({ status: "ended", closed: "no_bids" });
  assert.equal((await eligibility(env, NOW, raw.prepare("SELECT * FROM lots WHERE id = ?").get(noBids))).eligible, false);
  const stocked = lot({ status: "ended", closed: "reserve_not_met" });
  raw.prepare("UPDATE lots SET quantity = 3 WHERE id = ?").run(stocked);
  assert.equal((await eligibility(env, NOW, raw.prepare("SELECT * FROM lots WHERE id = ?").get(stocked))).code, "not_auction");
});

test("only one second-chance offer can be open on a listing, and a bidder is only offered once", async () => {
  const { raw, env, deps, sent, lot, maxes } = setup();
  const l = lot({ status: "ended", reserve: 20000, closed: "reserve_not_met" });
  maxes(l, [["a", 9000], ["b", 7000]]);
  const L = () => raw.prepare("SELECT * FROM lots WHERE id = ?").get(l);
  assert.equal((await createSecondChance(env, NOW, { lot: L(), sellerId: "s1", buyerId: "zz" }, deps)).code, "not_candidate");
  const r = await createSecondChance(env, NOW, { lot: L(), sellerId: "s1", buyerId: "a" }, deps);
  assert.ok(r.ok);
  assert.equal(r.offer.amount, 9000, "the offer is the bidder's highest bid");
  assert.equal(r.offer.expires_at, NOW + SECOND_CHANCE_HOURS * 3600);
  assert.equal(SECOND_CHANCE_HOURS, 48);
  assert.equal(sent.at(-1).userId, "a");
  assert.equal(sent.at(-1).type, "second_chance_offer");
  const again = await createSecondChance(env, NOW + 10, { lot: L(), sellerId: "s1", buyerId: "b" }, deps);
  assert.equal(again.code, "active_offer");
  assert.equal(again.status, 409);
  // A direct insert can't sneak a second pending offer past the unique index either.
  assert.throws(() => raw.prepare("INSERT INTO second_chance_offers (id, lot_id, seller_id, buyer_id, amount, kind, status, created_at, expires_at) VALUES ('x', ?, 's1','b',1,'nonpayment','pending',?,?)").run(l, NOW, NOW + 100), /UNIQUE/);
  // Withdraw, then offer the next bidder, but never the same bidder twice.
  assert.ok((await closeSecondChance(env, NOW + 20, raw.prepare("SELECT * FROM second_chance_offers WHERE lot_id = ?").get(l), "s1", deps)).ok);
  const el = await eligibility(env, NOW + 30, L());
  assert.deepEqual(el.candidates.map((c) => c.buyer_id), ["b"]);
  assert.ok((await createSecondChance(env, NOW + 30, { lot: L(), sellerId: "s1", buyerId: "b" }, deps)).ok);
});

test("accepting a second-chance offer makes an awaiting-checkout order for the item even though a voided order exists", async () => {
  const { raw, env, deps, sent, lot, maxes, insertOrder } = setup();
  const l = lot({ status: "sold", price: 9000 });
  maxes(l, [["a", 9000], ["b", 7000]]);
  const o = insertOrder({ lot: l, buyer: "a", amount: 9000 });
  await voidUnpaidOrder(env, NOW, { ...raw.prepare("SELECT * FROM orders WHERE id = ?").get(o), title: "Vase" }, { reason: "expired" }, deps);
  const made = await createSecondChance(env, NOW + 60, { lot: raw.prepare("SELECT * FROM lots WHERE id = ?").get(l), sellerId: "s1", buyerId: "b" }, deps);
  assert.ok(made.ok);
  const offer = () => raw.prepare("SELECT * FROM second_chance_offers WHERE id = ?").get(made.offer.id);
  // Only the offered buyer can accept, and not after it lapses.
  assert.equal((await acceptSecondChance(env, NOW + 100, offer(), "c", deps)).status, 404);
  assert.equal((await acceptSecondChance(env, NOW + 49 * 3600, offer(), "b", deps)).code, "expired");
  const r = await acceptSecondChance(env, NOW + 3600, offer(), "b", deps);
  assert.ok(r.ok, JSON.stringify(r));
  const order = raw.prepare("SELECT * FROM orders WHERE id = ?").get(r.order_id);
  assert.equal(order.buyer_id, "b");
  assert.equal(order.amount, 7000);
  assert.equal(order.status, "awaiting_checkout");
  assert.equal(order.source, "second_chance");
  assert.equal(offer().status, "accepted");
  assert.equal(offer().order_id, r.order_id);
  assert.equal(raw.prepare("SELECT status FROM lots WHERE id = ?").get(l).status, "sold");
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM orders WHERE lot_id = ? AND status != 'refunded'").get(l).n, 1);
  assert.ok(sent.some((s) => s.userId === "s1" && s.type === "item_sold"));
  // Accepting twice is refused, and the item can't be sold a third time.
  assert.equal((await acceptSecondChance(env, NOW + 3700, offer(), "b", deps)).code, "accepted");
  // And if that buyer doesn't pay either, it voids cleanly again (a second strike for them, not for the first winner).
  const row = { ...raw.prepare("SELECT * FROM orders WHERE id = ?").get(r.order_id), title: "Vase" };
  assert.ok(await voidUnpaidOrder(env, NOW + 5 * DAY, row, { reason: "expired" }, deps));
  assert.equal(await strikeCount(env, "b", NOW + 5 * DAY), 1);
  assert.equal(await strikeCount(env, "a", NOW + 5 * DAY), 1);
});

test("a buyer who later becomes blocked or strike-gated cannot accept; declining frees the slot", async () => {
  const { raw, env, deps, sent, lot, maxes } = setup();
  const l = lot({ status: "ended", reserve: 20000, closed: "reserve_not_met" });
  maxes(l, [["a", 9000], ["b", 7000]]);
  const L = () => raw.prepare("SELECT * FROM lots WHERE id = ?").get(l);
  const m = await createSecondChance(env, NOW, { lot: L(), sellerId: "s1", buyerId: "a" }, deps);
  const offer = () => raw.prepare("SELECT * FROM second_chance_offers WHERE id = ?").get(m.offer.id);
  raw.prepare("INSERT INTO blocks VALUES ('s1','a',?)").run(NOW + 5);
  const refused = await acceptSecondChance(env, NOW + 10, offer(), "a", deps);
  assert.equal(refused.status, 403);
  assert.doesNotMatch(refused.error, /block/i);
  assert.equal(offer().status, "pending", "a refused accept leaves the offer as it was");
  raw.prepare("DELETE FROM blocks").run();
  // Buyer declines: the seller is told and can offer the next bidder.
  assert.equal((await closeSecondChance(env, NOW + 20, offer(), "a", deps)).status, "declined");
  assert.equal(sent.at(-1).type, "second_chance_response");
  assert.equal(sent.at(-1).userId, "s1");
  assert.equal((await closeSecondChance(env, NOW + 21, offer(), "a", deps)).status, 409, "already closed");
  assert.equal((await eligibility(env, NOW + 30, L())).candidates[0].buyer_id, "b");
});

test("lapsed offers are expired by the sweep and by a read, and both people are told once", async () => {
  const { raw, env, deps, sent, lot, maxes } = setup();
  const l = lot({ status: "ended", reserve: 20000, closed: "reserve_not_met" });
  maxes(l, [["a", 9000]]);
  const m = await createSecondChance(env, NOW, { lot: raw.prepare("SELECT * FROM lots WHERE id = ?").get(l), sellerId: "s1", buyerId: "a" }, deps);
  assert.equal(await sweepSecondChances(env, NOW + 47 * 3600, deps), 0);
  assert.ok(await activeOffer(env, NOW + 47 * 3600, l));
  const before = sent.length;
  assert.equal(await sweepSecondChances(env, NOW + 49 * 3600, deps), 1);
  assert.equal(sent.length - before, 2);
  assert.equal(await sweepSecondChances(env, NOW + 50 * 3600, deps), 0);
  assert.equal(raw.prepare("SELECT status FROM second_chance_offers WHERE id = ?").get(m.offer.id).status, "expired");
  assert.equal(await activeOffer(env, NOW + 49 * 3600, l), null);
  // The listing is free for a new offer afterwards: no one is left, since "a" was already offered.
  assert.equal((await eligibility(env, NOW + 49 * 3600, raw.prepare("SELECT * FROM lots WHERE id = ?").get(l))).code, "no_candidates");
  // a read also expires lapsed offers on its own
  const l2 = lot({ status: "ended", reserve: 20000, closed: "reserve_not_met" });
  maxes(l2, [["a", 9000]]);
  await createSecondChance(env, NOW, { lot: raw.prepare("SELECT * FROM lots WHERE id = ?").get(l2), sellerId: "s1", buyerId: "a" }, deps);
  const views = await offersForViewer(env, NOW + 49 * 3600, l2, "a");
  assert.equal(views[0].status, "expired");
  assert.equal(views[0].can_accept, false);
});

test("offersForViewer: the seller sees all offers, a bidder only their own, strangers none", async () => {
  const { raw, env, deps, lot, maxes } = setup();
  const l = lot({ status: "ended", reserve: 20000, closed: "reserve_not_met" });
  maxes(l, [["a", 9000], ["b", 7000]]);
  const L = () => raw.prepare("SELECT * FROM lots WHERE id = ?").get(l);
  await createSecondChance(env, NOW, { lot: L(), sellerId: "s1", buyerId: "a" }, deps);
  assert.equal((await offersForViewer(env, NOW + 5, l, "s1")).length, 1);
  assert.equal((await offersForViewer(env, NOW + 5, l, "s1"))[0].can_withdraw, true);
  const mine = await offersForViewer(env, NOW + 5, l, "a");
  assert.equal(mine.length, 1);
  assert.equal(mine[0].can_accept, true);
  assert.equal((await offersForViewer(env, NOW + 5, l, "b")).length, 0);
});

// ---- (c) sales CSV

test("sales CSV range: inclusive local dates, a day cap, and a sane default", () => {
  const r = parseSalesRange({ from: "2026-12-01", to: "2026-12-05", tz: "360" }, NOW);
  assert.equal(r.from, Date.UTC(2026, 11, 1, 6) / 1000, "midnight Dec 1 in Chicago (UTC-6)");
  assert.equal(r.to, Date.UTC(2026, 11, 6, 6) / 1000, "up to the end of Dec 5");
  assert.equal(parseSalesRange({ from: "2026-12-01" }, NOW).to, NOW + 1, "no end date: up to now");
  assert.deepEqual(parseSalesRange({ days: "30" }, NOW), { from: NOW - 30 * DAY, to: NOW + 1, tz: 0, label: "last-30-days" });
  assert.match(parseSalesRange({}, NOW).error, /start date/);
  assert.match(parseSalesRange({ from: "2026-12-05", to: "2026-12-01" }, NOW).error, /before the start/);
  assert.match(parseSalesRange({ from: "2020-01-01", to: "2026-12-01" }, NOW).error, new RegExp(String(CSV_MAX_DAYS)));
  assert.match(parseSalesRange({ from: "12/01/2026" }, NOW).error, /start date/);
});

test("a CSV line: money in dollars, net = price - discount + shipping, no seller fees, formulas neutralised", () => {
  assert.deepEqual(CSV_HEADER, ["date", "order_id", "item", "variant", "quantity", "source", "price", "discount", "shipping", "fees", "net", "status", "buyer"]);
  const base = { created_at: Date.UTC(2026, 11, 5, 3) / 1000, order_id: "o1", status: "delivered", shipping: 599, discount: 0, position: 0, first_position: 0, line_price: 4200, quantity: 2, variant_label: "Size: M", item_title: 'Tee, "classic"', src: "buy_now", buyer_handle: "alice" };
  assert.equal(salesCsvLine(base, 0), '2026-12-05,o1,"Tee, ""classic""",Size: M,2,buy_now,42.00,0.00,5.99,0.00,47.99,delivered,@alice');
  assert.match(salesCsvLine(base, 360), /^2026-12-04,/, "dates follow the seller's time zone");
  // Bundle: shipping and discount ride on the first line only so the lines add up.
  const bundle = [{ ...base, position: 0, first_position: 0, line_price: 3000, discount: 500, quantity: 1, src: "bundle" }, { ...base, position: 1, first_position: 0, line_price: 2000, discount: 500, quantity: 1, src: "bundle" }];
  const nets = bundle.map((r) => Number(salesCsvLine({ ...r, item_title: "Plain", variant_label: "" }, 0).split(",")[10]));
  assert.deepEqual(nets, [30.99, 20], "$30 - $5 discount + $5.99 shipping on line one");
  assert.equal(Math.round((nets[0] + nets[1]) * 100), 5099, "the lines add up to what the seller is paid");
  assert.match(salesCsvLine({ ...base, status: "refunded", cancelled_at: 1, cancel_reason: "nonpayment" }, 0), /,0\.00,cancelled_unpaid,/);
  assert.match(salesCsvLine({ ...base, status: "refunded", cancelled_at: 1, cancel_reason: "out_of_stock" }, 0), /,0\.00,cancelled,/);
  assert.match(salesCsvLine({ ...base, status: "refunded", cancelled_at: null }, 0), /,0\.00,refunded,/);
  assert.match(salesCsvLine({ ...base, item_title: "=HYPERLINK(\"x\")" }, 0), /,"'=HYPERLINK/);
  assert.equal(csvCell("@bob"), "@bob", "a buyer handle is not mangled");
  assert.equal(csvCell("-5", true), "'-5");
});

test("the CSV stream pages through D1, covers every order line in range, and honours the row cap", async () => {
  const { raw, env, lot } = setup();
  const ids = [];
  for (let i = 0; i < 7; i += 1) {
    const l = lot({ status: "sold", title: `Item ${i}` });
    raw.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, fee, total, source, status, created_at, shipping, item_count, discount) VALUES (?,?,?,?,?,?,?,?,?,?,?,1,0)")
      .run("o" + i, l, i % 2 ? "a" : "b", "s1", 1000 + i, 0, 1000 + i, i === 3 ? "auction_bin" : (i === 4 ? "second_chance" : "purchase"), i === 5 ? "pending" : "delivered", NOW - i * 3600, 100);
    raw.prepare("INSERT INTO order_items (id, order_id, lot_id, price, position, title, created_at) VALUES (?,?,?,?,0,?,?)").run("oi" + i, "o" + i, l, 1000 + i, `Item ${i}`, NOW);
    ids.push("o" + i);
  }
  // another seller's order and one out of range must not leak in
  const lx = lot({ status: "sold" });
  raw.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, fee, total, source, status, created_at, shipping, item_count) VALUES ('ox',?,'a','c',1,0,1,'purchase','delivered',?,0,1)").run(lx, NOW);
  raw.prepare("INSERT INTO order_items (id, order_id, lot_id, price, position) VALUES ('oix','ox',?,1,0)").run(lx);
  const old = lot({ status: "sold" });
  raw.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, fee, total, source, status, created_at, shipping, item_count) VALUES ('oold',?,'a','s1',1,0,1,'purchase','delivered',?,0,1)").run(old, NOW - 400 * DAY);
  raw.prepare("INSERT INTO order_items (id, order_id, lot_id, price, position) VALUES ('oiold','oold',?,1,0)").run(old);
  const read = async (stream) => { const r = new Response(stream); return (await r.text()).trim().split("\n"); };
  const lines = await read(salesCsvStream(env, "s1", { from: NOW - 30 * DAY, to: NOW + 1 }));
  assert.equal(lines[0], CSV_HEADER.join(","));
  assert.equal(lines.length, 8, "header plus the seven orders of this seller in range");
  assert.ok(lines.some((l) => l.includes(",buy_it_now,")));
  assert.ok(lines.some((l) => l.includes(",auction,")), "a second-chance sale reads as an auction sale");
  assert.ok(lines.every((l) => !l.includes("oold") && !l.includes("ox,")));
  assert.match(lines[1], /@(bob|alice)$/);
  const none = await read(salesCsvStream(env, "c", { from: NOW - 1000 * DAY, to: NOW - 900 * DAY }));
  assert.deepEqual(none, [CSV_HEADER.join(",")]);
});

// ---- copy and wiring

test("nonpayment reads kindly on both sides and is not seller-fault", () => {
  assert.equal(cancelReasonLabel("nonpayment"), "Not paid");
  const order = { cancelled_at: 1, cancel_by: "buyer", cancel_reason: "nonpayment" };
  assert.match(cancelledSummary(order, "seller"), /didn't pay/);
  assert.match(cancelledSummary(order, "seller"), /another bidder/);
  assert.match(cancelledSummary(order, "buyer"), /No payment was taken/);
  assert.match(orderThreadBody("cancelled", order), /wasn't paid for/);
  assert.equal(saleSourceOf({ source: "second_chance" }), "auction");
  const orders = NOTIFY_CATEGORIES.find((c) => c.id === "orders").types;
  const auctions = NOTIFY_CATEGORIES.find((c) => c.id === "auctions").types;
  for (const t of ["unpaid_order_cancelled", "unpaid_order_seller"]) assert.ok(orders.includes(t), t);
  for (const t of ["second_chance_offer", "second_chance_response"]) assert.ok(auctions.includes(t), t);
});
