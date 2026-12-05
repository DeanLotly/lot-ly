import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { freshPaymentsDb } from "./helpers/d1-shim.mjs";
import { cancelAndRefund, announceCancellation, autoCancelStale } from "../src/cancel.js";
import {
  cancelState, CANCEL_GRACE_SEC, shipByOf, pausedSecondsOf, autoCancelAtOf, isValidCancelReason, cancelReasonLabel, cleanCancelNote, cancelledSummary,
  SELLER_CANCEL_REASONS, BUYER_CANCEL_REASONS,
} from "../../shared/cancel.js";
import { orderThreadBody } from "../src/thread.js";
import { NOTIFY_CATEGORIES } from "../../shared/notify-prefs.js";
import { EMAIL_TYPE_LABELS } from "../src/email.js";

const NOW = 1_800_000_000;
const DAY = 86400;
const ACTIVE = "('open','return_offered','return_accepted','disputed','escalated')";

// ---- pure rules

const order = (o = {}) => ({ status: "pending", checkout_completed_at: NOW - 60, handling_days: 3, shipping_type: "ship", ...o });

test("buyer: free cancel in the grace period, then a request, then free again once the seller is late", () => {
  const inGrace = cancelState(order(), "buyer", NOW);
  assert.equal(inGrace.can_cancel, true);
  assert.equal(inGrace.can_request, false);
  assert.equal(inGrace.grace_ends_at, NOW - 60 + CANCEL_GRACE_SEC);

  const mid = cancelState(order({ checkout_completed_at: NOW - 2 * 3600 }), "buyer", NOW);
  assert.equal(mid.can_cancel, false);
  assert.equal(mid.can_request, true);

  const late = cancelState(order({ checkout_completed_at: NOW - 3 * DAY - 5 }), "buyer", NOW);
  assert.equal(late.can_cancel, true);
  assert.equal(late.late, true);
});

test("buyer request states: pending and declined block a second request", () => {
  const base = order({ checkout_completed_at: NOW - 3600 });
  const req = cancelState({ ...base, cancel_requested_at: NOW - 10 }, "buyer", NOW);
  assert.equal(req.requested, true); assert.equal(req.can_request, false);
  const dec = cancelState({ ...base, cancel_requested_at: NOW - 100, cancel_request_declined_at: NOW - 10 }, "buyer", NOW);
  assert.equal(dec.declined, true); assert.equal(dec.can_request, false); assert.equal(dec.can_cancel, false);
});

test("seller may always cancel an open order; nothing is allowed once shipped, cancelled, or under a claim", () => {
  assert.equal(cancelState(order({ checkout_completed_at: NOW - 2 * DAY }), "seller", NOW).can_cancel, true);
  for (const bad of [{ status: "shipped" }, { status: "refunded" }, { status: "awaiting_payment" }, { cancelled_at: NOW }, { checkout_completed_at: null }]) {
    for (const role of ["buyer", "seller"]) {
      const s = cancelState(order(bad), role, NOW);
      assert.equal(s.can_cancel || s.can_request, false, JSON.stringify(bad));
    }
  }
  const claim = cancelState(order(), "seller", NOW, { claimActive: true });
  assert.equal(claim.can_cancel, false);
});

test("local pickup orders are never 'late' and use the default handling when unset", () => {
  const pick = cancelState(order({ shipping_type: "pickup", checkout_completed_at: NOW - 10 * DAY }), "buyer", NOW);
  assert.equal(pick.late, false);
  assert.equal(shipByOf({ checkout_completed_at: 1000 }), 1000 + 3 * DAY);
  assert.equal(autoCancelAtOf({ checkout_completed_at: 1000, handling_days: 2 }), 1000 + 6 * DAY);
  assert.equal(autoCancelAtOf({}), null);
});

test("reasons are validated per role and notes are tidied", () => {
  assert.ok(isValidCancelReason("seller", "out_of_stock"));
  assert.ok(!isValidCancelReason("buyer", "out_of_stock"));
  assert.ok(isValidCancelReason("buyer", "changed_mind"));
  assert.ok(!isValidCancelReason("buyer", ""));
  assert.equal(cancelReasonLabel("changed_mind"), "I changed my mind");
  assert.equal(cleanCancelNote("  a\n\n b  "), "a b");
  assert.equal(cleanCancelNote("x".repeat(400)).length, 300);
  assert.match(cancelledSummary({ cancelled_at: 1, cancel_by: "seller", cancel_reason: "out_of_stock" }, "buyer"), /The seller cancelled/);
  assert.match(cancelledSummary({ cancelled_at: 1, cancel_by: "buyer", cancel_reason: "changed_mind" }, "buyer"), /^You cancelled/);
  assert.equal(cancelledSummary({}, "buyer"), null);
  assert.ok(SELLER_CANCEL_REASONS.length >= 4 && BUYER_CANCEL_REASONS.length >= 4);
});

test("the new notification types are wired into preferences, email labels and thread copy", () => {
  const orders = NOTIFY_CATEGORIES.find((c) => c.id === "orders").types;
  for (const t of ["order_cancelled", "order_cancel_requested", "order_cancel_declined"]) {
    assert.ok(orders.includes(t), t);
    assert.ok(EMAIL_TYPE_LABELS[t], t);
  }
  assert.match(orderThreadBody("cancelled", { cancel_by: "seller" }), /seller cancelled/);
  assert.match(orderThreadBody("cancelled", { cancel_by: "buyer" }), /buyer cancelled/);
  assert.match(orderThreadBody("cancelled", { cancel_by: "system" }), /wasn't shipped in time/);
  assert.match(orderThreadBody("cancel_requested", {}), /asked to cancel/);
  assert.match(orderThreadBody("cancel_declined", {}), /declined/);
});

// ---- D1 behaviour

const setup = () => {
  const { raw, DB } = freshPaymentsDb();
  raw.exec(readFileSync(new URL("../migrations/0036_order_cancellation.sql", import.meta.url), "utf8"));
  raw.exec("ALTER TABLE lots ADD COLUMN handling_days INTEGER; ALTER TABLE orders ADD COLUMN usps_accepted_at INTEGER;");
  // Feature 46: the pause clock reads the seller's vacation columns; migration 0044 adds orders.handling_paused_seconds.
  raw.exec("ALTER TABLE users ADD COLUMN vacation_mode INTEGER NOT NULL DEFAULT 0; ALTER TABLE users ADD COLUMN vacation_until INTEGER; ALTER TABLE users ADD COLUMN vacation_started_at INTEGER;");
  raw.exec(readFileSync(new URL("../migrations/0044_autoreply_combined_shipping_cache_version.sql", import.meta.url), "utf8"));
  raw.exec("CREATE TABLE claims (id TEXT PRIMARY KEY, order_id TEXT NOT NULL, status TEXT NOT NULL)");
  raw.prepare("INSERT INTO users (id, email, name, balance) VALUES ('buyer1','b@x.test','Buyer', 500), ('seller1','s@x.test','Seller', 0)").run();
  const notes = [], threads = [];
  const deps = {
    activeClaimSql: ACTIVE,
    refundBuyer: async () => false,
    walletInsert: (env, { userId, type, amount, orderId, lotId, description, now, ifPayout }) =>
      env.DB.prepare(`INSERT INTO wallet_transactions (id, user_id, type, amount, order_id, lot_id, description, created_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT payout_status FROM orders WHERE id = ?) = ?`)
        .bind(crypto.randomUUID(), userId, type, amount, orderId, lotId, description, now, orderId, ifPayout),
    notify: async (_e, _n, rec) => { notes.push(rec); return true; },
    postOrderThreadEvent: async (_e, _n, o, event) => { threads.push({ id: o.id, event, by: o.cancel_by }); return true; },
  };
  const env = { DB };
  const add = (id, o = {}) => {
    raw.prepare("INSERT INTO lots (id, seller_id, title, status, handling_days) VALUES (?, 'seller1', 'Wool coat', 'sold', ?)").run(`lot_${id}`, o.handling ?? 3);
    raw.prepare(`INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, fee, shipping, total, status, created_at, checkout_completed_at, item_count, shipping_type)
      VALUES (?, ?, 'buyer1', 'seller1', 10000, 570, 600, 11170, ?, ?, ?, 1, ?)`)
      .run(id, `lot_${id}`, o.status || "pending", NOW - 100 * DAY, o.checkout ?? NOW - 60, o.shipping_type || "ship");
    raw.prepare("INSERT INTO order_items (id, order_id, lot_id, price) VALUES (?, ?, ?, 10000)").run(`oi_${id}`, id, `lot_${id}`);
  };
  return { raw, env, deps, notes, threads, add };
};

test("cancelAndRefund refunds the buyer's balance once, with a wallet row and cancel metadata", async () => {
  const { raw, env, deps, add } = setup();
  add("o1");
  assert.equal(await cancelAndRefund(env, NOW, "o1", { by: "buyer", reason: "changed_mind", note: " hi " }, deps), true);
  const o = raw.prepare("SELECT * FROM orders WHERE id = 'o1'").get();
  assert.equal(o.status, "refunded");
  assert.equal(o.payout_status, "refunded");
  assert.equal(o.cancel_by, "buyer");
  assert.equal(o.cancel_reason, "changed_mind");
  assert.equal(o.cancel_note, "hi");
  assert.equal(o.cancelled_at, NOW);
  assert.equal(raw.prepare("SELECT balance FROM users WHERE id = 'buyer1'").get().balance, 500 + 11170);
  const w = raw.prepare("SELECT * FROM wallet_transactions WHERE order_id = 'o1'").all();
  assert.equal(w.length, 1);
  assert.equal(w[0].type, "refund");
  assert.equal(w[0].amount, 11170);
  // second attempt (double click / retry) does nothing
  assert.equal(await cancelAndRefund(env, NOW + 5, "o1", { by: "seller", reason: "other" }, deps), false);
  assert.equal(raw.prepare("SELECT balance FROM users WHERE id = 'buyer1'").get().balance, 500 + 11170);
});

test("cancelAndRefund refuses shipped orders and orders with an active claim", async () => {
  const { raw, env, deps, add } = setup();
  add("shipped", { status: "shipped" });
  assert.equal(await cancelAndRefund(env, NOW, "shipped", { by: "seller", reason: "other" }, deps), false);
  add("claimed");
  raw.prepare("INSERT INTO claims (id, order_id, status) VALUES ('c1', 'claimed', 'open')").run();
  assert.equal(await cancelAndRefund(env, NOW, "claimed", { by: "seller", reason: "other" }, deps), false);
  assert.equal(raw.prepare("SELECT status FROM orders WHERE id = 'claimed'").get().status, "pending");
  assert.equal(raw.prepare("SELECT balance FROM users WHERE id = 'buyer1'").get().balance, 500);
  assert.equal(await cancelAndRefund(env, NOW, "nope", { by: "seller", reason: "other" }, deps), false);
});

test("card-paid orders refund through the injected Stripe refund and still record who cancelled", async () => {
  const { raw, env, deps, add } = setup();
  add("card");
  raw.prepare("UPDATE orders SET payment_method = 'stripe' WHERE id = 'card'").run();
  let called = 0;
  deps.refundBuyer = async () => { called += 1; return true; };
  assert.equal(await cancelAndRefund(env, NOW, "card", { by: "seller", reason: "out_of_stock" }, deps), true);
  assert.equal(called, 1);
  const o = raw.prepare("SELECT cancel_by, cancel_reason, cancelled_at FROM orders WHERE id = 'card'").get();
  assert.deepEqual({ ...o }, { cancel_by: "seller", cancel_reason: "out_of_stock", cancelled_at: NOW });
  assert.equal(raw.prepare("SELECT balance FROM users WHERE id = 'buyer1'").get().balance, 500);
});

test("announceCancellation tells the other side and posts one thread event", async () => {
  const { env, deps, notes, threads } = setup();
  const o = { id: "o9", title: "Wool coat", buyer_id: "buyer1", seller_id: "seller1", total: 11170, lot_id: "l" };
  await announceCancellation(env, NOW, o, { by: "seller", reason: "out_of_stock", note: "sorry", actorId: "seller1" }, deps);
  assert.equal(notes.length, 1);
  assert.equal(notes[0].userId, "buyer1");
  assert.match(notes[0].body, /\$111\.70 was refunded to your balance/);
  assert.match(notes[0].body, /sorry/);
  await announceCancellation(env, NOW, o, { by: "buyer", reason: "changed_mind", actorId: "buyer1" }, deps);
  assert.equal(notes[1].userId, "seller1");
  assert.match(notes[1].body, /relist/);
  await announceCancellation(env, NOW, o, { by: "system", reason: "seller_no_ship", actorId: null }, deps);
  assert.deepEqual(notes.slice(2).map((n) => n.userId).sort(), ["buyer1", "seller1"]);
  assert.deepEqual(threads.map((t) => t.by), ["seller", "buyer", "system"]);
});

test("autoCancelStale only cancels unshipped, non-pickup orders well past handling time", async () => {
  const { raw, env, deps, notes, add } = setup();
  add("fresh", { checkout: NOW - 2 * DAY });                              // within handling
  add("late", { checkout: NOW - 5 * DAY });                               // late, but inside the extra grace
  add("stale", { checkout: NOW - 8 * DAY });                              // 3 + 4 days passed
  add("quick", { checkout: NOW - 6 * DAY, handling: 1 });                 // 1-day handling + 4 = 5 days
  add("pick", { checkout: NOW - 30 * DAY, shipping_type: "pickup" });     // pickup orders never auto-cancel
  add("sent", { checkout: NOW - 30 * DAY, status: "shipped" });
  add("carrier", { checkout: NOW - 30 * DAY });
  raw.prepare("UPDATE orders SET usps_accepted_at = ? WHERE id = 'carrier'").run(NOW - 20 * DAY);
  const n = await autoCancelStale(env, NOW, deps);
  assert.equal(n, 2);
  const st = Object.fromEntries(raw.prepare("SELECT id, status FROM orders").all().map((r) => [r.id, r.status]));
  assert.deepEqual(st, { fresh: "pending", late: "pending", stale: "refunded", quick: "refunded", pick: "pending", sent: "shipped", carrier: "pending" });
  assert.equal(raw.prepare("SELECT cancel_by FROM orders WHERE id = 'stale'").get().cancel_by, "system");
  assert.equal(notes.length, 4); // buyer + seller for each
  assert.equal(await autoCancelStale(env, NOW + 60, deps), 0);
});

// ---- Feature 46: the handling clock stops while the seller is away

test("autoCancelStale leaves an away seller's orders alone, and the pause shifts ship-by once they are back", async () => {
  const { raw, env, deps, add } = setup();
  add("stale", { checkout: NOW - 20 * DAY });
  raw.prepare("UPDATE users SET vacation_mode = 1, vacation_until = ?, vacation_started_at = ? WHERE id = 'seller1'").run(NOW + 5 * DAY, NOW - 10 * DAY);
  assert.equal(await autoCancelStale(env, NOW, deps), 0, "away: nothing cancels itself");
  raw.prepare("UPDATE users SET vacation_mode = 0, vacation_until = NULL WHERE id = 'seller1'").run();
  raw.prepare("UPDATE orders SET handling_paused_seconds = ? WHERE id = 'stale'").run(15 * DAY);
  assert.equal(await autoCancelStale(env, NOW, deps), 0, "15 banked days push the cut-off to checkout + 7d + 15d, two days from now");
  assert.equal(await autoCancelStale(env, NOW + 3 * DAY, deps), 1, "and it still cancels once the extended time has passed");
});

test("pausedSecondsOf / shipByOf / cancelState: banked time plus the time so far while away; buyers can't cancel for lateness mid-trip", () => {
  const o = { status: "pending", shipping_type: "ship", checkout_completed_at: NOW - 6 * DAY, handling_days: 3 };
  assert.equal(shipByOf(o, NOW), NOW - 6 * DAY + 3 * DAY);
  assert.equal(cancelState(o, "buyer", NOW).late, true, "plain late order");
  const banked = { ...o, handling_paused_seconds: 5 * DAY };
  assert.equal(shipByOf(banked, NOW), NOW - 6 * DAY + 3 * DAY + 5 * DAY);
  assert.equal(cancelState(banked, "buyer", NOW).late, false, "banked away time means it is not late yet");
  const away = { ...o, seller_away: true, seller_away_since: NOW - 4 * DAY };
  assert.equal(pausedSecondsOf(away, NOW), 4 * DAY);
  assert.equal(shipByOf(away, NOW), NOW - 6 * DAY + 3 * DAY + 4 * DAY);
  const early = { ...o, checkout_completed_at: NOW - 2 * DAY, seller_away: true, seller_away_since: NOW - 5 * DAY };
  assert.equal(pausedSecondsOf(early, NOW), 2 * DAY, "the clock only stops from checkout when the order was placed mid-trip");
  assert.equal(cancelState(early, "buyer", NOW).late, false);
});
