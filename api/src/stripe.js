/**
 * Stripe Connect integration (Feature 30): REST over fetch, no Node SDK, Web Crypto for webhook signatures.
 *
 * Model: separate charges and transfers.
 *   1. The buyer pays the full order total (item + Buyer Protection fee + shipping) to the PLATFORM through a
 *      hosted Stripe Checkout Session (PaymentIntent with transfer_group = "order_<id>").
 *   2. Funds stay on the platform balance while the order ships and the buyer's protection window runs.
 *   3. On confirm / auto-confirm the platform creates a Transfer of item + shipping to the seller's Connect
 *      Express account (source_transaction = the charge). The platform keeps the fee.
 *   4. Refunds (claims, returns, admin) reverse the transfer when one was made, then refund the charge.
 *
 * Everything here degrades to "disabled" unless STRIPE_ENABLED is true AND all three secrets are present, so the
 * ledger flow stays exactly as it was by default. STRIPE_API_BASE is overridable so tests can point at a mock server.
 */

export const STRIPE_API_BASE = "https://api.stripe.com";
export const STRIPE_API_VERSION = "2024-06-20";
export const WEBHOOK_TOLERANCE_SEC = 300;
export const CHECKOUT_MINUTES = 31; // Stripe requires Checkout Sessions to live at least 30 minutes
export const ORDER_PAY_HOLD_SEC = 35 * 60; // unpaid card orders hold the item a little longer than the session lives

export function stripeApiBase(env) {
  const raw = env && env.STRIPE_API_BASE;
  if (raw && String(raw).trim()) return String(raw).trim().replace(/\/$/, "");
  return STRIPE_API_BASE;
}

/**
 * "Servicing" check: the API secret and a webhook secret exist. Used for everything that must keep working for card orders
 * that already exist (webhooks, transfers, refunds, expiry) even if the flag is later flipped back off as a kill switch for
 * NEW card checkouts. With the secrets unset (the default) every Stripe code path is inert.
 */
export function stripeConfigured(env) {
  if (!env) return false;
  return !!(String(env.STRIPE_SECRET_KEY || "").trim() && String(env.STRIPE_WEBHOOK_SECRET || "").trim());
}

/** Webhook signing secrets: STRIPE_WEBHOOK_SECRET plus optional STRIPE_WEBHOOK_SECRET_CONNECT (the "Connected accounts" endpoint has its own). */
export function webhookSecrets(env) {
  return [env && env.STRIPE_WEBHOOK_SECRET, env && env.STRIPE_WEBHOOK_SECRET_CONNECT]
    .flatMap((v) => String(v || "").split(","))
    .map((v) => v.trim())
    .filter(Boolean);
}

/** True only when the flag is on AND the three secrets exist: this is what turns on NEW card checkouts. */
export function stripeEnabled(env) {
  if (!env) return false;
  const flag = String(env.STRIPE_ENABLED || "").toLowerCase().trim();
  if (flag !== "true" && flag !== "1" && flag !== "yes") return false;
  return !!(String(env.STRIPE_SECRET_KEY || "").trim() && String(env.STRIPE_WEBHOOK_SECRET || "").trim() && String(env.STRIPE_PUBLISHABLE_KEY || "").trim());
}

/** Public config for /api/config. The publishable key is only ever exposed while enabled. */
export function stripePublicConfig(env) {
  const on = stripeEnabled(env);
  return on ? { stripe_enabled: true, stripe_publishable_key: String(env.STRIPE_PUBLISHABLE_KEY).trim() } : { stripe_enabled: false };
}

/** Encode nested objects/arrays the way Stripe's REST API expects (a[b][0][c]=v). Skips null/undefined. */
export function encodeForm(obj) {
  const parts = [];
  const walk = (prefix, val) => {
    if (val === undefined || val === null) return;
    if (Array.isArray(val)) { val.forEach((v, i) => walk(`${prefix}[${i}]`, v)); return; }
    if (typeof val === "object") { for (const k of Object.keys(val)) walk(prefix ? `${prefix}[${k}]` : k, val[k]); return; }
    parts.push(`${encodeURIComponent(prefix)}=${encodeURIComponent(String(val))}`);
  };
  walk("", obj || {});
  return parts.join("&");
}

/**
 * Call the Stripe REST API. Returns { ok, status, data, error }. Never throws.
 * opts: { idempotencyKey, stripeAccount, fetchImpl, timeoutMs }
 */
export async function stripeRequest(env, method, path, params, opts = {}) {
  const key = String(env && env.STRIPE_SECRET_KEY || "").trim();
  if (!key) return { ok: false, status: 0, data: null, error: { message: "Stripe is not configured" } };
  const f = opts.fetchImpl || fetch;
  const verb = String(method || "GET").toUpperCase();
  let url = stripeApiBase(env) + path;
  const headers = { Authorization: `Bearer ${key}`, "Stripe-Version": STRIPE_API_VERSION, Accept: "application/json" };
  let body;
  const encoded = encodeForm(params);
  if (verb === "GET" || verb === "DELETE") {
    if (encoded) url += (url.includes("?") ? "&" : "?") + encoded;
  } else {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    body = encoded;
    if (opts.idempotencyKey) headers["Idempotency-Key"] = String(opts.idempotencyKey).slice(0, 255);
  }
  if (opts.stripeAccount) headers["Stripe-Account"] = opts.stripeAccount;
  const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), opts.timeoutMs || 15000) : null;
  try {
    const res = await f(url, { method: verb, headers, body, signal: ctl ? ctl.signal : undefined });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (res.ok) return { ok: true, status: res.status, data, error: null };
    const err = data && data.error ? data.error : { message: `Stripe returned HTTP ${res.status}` };
    return { ok: false, status: res.status, data, error: { type: err.type, code: err.code, message: String(err.message || "Stripe error").slice(0, 300) } };
  } catch (e) {
    return { ok: false, status: 0, data: null, error: { message: String(e && e.message ? e.message : e).slice(0, 300) } };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// ---- Webhook signature (Stripe-Signature: t=<unix>,v1=<hex hmac sha256 of "<t>.<raw body>">) ----

const enc = new TextEncoder();
const toHex = (buf) => Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Build a Stripe-Signature header value (used by tests and the local mock server). */
export async function signStripePayload(payload, secret, timestamp) {
  const t = Number(timestamp);
  return `t=${t},v1=${await hmacHex(secret, `${t}.${payload}`)}`;
}

/** Verify the raw body against the Stripe-Signature header. Returns { ok, reason?, timestamp? }. */
export async function verifyStripeSignature(payload, header, secret, opts = {}) {
  if (!secret) return { ok: false, reason: "no_secret" };
  if (!header || typeof header !== "string") return { ok: false, reason: "missing_header" };
  let t = null;
  const sigs = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === "t") t = v;
    else if (k === "v1") sigs.push(v);
  }
  const ts = Number(t);
  if (!t || !Number.isFinite(ts) || !sigs.length) return { ok: false, reason: "malformed_header" };
  const now = opts.now != null ? Number(opts.now) : Math.floor(Date.now() / 1000);
  const tolerance = opts.toleranceSec != null ? opts.toleranceSec : WEBHOOK_TOLERANCE_SEC;
  if (Math.abs(now - ts) > tolerance) return { ok: false, reason: "timestamp_outside_tolerance", timestamp: ts };
  const expected = await hmacHex(secret, `${ts}.${payload}`);
  let match = false;
  for (const s of sigs) if (timingSafeEqualHex(expected, s.toLowerCase())) match = true;
  return match ? { ok: true, timestamp: ts } : { ok: false, reason: "signature_mismatch", timestamp: ts };
}

// ---- Connect Express ----

export const createExpressAccount = (env, { userId, email }, opts = {}) =>
  stripeRequest(env, "POST", "/v1/accounts", {
    type: "express",
    country: "US",
    email: email || undefined,
    business_type: "individual",
    capabilities: { transfers: { requested: true } },
    metadata: { user_id: userId },
  }, { idempotencyKey: `acct_${userId}`, ...opts });

export const createAccountLink = (env, { accountId, refreshUrl, returnUrl }, opts = {}) =>
  stripeRequest(env, "POST", "/v1/account_links", {
    account: accountId, refresh_url: refreshUrl, return_url: returnUrl, type: "account_onboarding",
  }, opts);

export const retrieveAccount = (env, accountId, opts = {}) => stripeRequest(env, "GET", `/v1/accounts/${encodeURIComponent(accountId)}`, null, opts);

/** Map a Stripe Account object to our users columns. */
export function accountState(acct) {
  const a = acct || {};
  const reqs = a.requirements || {};
  const due = Array.isArray(reqs.currently_due) ? reqs.currently_due.length : 0;
  return {
    stripe_details_submitted: a.details_submitted ? 1 : 0,
    stripe_payouts_enabled: a.payouts_enabled ? 1 : 0,
    stripe_transfers_active: a.capabilities && a.capabilities.transfers === "active" ? 1 : 0,
    stripe_disabled_reason: reqs.disabled_reason ? String(reqs.disabled_reason).slice(0, 80) : null,
    stripe_requirements_due: due,
  };
}

/** not_started | incomplete | restricted | ready */
export function payoutStatusOf(user) {
  if (!user || !user.stripe_account_id) return "not_started";
  if (user.stripe_details_submitted && user.stripe_payouts_enabled && user.stripe_transfers_active) return "ready";
  if (user.stripe_details_submitted && user.stripe_disabled_reason) return "restricted";
  return "incomplete";
}
export const payoutsReady = (user) => payoutStatusOf(user) === "ready";

// ---- Payments ----

/** Build the Checkout Session params for one order. Line items always add up to order.total. */
export function checkoutSessionParams(order, { siteUrl, buyerEmail, title, expiresAt }) {
  const site = String(siteUrl || "https://lot-ly.com").replace(/\/$/, "");
  const items = [];
  const add = (name, cents) => { if (Number(cents) > 0) items.push({ quantity: 1, price_data: { currency: "usd", unit_amount: Number(cents), product_data: { name: String(name).slice(0, 120) } } }); };
  const count = Number(order.item_count) || 1;
  add(count > 1 ? `${title || "Bundle"} (${count} items)` : (title || "Item"), order.amount);
  add("Buyer Protection fee", order.fee);
  add(order.shipping_type === "pickup" ? "Local pickup" : "Shipping", order.shipping);
  add("Sales tax", order.tax); // collected for the platform only when Stripe Tax is on for the buyer's state; 0 otherwise
  return {
    mode: "payment",
    client_reference_id: order.id,
    customer_email: buyerEmail || undefined,
    line_items: items,
    expires_at: expiresAt,
    success_url: `${site}/account/orders?payment=success&order=${encodeURIComponent(order.id)}`,
    cancel_url: `${site}/account/orders?payment=cancelled&order=${encodeURIComponent(order.id)}`,
    metadata: { order_id: order.id, buyer_id: order.buyer_id, seller_id: order.seller_id },
    payment_intent_data: {
      transfer_group: `order_${order.id}`,
      description: `Lot-ly order ${String(order.id).slice(0, 8)}`,
      metadata: { order_id: order.id, buyer_id: order.buyer_id, seller_id: order.seller_id },
    },
  };
}

export const createCheckoutSession = (env, params, idemKey, opts = {}) =>
  stripeRequest(env, "POST", "/v1/checkout/sessions", params, { idempotencyKey: idemKey, ...opts });
export const retrieveCheckoutSession = (env, id, opts = {}) => stripeRequest(env, "GET", `/v1/checkout/sessions/${encodeURIComponent(id)}`, null, opts);
export const expireCheckoutSession = (env, id, opts = {}) => stripeRequest(env, "POST", `/v1/checkout/sessions/${encodeURIComponent(id)}/expire`, {}, opts);

export const createTransfer = (env, { orderId, amount, destination, chargeId }, opts = {}) =>
  stripeRequest(env, "POST", "/v1/transfers", {
    amount, currency: "usd", destination, transfer_group: `order_${orderId}`,
    source_transaction: chargeId || undefined,
    metadata: { order_id: orderId },
  }, { idempotencyKey: `transfer_${orderId}`, ...opts });

export const reverseTransfer = (env, { orderId, transferId, amount }, opts = {}) =>
  stripeRequest(env, "POST", `/v1/transfers/${encodeURIComponent(transferId)}/reversals`, { amount, metadata: { order_id: orderId } }, { idempotencyKey: `reversal_${orderId}`, ...opts });

export const createRefund = (env, { orderId, paymentIntent, amount, reason }, opts = {}) =>
  stripeRequest(env, "POST", "/v1/refunds", {
    payment_intent: paymentIntent, amount: amount || undefined, reason: reason || undefined, metadata: { order_id: orderId },
  }, { idempotencyKey: `refund_${orderId}`, ...opts });

/** Refund a payment that has no live order (late payment after the hold expired). */
export const createOrphanRefund = (env, paymentIntent, opts = {}) =>
  stripeRequest(env, "POST", "/v1/refunds", { payment_intent: paymentIntent, metadata: { reason: "orphan_payment" } }, { idempotencyKey: `orphan_${paymentIntent}`, ...opts });

// ---- Sales tax (Stripe Tax). Inert unless SALES_TAX_ENABLED is on AND Stripe is configured. ----

/**
 * True only when the sales-tax flag is on AND card payments are on (STRIPE_ENABLED plus the three Stripe secrets). Sales tax is only ever
 * added to card payments, so while checkout is the pre-Stripe ledger flow this is false and nothing about checkout changes.
 */
export function salesTaxEnabled(env) {
  if (!env) return false;
  const flag = String(env.SALES_TAX_ENABLED || "").toLowerCase().trim();
  if (flag !== "true" && flag !== "1" && flag !== "yes") return false;
  return stripeEnabled(env);
}

/** Stripe Tax calculation for one order. Item, Buyer Protection fee and shipping are priced exclusive of tax. */
export const createTaxCalculation = (env, { orderId, amount, fee, shipping, address }, opts = {}) => {
  const line_items = [];
  if (Number(amount) > 0) line_items.push({ amount: Number(amount), reference: "item", tax_behavior: "exclusive" });
  if (Number(fee) > 0) line_items.push({ amount: Number(fee), reference: "buyer_protection_fee", tax_behavior: "exclusive" });
  return stripeRequest(env, "POST", "/v1/tax/calculations", {
    currency: "usd",
    line_items,
    shipping_cost: Number(shipping) > 0 ? { amount: Number(shipping), tax_behavior: "exclusive" } : undefined,
    customer_details: {
      address: { line1: address.line1, line2: address.line2 || undefined, city: address.city, state: address.state, postal_code: address.zip, country: address.country || "US" },
      address_source: "shipping",
    },
  }, { ...opts });
};

/** Turn a paid order's calculation into a Stripe Tax transaction (what Stripe's reports and filing read). */
export const createTaxTransaction = (env, { orderId, calculationId }, opts = {}) =>
  stripeRequest(env, "POST", "/v1/tax/transactions/create_from_calculation", { calculation: calculationId, reference: `order_${orderId}` }, { idempotencyKey: `taxtxn_${orderId}`, ...opts });

/** Reverse the whole transaction when the order is refunded. */
export const createTaxReversal = (env, { orderId, transactionId }, opts = {}) =>
  stripeRequest(env, "POST", "/v1/tax/transactions/create_reversal", { original_transaction: transactionId, mode: "full", reference: `refund_${orderId}` }, { idempotencyKey: `taxrev_${orderId}`, ...opts });

/** Active Stripe Tax registrations (read-only). Used by the admin Sales tax tab to warn about states that collect but aren't registered. */
export const listTaxRegistrations = (env, opts = {}) =>
  stripeRequest(env, "GET", "/v1/tax/registrations", { status: "active", limit: 100 }, { ...opts });
