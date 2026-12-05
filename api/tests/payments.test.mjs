import test from "node:test";
import assert from "node:assert/strict";
import { freshPaymentsDb } from "./helpers/d1-shim.mjs";
import { signStripePayload } from "../src/stripe.js";
import { handleStripeWebhook, releaseStripeOrder, refundStripeOrder, settleTransfer, expireUnpaidOrders, startOrderPayment, connectOnboard, connectStatus } from "../src/payments.js";

// Fake test values only. The mocked Stripe never leaves the process.
const WHSEC = "whsec_unit_test_secret";
const BASE_ENV = { STRIPE_ENABLED: "true", STRIPE_SECRET_KEY: "sk_test_unit", STRIPE_WEBHOOK_SECRET: WHSEC, STRIPE_PUBLISHABLE_KEY: "pk_test_unit", SITE_URL: "https://lot-ly.com" };
const NOW = 1_800_000_000;

/** Mock Stripe: records calls and answers by path. Override with `script[path] = (form, init) => ({status, body})`. */
const installStripe = (script = {}) => {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname;
    const form = Object.fromEntries(new URLSearchParams(init.body || ""));
    calls.push({ method: init.method, path, form, headers: init.headers });
    const custom = Object.keys(script).find((k) => path === k || (k.endsWith("*") && path.startsWith(k.slice(0, -1))));
    const out = custom ? script[custom](form, init) : { status: 200, body: { id: `mock_${calls.length}` } };
    return new Response(JSON.stringify(out.body), { status: out.status || 200 });
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
};

const makeDeps = () => {
  const notes = [];
  const threads = [];
  return {
    notes, threads,
    notify: async (_env, _now, rec) => { notes.push(rec); return true; },
    postOrderThreadEvent: async (_env, _now, order, event) => { threads.push({ id: order.id, event }); return true; },
    declineOtherPendingOffers: async () => {},
  };
};

const seed = (raw, o = {}) => {
  raw.prepare("INSERT OR IGNORE INTO users (id, email, name) VALUES ('buyer1','b@x.test','Buyer'), ('seller1','s@x.test','Seller')").run();
  const id = o.id || "ord1";
  const lot = o.lot_id || `lot_${id}`;
  raw.prepare("INSERT INTO lots (id, seller_id, title, status) VALUES (?, 'seller1', 'Wool coat', ?)").run(lot, o.lotStatus || "sold");
  raw.prepare(
    `INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, fee, shipping, total, source, status, created_at, item_count)
     VALUES (?, ?, 'buyer1', 'seller1', ?, ?, ?, ?, ?, ?, ?, 1)`
  ).run(id, lot, o.amount ?? 10000, o.fee ?? 570, o.shipping ?? 600, o.total ?? 11170, o.source || "purchase", o.status || "awaiting_payment", NOW - 100);
  raw.prepare("INSERT INTO order_items (id, order_id, lot_id, price) VALUES (?, ?, ?, ?)").run(`oi_${id}`, id, lot, o.amount ?? 10000);
  if (o.card !== false) raw.prepare("UPDATE orders SET payment_method = 'stripe', payment_status = ?, payment_expires_at = ?, stripe_session_id = ? WHERE id = ?").run(o.payment_status || "unpaid", o.expires ?? NOW + 2100, o.session ?? null, id);
  return id;
};
const order = (raw, id = "ord1") => raw.prepare("SELECT * FROM orders WHERE id = ?").get(id);
const setReady = (raw, ready = true) => raw.prepare("UPDATE users SET stripe_account_id = 'acct_seller1', stripe_details_submitted = ?, stripe_payouts_enabled = ?, stripe_transfers_active = ? WHERE id = 'seller1'").run(+ready, +ready, +ready);

const webhook = async (env, event, { secret = WHSEC, now = NOW, signedAt = now, header } = {}) => {
  const raw = JSON.stringify(event);
  const sig = header !== undefined ? header : await signStripePayload(raw, secret, signedAt);
  const headers = sig === null ? {} : { "Stripe-Signature": sig };
  return handleStripeWebhook(env, new Request("https://api.test/api/stripe/webhook", { method: "POST", headers, body: raw }), now, env.__deps);
};
const succeeded = (id = "evt_1", o = {}) => ({ id, type: "payment_intent.succeeded", data: { object: { id: o.pi || "pi_1", amount_received: o.amount ?? 11170, currency: o.currency || "usd", latest_charge: "ch_1", metadata: { order_id: o.order || "ord1" } } } });
const mkEnv = (raw, extra = {}) => { const deps = makeDeps(); return { env: { ...BASE_ENV, DB: raw.DB, __deps: deps, ...extra }, deps }; };

test("webhook: unset secrets 404, bad or missing signature 400, and nothing is written", async () => {
  const db = freshPaymentsDb(); seed(db.raw);
  const { env } = mkEnv(db, { STRIPE_SECRET_KEY: "", STRIPE_WEBHOOK_SECRET: "" });
  assert.equal((await webhook(env, succeeded())).status, 404);
  env.STRIPE_SECRET_KEY = "sk_test_unit"; env.STRIPE_WEBHOOK_SECRET = WHSEC;
  assert.equal((await webhook(env, succeeded(), { secret: "whsec_wrong" })).status, 400);
  assert.equal((await webhook(env, succeeded(), { header: null })).status, 400);
  assert.equal((await webhook(env, succeeded(), { signedAt: NOW - 1000 })).status, 400, "stale timestamp");
  assert.equal(order(db.raw).status, "awaiting_payment");
  assert.equal(db.raw.prepare("SELECT COUNT(*) AS n FROM stripe_events").get().n, 0);
});

test("webhook accepts either signing secret (Account endpoint and Connected-accounts endpoint have separate ones)", async () => {
  const db = freshPaymentsDb(); seed(db.raw);
  const { env } = mkEnv(db, { STRIPE_WEBHOOK_SECRET_CONNECT: "whsec_connect_test_secret" });
  assert.equal((await webhook(env, succeeded("evt_c1"), { secret: "whsec_connect_test_secret" })).status, 200);
  assert.equal((await webhook(env, succeeded("evt_c2"), { secret: "whsec_third" })).status, 400);
});

test("turning the flag off later keeps servicing card orders that already exist (kill switch for NEW checkouts only)", async () => {
  const db = freshPaymentsDb(); seed(db.raw);
  const { env } = mkEnv(db, { STRIPE_ENABLED: "false" });
  assert.equal((await webhook(env, succeeded("evt_k1"))).body.result, "paid");
  assert.equal(order(db.raw).status, "pending");
});

test("payment_intent.succeeded marks the card order paid exactly once (idempotent by event id)", async () => {
  const db = freshPaymentsDb(); seed(db.raw);
  const { env, deps } = mkEnv(db);
  const first = await webhook(env, succeeded("evt_a"));
  assert.equal(first.status, 200);
  const o = order(db.raw);
  assert.equal(o.status, "pending");
  assert.equal(o.payment_status, "paid");
  assert.equal(o.stripe_payment_intent, "pi_1");
  assert.equal(o.stripe_charge_id, "ch_1");
  assert.equal(o.checkout_completed_at, NOW);
  assert.equal(deps.notes.filter((n) => n.eventKey === "order_paid:ord1").length, 1);
  assert.deepEqual(deps.threads, [{ id: "ord1", event: "paid" }]);
  assert.ok(deps.notes.some((n) => n.eventKey === "payout_setup:seller1"), "seller without payouts is nudged");

  const dup = await webhook(env, succeeded("evt_a"));
  assert.equal(dup.status, 200);
  assert.equal(dup.body.duplicate, true);
  // a different event id for the same payment must also not double-process
  const again = await webhook(env, succeeded("evt_b"));
  assert.equal(again.body.result, "already_paid");
  assert.equal(deps.notes.filter((n) => n.eventKey === "order_paid:ord1").length, 1);
  assert.equal(db.raw.prepare("SELECT COUNT(*) AS n FROM stripe_events WHERE status = 'processed'").get().n, 2);
});

test("a payment with the wrong amount is flagged for admin, not marked paid", async () => {
  const db = freshPaymentsDb(); seed(db.raw);
  const { env } = mkEnv(db);
  const res = await webhook(env, succeeded("evt_m", { amount: 100 }));
  assert.equal(res.body.result, "amount_mismatch_flagged");
  const o = order(db.raw);
  assert.equal(o.status, "awaiting_payment");
  assert.equal(o.admin_flag, "amount_mismatch");
});

test("a late payment for an order that no longer exists is refunded automatically", async () => {
  const db = freshPaymentsDb();
  const stripe = installStripe();
  try {
    const { env } = mkEnv(db);
    const res = await webhook(env, succeeded("evt_o", { order: "gone", pi: "pi_orphan" }));
    assert.equal(res.body.result, "orphan_payment_refunded");
    const refund = stripe.calls.find((c) => c.path === "/v1/refunds");
    assert.equal(refund.form.payment_intent, "pi_orphan");
    assert.equal(refund.headers["Idempotency-Key"], "orphan_pi_orphan");
  } finally { stripe.restore(); }
});

test("a payment that is not ours (no order id in its metadata) is ignored, never refunded", async () => {
  const db = freshPaymentsDb();
  const stripe = installStripe();
  try {
    const { env } = mkEnv(db);
    const res = await webhook(env, { id: "evt_x", type: "payment_intent.succeeded", data: { object: { id: "pi_other", amount_received: 500, currency: "usd", metadata: {} } } });
    assert.equal(res.status, 200);
    assert.equal(stripe.calls.length, 0);
  } finally { stripe.restore(); }
});

test("payment_intent.payment_failed records the error, keeps the order awaiting payment and notifies the buyer", async () => {
  const db = freshPaymentsDb(); seed(db.raw);
  const { env, deps } = mkEnv(db);
  const res = await webhook(env, { id: "evt_f", type: "payment_intent.payment_failed", data: { object: { id: "pi_1", metadata: { order_id: "ord1" }, last_payment_error: { message: "Your card was declined." } } } });
  assert.equal(res.status, 200);
  const o = order(db.raw);
  assert.equal(o.status, "awaiting_payment");
  assert.equal(o.payment_status, "failed");
  assert.equal(o.payment_error, "Your card was declined.");
  assert.equal(deps.notes[0].userId, "buyer1");
  // retry succeeds afterwards
  await webhook(env, succeeded("evt_after"));
  assert.equal(order(db.raw).status, "pending");
});

test("confirm transfers item + shipping to the seller and the platform keeps the fee", async () => {
  const db = freshPaymentsDb(); seed(db.raw, { status: "delivered", payment_status: "paid" });
  db.raw.prepare("UPDATE orders SET payout_status = 'pending', stripe_payment_intent = 'pi_1', stripe_charge_id = 'ch_1' WHERE id = 'ord1'").run();
  setReady(db.raw);
  const stripe = installStripe({ "/v1/transfers": () => ({ body: { id: "tr_1" } }) });
  try {
    const { env, deps } = mkEnv(db);
    const ok = await releaseStripeOrder(env, NOW, { id: "ord1" }, "", [], "", deps);
    assert.equal(ok, true);
    const t = stripe.calls.find((c) => c.path === "/v1/transfers");
    assert.equal(t.form.amount, String(10000 + 600), "item + shipping, not the 5% + $0.70 fee");
    assert.equal(t.form.destination, "acct_seller1");
    assert.equal(t.form.source_transaction, "ch_1");
    assert.equal(t.form.transfer_group, "order_ord1");
    assert.equal(t.headers["Idempotency-Key"], "transfer_ord1");
    const o = order(db.raw);
    assert.equal(o.status, "confirmed");
    assert.equal(o.payout_status, "paid");
    assert.equal(o.stripe_transfer_id, "tr_1");
    assert.equal(db.raw.prepare("SELECT amount FROM wallet_transactions WHERE type = 'stripe_payout'").get().amount, 10600);
    assert.equal(db.raw.prepare("SELECT balance FROM users WHERE id = 'seller1'").get().balance, 0, "card sales never touch the ledger balance");
    // second confirm is a no-op
    assert.equal(await releaseStripeOrder(env, NOW, { id: "ord1" }, "", [], "", deps), false);
    assert.equal(stripe.calls.filter((c) => c.path === "/v1/transfers").length, 1);
  } finally { stripe.restore(); }
});

test("funds stay on the platform until the seller finishes payout setup, then account.updated releases them", async () => {
  const db = freshPaymentsDb(); seed(db.raw, { status: "delivered", payment_status: "paid" });
  db.raw.prepare("UPDATE orders SET stripe_payment_intent = 'pi_1', stripe_charge_id = 'ch_1' WHERE id = 'ord1'").run();
  db.raw.prepare("UPDATE users SET stripe_account_id = 'acct_seller1' WHERE id = 'seller1'").run();
  const stripe = installStripe({ "/v1/transfers": () => ({ body: { id: "tr_2" } }) });
  try {
    const { env, deps } = mkEnv(db);
    assert.equal(await releaseStripeOrder(env, NOW, { id: "ord1" }, "", [], "", deps), true);
    assert.equal(order(db.raw).payout_status, "transfer_due");
    assert.equal(stripe.calls.length, 0, "no transfer before payouts are ready");
    assert.ok(deps.notes.some((n) => n.eventKey === "payout_waiting:ord1"));

    const res = await webhook(env, { id: "evt_acct", type: "account.updated", data: { object: { id: "acct_seller1", details_submitted: true, payouts_enabled: true, capabilities: { transfers: "active" }, requirements: { currently_due: [] } } } });
    assert.equal(res.status, 200);
    assert.equal(order(db.raw).payout_status, "paid");
    assert.equal(stripe.calls.filter((c) => c.path === "/v1/transfers").length, 1);
    const u = db.raw.prepare("SELECT stripe_details_submitted, stripe_payouts_enabled, stripe_transfers_active FROM users WHERE id = 'seller1'").get();
    assert.deepEqual({ ...u }, { stripe_details_submitted: 1, stripe_payouts_enabled: 1, stripe_transfers_active: 1 });
  } finally { stripe.restore(); }
});

test("a failed transfer goes back to transfer_due so the retry job can finish it; disputes hold the payout", async () => {
  const db = freshPaymentsDb(); seed(db.raw, { status: "delivered", payment_status: "paid" });
  db.raw.prepare("UPDATE orders SET payout_status = 'transfer_due', stripe_payment_intent = 'pi_1' WHERE id = 'ord1'").run();
  setReady(db.raw);
  let fail = true;
  const stripe = installStripe({ "/v1/transfers": () => (fail ? { status: 500, body: { error: { message: "boom" } } } : { body: { id: "tr_3" } }) });
  try {
    const { env, deps } = mkEnv(db);
    assert.equal((await settleTransfer(env, NOW, "ord1", deps)).note, "transfer_failed");
    assert.equal(order(db.raw).payout_status, "transfer_due");
    db.raw.prepare("UPDATE orders SET admin_flag = 'dispute' WHERE id = 'ord1'").run();
    assert.equal((await settleTransfer(env, NOW, "ord1", deps)).note, "held_for_dispute");
    db.raw.prepare("UPDATE orders SET admin_flag = NULL WHERE id = 'ord1'").run();
    fail = false;
    assert.equal((await settleTransfer(env, NOW + 600, "ord1", deps)).note, "transferred");
    assert.equal(order(db.raw).payout_status, "paid");
  } finally { stripe.restore(); }
});

test("refund before the transfer refunds the full total and never reverses anything", async () => {
  const db = freshPaymentsDb(); seed(db.raw, { status: "delivered", payment_status: "paid" });
  db.raw.prepare("UPDATE orders SET stripe_payment_intent = 'pi_1' WHERE id = 'ord1'").run();
  const stripe = installStripe({ "/v1/refunds": () => ({ body: { id: "re_1" } }) });
  try {
    const { env } = mkEnv(db);
    const fresh = order(db.raw);
    assert.equal(await refundStripeOrder(env, NOW, fresh, 11170, 10600), true);
    const refund = stripe.calls.find((c) => c.path === "/v1/refunds");
    assert.equal(refund.form.amount, "11170", "item + fee + shipping");
    assert.equal(refund.form.payment_intent, "pi_1");
    assert.ok(!stripe.calls.some((c) => c.path.includes("/reversals")));
    const o = order(db.raw);
    assert.equal(o.status, "refunded");
    assert.equal(o.payout_status, "refunded");
    assert.equal(o.payment_status, "refunded");
    assert.equal(o.stripe_refund_id, "re_1");
    assert.equal(db.raw.prepare("SELECT amount FROM wallet_transactions WHERE type = 'card_refund' AND user_id = 'buyer1'").get().amount, 11170);
    assert.equal(await refundStripeOrder(env, NOW, order(db.raw), 11170, 10600), false, "already refunded");
  } finally { stripe.restore(); }
});

test("refund after the seller was paid reverses the transfer first, and a Stripe failure rolls back cleanly", async () => {
  const db = freshPaymentsDb(); seed(db.raw, { status: "confirmed", payment_status: "paid" });
  db.raw.prepare("UPDATE orders SET payout_status = 'paid', stripe_payment_intent = 'pi_1', stripe_transfer_id = 'tr_1' WHERE id = 'ord1'").run();
  let refundFails = true;
  const stripe = installStripe({
    "/v1/transfers/tr_1/reversals": () => ({ body: { id: "trr_1" } }),
    "/v1/refunds": () => (refundFails ? { status: 402, body: { error: { message: "insufficient platform balance" } } } : { body: { id: "re_2" } }),
  });
  try {
    const { env } = mkEnv(db);
    assert.equal(await refundStripeOrder(env, NOW, order(db.raw), 11170, 10600), false);
    let o = order(db.raw);
    assert.equal(o.payout_status, "paid", "rolled back");
    assert.equal(o.status, "confirmed");
    assert.match(o.payment_error, /insufficient/);
    refundFails = false;
    assert.equal(await refundStripeOrder(env, NOW + 5, order(db.raw), 11170, 10600), true);
    const order_ = stripe.calls.map((c) => c.path);
    assert.ok(order_.indexOf("/v1/transfers/tr_1/reversals") < order_.lastIndexOf("/v1/refunds"), "reverse, then refund");
    assert.equal(stripe.calls.find((c) => c.path.endsWith("/reversals")).form.amount, "10600");
    o = order(db.raw);
    assert.equal(o.status, "refunded");
    assert.equal(db.raw.prepare("SELECT amount FROM wallet_transactions WHERE type = 'stripe_reversal'").get().amount, -10600);
  } finally { stripe.restore(); }
});

test("charge.dispute.created flags the order for admin and holds the payout", async () => {
  const db = freshPaymentsDb(); seed(db.raw, { status: "delivered", payment_status: "paid" });
  db.raw.prepare("UPDATE orders SET stripe_payment_intent = 'pi_1', stripe_charge_id = 'ch_1' WHERE id = 'ord1'").run();
  const { env } = mkEnv(db);
  const res = await webhook(env, { id: "evt_d", type: "charge.dispute.created", data: { object: { id: "dp_1", charge: "ch_1", payment_intent: "pi_1", amount: 11170, reason: "fraudulent" } } });
  assert.equal(res.status, 200);
  const o = order(db.raw);
  assert.equal(o.admin_flag, "dispute");
  assert.equal(o.stripe_dispute_id, "dp_1");
  assert.match(o.admin_flag_note, /fraudulent/);
  assert.ok(o.admin_flagged_at);
});

test("charge.refunded: our own refund is ignored; a refund made in the Stripe dashboard is flagged", async () => {
  const db = freshPaymentsDb(); seed(db.raw, { status: "delivered", payment_status: "paid" });
  db.raw.prepare("UPDATE orders SET stripe_payment_intent = 'pi_1' WHERE id = 'ord1'").run();
  const { env } = mkEnv(db);
  const ev = (id, refunded, amt) => ({ id, type: "charge.refunded", data: { object: { id: "ch_1", payment_intent: "pi_1", amount: 11170, amount_refunded: amt, refunded } } });
  await webhook(env, ev("evt_r1", false, 500));
  assert.equal(order(db.raw).admin_flag, "partial_refund_in_stripe");
  db.raw.prepare("UPDATE orders SET admin_flag = NULL WHERE id = 'ord1'").run();
  db.raw.prepare("UPDATE orders SET status = 'refunded', stripe_refund_id = 're_1' WHERE id = 'ord1'").run();
  await webhook(env, ev("evt_r2", true, 11170));
  assert.equal(order(db.raw).admin_flag, null);
});

test("unpaid card orders release the item after the hold: purchases are removed, offer orders go back to checkout", async () => {
  const db = freshPaymentsDb();
  seed(db.raw, { id: "p1", source: "purchase", session: "cs_1", expires: NOW - 1 });
  seed(db.raw, { id: "o1", source: "offer", session: "cs_2", expires: NOW - 1 });
  seed(db.raw, { id: "paid1", source: "purchase", session: "cs_3", expires: NOW - 1 });
  seed(db.raw, { id: "fresh1", source: "purchase", session: "cs_4", expires: NOW + 600 });
  const stripe = installStripe({
    "/v1/checkout/sessions/cs_3": () => ({ body: { id: "cs_3", status: "complete", payment_status: "paid" } }),
    "/v1/checkout/sessions/*": () => ({ body: { id: "cs", status: "open", payment_status: "unpaid" } }),
  });
  try {
    const { env } = mkEnv(db);
    assert.equal(await expireUnpaidOrders(env, NOW), 2);
    assert.equal(db.raw.prepare("SELECT COUNT(*) AS n FROM orders WHERE id = 'p1'").get().n, 0);
    assert.equal(db.raw.prepare("SELECT COUNT(*) AS n FROM order_items WHERE order_id = 'p1'").get().n, 0);
    assert.equal(db.raw.prepare("SELECT status FROM lots WHERE id = 'lot_p1'").get().status, "active");
    const offer = order(db.raw, "o1");
    assert.equal(offer.status, "awaiting_checkout");
    assert.equal(offer.payment_method, "ledger");
    assert.equal(offer.stripe_session_id, null);
    assert.equal(order(db.raw, "paid1").status, "awaiting_payment", "a paid session waits for its webhook");
    assert.equal(order(db.raw, "fresh1").status, "awaiting_payment");
    assert.ok(stripe.calls.some((c) => c.path === "/v1/checkout/sessions/cs_1/expire" && c.method === "POST"), "the open session is expired before the item is released");
  } finally { stripe.restore(); }
});

test("startOrderPayment creates a hosted Checkout Session for the buyer only, and reuses an open one", async () => {
  const db = freshPaymentsDb(); seed(db.raw);
  const stripe = installStripe({
    "/v1/checkout/sessions": (form) => ({ body: { id: "cs_new", url: "https://checkout.stripe.test/c/cs_new", _seen: form.mode } }),
    "/v1/checkout/sessions/cs_new": () => ({ body: { id: "cs_new", status: "open", payment_status: "unpaid", url: "https://checkout.stripe.test/c/cs_new" } }),
  });
  try {
    const { env } = mkEnv(db);
    assert.equal((await startOrderPayment(env, NOW, "ord1", "seller1")).status, 403);
    assert.equal((await startOrderPayment(env, NOW, "missing", "buyer1")).status, 404);
    const a = await startOrderPayment(env, NOW, "ord1", "buyer1");
    assert.equal(a.status, 200);
    assert.equal(a.url, "https://checkout.stripe.test/c/cs_new");
    const create = stripe.calls.find((c) => c.method === "POST" && c.path === "/v1/checkout/sessions");
    assert.equal(create.form.mode, "payment");
    assert.equal(create.form["payment_intent_data[transfer_group]"], "order_ord1");
    assert.equal(create.form["metadata[order_id]"], "ord1");
    assert.equal(create.form.customer_email, "b@x.test");
    const total = [0, 1, 2].reduce((n, i) => n + (Number(create.form[`line_items[${i}][price_data][unit_amount]`]) || 0), 0);
    assert.equal(total, 11170);
    assert.equal(order(db.raw).stripe_session_id, "cs_new");
    const b = await startOrderPayment(env, NOW + 5, "ord1", "buyer1");
    assert.equal(b.url, a.url);
    assert.equal(stripe.calls.filter((c) => c.method === "POST" && c.path === "/v1/checkout/sessions").length, 1, "no second session while the first is open");
    db.raw.prepare("UPDATE orders SET status = 'pending', payment_status = 'paid' WHERE id = 'ord1'").run();
    assert.equal((await startOrderPayment(env, NOW, "ord1", "buyer1")).status, 409);
  } finally { stripe.restore(); }
});

test("seller onboarding creates one Express account, returns an account link, and syncs status", async () => {
  const db = freshPaymentsDb(); seed(db.raw);
  const stripe = installStripe({
    "/v1/accounts": () => ({ body: { id: "acct_new" } }),
    "/v1/account_links": (form) => ({ body: { url: `https://connect.stripe.test/setup?return=${encodeURIComponent(form.return_url)}` } }),
    "/v1/accounts/acct_new": () => ({ body: { id: "acct_new", details_submitted: true, payouts_enabled: true, capabilities: { transfers: "active" }, requirements: { currently_due: [] } } }),
  });
  try {
    const { env } = mkEnv(db);
    const first = await connectOnboard(env, NOW, "seller1");
    assert.equal(first.status, 200);
    assert.match(first.url, /connect\.stripe\.test/);
    const link = stripe.calls.find((c) => c.path === "/v1/account_links");
    assert.equal(link.form.refresh_url, "https://lot-ly.com/payouts/refresh");
    assert.equal(link.form.return_url, "https://lot-ly.com/payouts/return");
    assert.equal(db.raw.prepare("SELECT stripe_account_id FROM users WHERE id = 'seller1'").get().stripe_account_id, "acct_new");
    await connectOnboard(env, NOW + 1, "seller1");
    assert.equal(stripe.calls.filter((c) => c.method === "POST" && c.path === "/v1/accounts").length, 1, "account created once");
    assert.equal((await connectStatus(env, NOW, "seller1", false)).payouts.status, "incomplete");
    assert.equal((await connectStatus(env, NOW, "seller1", true)).payouts.status, "ready");
  } finally { stripe.restore(); }
});

test("migration 0029 is additive: existing orders default to the ledger payment method", () => {
  const db = freshPaymentsDb();
  db.raw.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, total, created_at) VALUES ('x','l','b','s',100,170,1)").run();
  const o = order(db.raw, "x");
  assert.equal(o.payment_method, "ledger");
  assert.equal(o.payment_status, null);
  assert.equal(o.payout_status, "pending");
  assert.equal(o.admin_flag, null);
});
