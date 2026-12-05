import test from "node:test";
import assert from "node:assert/strict";
import {
  stripeEnabled, stripeConfigured, webhookSecrets, stripePublicConfig, encodeForm, stripeRequest, signStripePayload, verifyStripeSignature, accountState, payoutStatusOf,
  checkoutSessionParams, createTransfer, createRefund, createExpressAccount, createAccountLink, stripeApiBase,
} from "../src/stripe.js";

// All secrets below are fake test values. No real Stripe key is used anywhere.
const SECRETS = { STRIPE_SECRET_KEY: "sk_test_unit", STRIPE_WEBHOOK_SECRET: "whsec_unit_test_secret", STRIPE_PUBLISHABLE_KEY: "pk_test_unit" };

test("stripeEnabled needs the flag AND all three secrets (default is off)", () => {
  assert.equal(stripeEnabled(undefined), false);
  assert.equal(stripeEnabled({}), false);
  assert.equal(stripeEnabled({ ...SECRETS }), false, "secrets without the flag stay off");
  assert.equal(stripeEnabled({ STRIPE_ENABLED: "false", ...SECRETS }), false);
  assert.equal(stripeEnabled({ STRIPE_ENABLED: "true" }), false, "flag without secrets stays off");
  for (const k of Object.keys(SECRETS)) {
    const partial = { STRIPE_ENABLED: "true", ...SECRETS, [k]: "" };
    assert.equal(stripeEnabled(partial), false, `missing ${k}`);
  }
  assert.equal(stripeEnabled({ STRIPE_ENABLED: "true", ...SECRETS }), true);
  assert.equal(stripeEnabled({ STRIPE_ENABLED: "1", ...SECRETS }), true);
});

test("stripeConfigured only needs the API secret and a webhook secret (ignores the flag)", () => {
  assert.equal(stripeConfigured({}), false);
  assert.equal(stripeConfigured({ STRIPE_ENABLED: "true" }), false);
  assert.equal(stripeConfigured({ STRIPE_SECRET_KEY: "sk_test_unit" }), false);
  assert.equal(stripeConfigured({ STRIPE_SECRET_KEY: "sk_test_unit", STRIPE_WEBHOOK_SECRET: "whsec_x" }), true);
  assert.deepEqual(webhookSecrets({ STRIPE_WEBHOOK_SECRET: "a, b", STRIPE_WEBHOOK_SECRET_CONNECT: "c" }), ["a", "b", "c"]);
  assert.deepEqual(webhookSecrets({}), []);
});

test("public config only exposes the publishable key while enabled", () => {
  assert.deepEqual(stripePublicConfig({ STRIPE_ENABLED: "false", ...SECRETS }), { stripe_enabled: false });
  const on = stripePublicConfig({ STRIPE_ENABLED: "true", ...SECRETS });
  assert.equal(on.stripe_enabled, true);
  assert.equal(on.stripe_publishable_key, "pk_test_unit");
  assert.ok(!JSON.stringify(on).includes("sk_test"));
  assert.ok(!JSON.stringify(on).includes("whsec"));
});

test("api base defaults to Stripe and can be overridden for a mock server", () => {
  assert.equal(stripeApiBase({}), "https://api.stripe.com");
  assert.equal(stripeApiBase({ STRIPE_API_BASE: "http://127.0.0.1:4242/" }), "http://127.0.0.1:4242");
});

test("encodeForm nests objects and arrays the way Stripe expects and skips empty values", () => {
  const body = encodeForm({ mode: "payment", a: undefined, b: null, line_items: [{ quantity: 1, price_data: { currency: "usd", unit_amount: 1250 } }], metadata: { order_id: "o 1" } });
  const pairs = decodeURIComponent(body).split("&");
  assert.ok(pairs.includes("mode=payment"));
  assert.ok(pairs.includes("line_items[0][quantity]=1"));
  assert.ok(pairs.includes("line_items[0][price_data][unit_amount]=1250"));
  assert.ok(pairs.includes("metadata[order_id]=o 1"));
  assert.ok(!body.includes("a=") && !body.includes("b="));
});

test("stripeRequest sends bearer auth, version, idempotency key and a form body; returns error details without throwing", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    if (url.endsWith("/v1/refunds")) return new Response(JSON.stringify({ error: { type: "invalid_request_error", code: "charge_already_refunded", message: "Charge already refunded" } }), { status: 400 });
    return new Response(JSON.stringify({ id: "tr_1" }), { status: 200 });
  };
  const env = { ...SECRETS, STRIPE_API_BASE: "http://mock.local" };
  const ok = await createTransfer(env, { orderId: "ord1", amount: 5300, destination: "acct_1", chargeId: "ch_1" }, { fetchImpl });
  assert.equal(ok.ok, true);
  assert.equal(calls[0].url, "http://mock.local/v1/transfers");
  assert.equal(calls[0].init.headers.Authorization, "Bearer sk_test_unit");
  assert.equal(calls[0].init.headers["Idempotency-Key"], "transfer_ord1");
  assert.match(calls[0].init.headers["Stripe-Version"], /^\d{4}-\d{2}-\d{2}$/);
  const form = new URLSearchParams(calls[0].init.body);
  assert.equal(form.get("amount"), "5300");
  assert.equal(form.get("destination"), "acct_1");
  assert.equal(form.get("source_transaction"), "ch_1");
  assert.equal(form.get("transfer_group"), "order_ord1");
  assert.equal(form.get("currency"), "usd");

  const bad = await createRefund(env, { orderId: "ord1", paymentIntent: "pi_1" }, { fetchImpl });
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, "charge_already_refunded");

  const net = await stripeRequest(env, "GET", "/v1/accounts/acct_1", null, { fetchImpl: async () => { throw new Error("network down"); } });
  assert.equal(net.ok, false);
  assert.match(net.error.message, /network down/);

  const none = await stripeRequest({}, "GET", "/v1/accounts/acct_1", null, { fetchImpl });
  assert.equal(none.ok, false);
});

test("Express account and account link requests are shaped for Connect onboarding", async () => {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url, body: new URLSearchParams(init.body || "") , key: init.headers["Idempotency-Key"] }); return new Response("{\"id\":\"acct_9\",\"url\":\"https://connect.example/x\"}", { status: 200 }); };
  const env = { ...SECRETS };
  await createExpressAccount(env, { userId: "u1", email: "s@example.com" }, { fetchImpl });
  assert.equal(calls[0].body.get("type"), "express");
  assert.equal(calls[0].body.get("capabilities[transfers][requested]"), "true");
  assert.equal(calls[0].body.get("metadata[user_id]"), "u1");
  assert.equal(calls[0].key, "acct_u1");
  await createAccountLink(env, { accountId: "acct_9", refreshUrl: "https://lot-ly.com/payouts/refresh", returnUrl: "https://lot-ly.com/payouts/return" }, { fetchImpl });
  assert.equal(calls[1].body.get("type"), "account_onboarding");
  assert.equal(calls[1].body.get("return_url"), "https://lot-ly.com/payouts/return");
  assert.equal(calls[1].body.get("refresh_url"), "https://lot-ly.com/payouts/refresh");
});

// ---- webhook signatures (test secret only) ----

const BODY = JSON.stringify({ id: "evt_1", type: "payment_intent.succeeded", data: { object: { id: "pi_1" } } });
const SECRET = "whsec_unit_test_secret";

test("a correctly signed payload verifies", async () => {
  const t = 1_800_000_000;
  const header = await signStripePayload(BODY, SECRET, t);
  assert.match(header, /^t=1800000000,v1=[0-9a-f]{64}$/);
  const r = await verifyStripeSignature(BODY, header, SECRET, { now: t + 10 });
  assert.equal(r.ok, true);
});

test("signature rejects a wrong secret, a tampered body, and a bad header", async () => {
  const t = 1_800_000_000;
  const header = await signStripePayload(BODY, SECRET, t);
  assert.equal((await verifyStripeSignature(BODY, header, "whsec_other", { now: t })).reason, "signature_mismatch");
  assert.equal((await verifyStripeSignature(BODY + " ", header, SECRET, { now: t })).reason, "signature_mismatch");
  assert.equal((await verifyStripeSignature(BODY, null, SECRET, { now: t })).reason, "missing_header");
  assert.equal((await verifyStripeSignature(BODY, "garbage", SECRET, { now: t })).reason, "malformed_header");
  assert.equal((await verifyStripeSignature(BODY, `t=${t}`, SECRET, { now: t })).reason, "malformed_header");
  assert.equal((await verifyStripeSignature(BODY, header, "", { now: t })).reason, "no_secret");
});

test("signature enforces the timestamp tolerance (replay protection)", async () => {
  const t = 1_800_000_000;
  const header = await signStripePayload(BODY, SECRET, t);
  assert.equal((await verifyStripeSignature(BODY, header, SECRET, { now: t + 301 })).reason, "timestamp_outside_tolerance");
  assert.equal((await verifyStripeSignature(BODY, header, SECRET, { now: t - 301 })).reason, "timestamp_outside_tolerance");
  assert.equal((await verifyStripeSignature(BODY, header, SECRET, { now: t + 300 })).ok, true);
  assert.equal((await verifyStripeSignature(BODY, header, SECRET, { now: t + 3000, toleranceSec: 5000 })).ok, true);
});

test("signature accepts any matching v1 when Stripe sends several (secret rotation)", async () => {
  const t = 1_800_000_000;
  const good = await signStripePayload(BODY, SECRET, t);
  const v1 = good.split("v1=")[1];
  const header = `t=${t},v1=${"0".repeat(64)},v1=${v1}`;
  assert.equal((await verifyStripeSignature(BODY, header, SECRET, { now: t })).ok, true);
});

// ---- account state and checkout lines ----

test("account state maps Stripe's Account object and payout status", () => {
  assert.equal(payoutStatusOf(null), "not_started");
  assert.equal(payoutStatusOf({ stripe_account_id: null }), "not_started");
  assert.equal(payoutStatusOf({ stripe_account_id: "acct_1" }), "incomplete");
  const ready = accountState({ details_submitted: true, payouts_enabled: true, capabilities: { transfers: "active" }, requirements: { currently_due: [] } });
  assert.deepEqual(ready, { stripe_details_submitted: 1, stripe_payouts_enabled: 1, stripe_transfers_active: 1, stripe_disabled_reason: null, stripe_requirements_due: 0 });
  assert.equal(payoutStatusOf({ stripe_account_id: "acct_1", ...ready }), "ready");
  const restricted = accountState({ details_submitted: true, payouts_enabled: false, capabilities: { transfers: "inactive" }, requirements: { currently_due: ["external_account"], disabled_reason: "requirements.past_due" } });
  assert.equal(payoutStatusOf({ stripe_account_id: "acct_1", ...restricted }), "restricted");
  assert.equal(restricted.stripe_requirements_due, 1);
});

test("checkout line items always add up to the order total (single, bundle, pickup)", () => {
  const sum = (p) => p.line_items.reduce((n, l) => n + l.price_data.unit_amount * l.quantity, 0);
  const single = { id: "o1", buyer_id: "b", seller_id: "s", amount: 4000, fee: 270, shipping: 599, shipping_type: "flat", item_count: 1, total: 4869 };
  const p1 = checkoutSessionParams(single, { siteUrl: "https://lot-ly.com/", title: "Denim jacket", expiresAt: 123 });
  assert.equal(sum(p1), single.total);
  assert.equal(p1.client_reference_id, "o1");
  assert.equal(p1.payment_intent_data.transfer_group, "order_o1");
  assert.equal(p1.payment_intent_data.metadata.order_id, "o1");
  assert.equal(p1.success_url, "https://lot-ly.com/account/orders?payment=success&order=o1");
  assert.equal(p1.expires_at, 123);
  const bundle = { id: "o2", buyer_id: "b", seller_id: "s", amount: 9000, fee: 520, shipping: 0, shipping_type: "free", item_count: 3, total: 9520 };
  const p2 = checkoutSessionParams(bundle, { title: "Scarf", expiresAt: 1 });
  assert.equal(sum(p2), bundle.total);
  assert.ok(p2.line_items.every((l) => l.price_data.unit_amount > 0), "zero-value lines are skipped");
  assert.match(p2.line_items[0].price_data.product_data.name, /3 items/);
  const pickup = { id: "o3", buyer_id: "b", seller_id: "s", amount: 2500, fee: 195, shipping: 0, shipping_type: "pickup", item_count: 1, total: 2695 };
  assert.equal(sum(checkoutSessionParams(pickup, { title: "Vase", expiresAt: 1 })), pickup.total);
});
