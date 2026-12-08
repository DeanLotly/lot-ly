/**
 * Labels through a shipping aggregator (EasyPost), everything that touches the database or an order:
 *   - live rate quotes for checkout (cached for a few minutes) and the quote / address-check API routes
 *   - label purchase when an order is paid (cron sweep + the seller's "Get label" button), billed to the platform's
 *     EasyPost Wallet and covered by the shipping the buyer paid
 *   - the label PDF and QR code for the seller, voiding an unused label when an order is cancelled
 *   - tracking webhooks (signature checked) that move the order shipped -> delivered, then the existing buyer accept /
 *     auto-confirm takes over (delivered_at starts the clock)
 * Nothing here runs without EASYPOST_API_KEY. With no key every function returns { skipped: true } and the site behaves as before.
 */
import { getShipProvider, chooseRate, hasEasyPostKey, shipLabelsEnabled } from "./ship-provider.js";
import { isTestKey } from "./easypost.js";
import { cancelPickupQuiet } from "./ship-pickup.js";
import { parcelForLines, weightBucket, PARCEL_SIZES } from "./ship-parcel.js";
import { shippingProfileOf } from "./shipping-presets.js";
import { SHIP_FROM_SELECT, shipFromOf } from "./ship-from.js";
import { applyMappedStatus, storeTrackingEvents } from "./usps.js";
import { statesForZip } from "../../shared/zip-state.js";
import { validateAddress } from "../../shared/address.js";

export const QUOTE_TTL_SEC = 15 * 60;
export const MAX_AUTO_ATTEMPTS = 4;
export const BUY_LOCK_SEC = 5 * 60;
export const WEBHOOK_KEEP_SEC = 7 * 86400;

const money = (c) => "$" + (Number(c || 0) / 100).toFixed(2);
const zip5 = (z) => String(z || "").slice(0, 5);

// ---------------------------------------------------------------- quotes

const cacheGet = async (env, key, now) => {
  try {
    const row = await env.DB.prepare("SELECT value, expires_at FROM app_cache WHERE key = ?").bind(key).first();
    if (!row || row.expires_at <= now) return null;
    return JSON.parse(row.value);
  } catch { return null; }
};
const cachePut = async (env, key, value, expiresAt) => {
  try {
    await env.DB.prepare("INSERT INTO app_cache (key, value, expires_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at")
      .bind(key, JSON.stringify(value), expiresAt).run();
  } catch { /* the cache is an optimisation */ }
};

/** A from-address for rating only. Rates depend on the ZIP, so a seller with just a ZIP can still be quoted. Never used for a label. */
const rateFrom = (profile) => {
  const f = profile.ship_from;
  if (f && f.line1 && f.city && f.state) return { ...f };
  const z = profile.ship_from_zip;
  const st = (statesForZip(z) || [])[0] || "";
  return { name: "Lot-ly seller", line1: "1 Main St", city: f && f.city ? f.city : "", state: st, zip: z, country: "US" };
};

/**
 * What the buyer pays for shipping on one listing to one address. Returns
 * { ok, cents, service, carrier, days, size_class, cached } or { ok:false, error, reason }.
 */
export async function quoteLotShipping(env, { lot, seller, to }, { fetchImpl, now } = {}) {
  const provider = getShipProvider(env, { fetchImpl });
  if (!provider) return { ok: false, reason: "disabled", error: "Live shipping rates are not on" };
  const ts = now || Math.floor(Date.now() / 1000);
  const profile = shippingProfileOf(lot, seller);
  if (!profile.ship_from_zip) return { ok: false, reason: "no_ship_from", error: "The seller hasn't set a ship-from ZIP" };
  if (!to || !to.zip) return { ok: false, reason: "no_address", error: "Add a shipping address to see the rate" };
  const parcel = parcelForLines([{ weight_oz: profile.parcel.weight_oz, length_in: profile.parcel.length_in, width_in: profile.parcel.width_in, height_in: profile.parcel.height_in, package_preset: profile.parcel.size_class, quantity: 1 }]);
  if (parcel.error) return { ok: false, reason: "too_heavy", error: parcel.error };
  const key = `shipq:${zip5(profile.ship_from_zip)}:${zip5(to.zip)}:${weightBucket(parcel.weight_oz)}:${parcel.length_in}x${parcel.width_in}x${parcel.height_in}`;
  const hit = await cacheGet(env, key, ts);
  if (hit) return { ok: true, ...hit, size_class: parcel.size_class, cached: true };
  const r = await provider.rates({ from: rateFrom(profile), to, parcel });
  if (!r.ok) return { ok: false, reason: "provider", error: r.error };
  const pick = chooseRate(r.rates, env);
  if (!pick) return { ok: false, reason: "no_rate", error: "No USPS rate for this parcel" };
  const markup = Math.max(0, parseInt(env.SHIP_MARKUP_CENTS, 10) || 0);
  const out = { cents: pick.cents + markup, service: pick.service, carrier: pick.carrier, days: pick.days };
  await cachePut(env, key, out, ts + QUOTE_TTL_SEC);
  return { ok: true, ...out, size_class: parcel.size_class, cached: false };
}

/**
 * For checkout: the live shipping charge for a listing whose price was a placeholder estimate ("calculated" preset).
 * Returns { cents, service } or null (flat and free listings, pickup, provider off, or no rate: the listing's own price stands).
 */
export async function liveShipOverride(env, now, lot, address, { fetchImpl } = {}) {
  try {
    if (!shipLabelsEnabled(env) || !lot || lot.shipping_calc !== "placeholder" || !address || !address.zip) return null;
    if (String(lot.shipping_type || "").toLowerCase() === "pickup") return null;
    const seller = await env.DB.prepare(`SELECT ${SHIP_FROM_SELECT} FROM users WHERE id = ?`).bind(lot.seller_id).first();
    const q = await quoteLotShipping(env, { lot, seller, to: address }, { fetchImpl, now });
    return q.ok ? { cents: q.cents, service: q.service } : null;
  } catch { return null; }
}

// ---------------------------------------------------------------- buying a label

const sellerFrom = (seller) => {
  const f = shipFromOf(seller);
  if (!f || !f.line1 || !f.city || !f.state || !f.zip) return null;
  return { name: f.name || seller.name || "", line1: f.line1, line2: f.line2, city: f.city, state: f.state, zip: f.zip, country: "US" };
};
const orderTo = (o) => ({ name: o.ship_name || "", line1: o.ship_line1 || "", line2: o.ship_line2 || "", city: o.ship_city || "", state: o.ship_state || "", zip: o.ship_zip || "", country: o.ship_country || "US" });

const loadLines = async (env, orderId) => {
  const { results } = await env.DB.prepare(
    `SELECT COALESCE(oi.quantity, 1) AS quantity, l.package_weight_oz AS weight_oz, l.package_length_in AS length_in, l.package_width_in AS width_in,
            l.package_height_in AS height_in, l.package_preset, l.ship_from_zip
     FROM order_items oi LEFT JOIN lots l ON l.id = oi.lot_id WHERE oi.order_id = ? ORDER BY oi.position`
  ).bind(orderId).all();
  return results || [];
};

const setFailure = async (env, now, orderId, { status, message, manual, attempts }) => {
  const final = manual || status !== "failed" || attempts >= MAX_AUTO_ATTEMPTS;
  const next = final ? null : now + Math.min(6 * 3600, 300 * 2 ** attempts);
  await env.DB.prepare("UPDATE orders SET label_status = ?, label_error = ?, label_attempts = ?, label_next_attempt_at = ?, updated_at = ? WHERE id = ? AND label_status = 'buying'")
    .bind(final ? status : null, String(message || "").slice(0, 300), attempts, next, now, orderId).run();
  return final;
};

/**
 * Buy the label for a paid order. `manual` is the seller pressing the button (retries a failed label, may `force` past an
 * address warning). Returns { ok, order? , label? } | { skipped, reason } | { ok:false, status, error }.
 */
export async function buyLabelForOrder(env, now, orderId, { deps = {}, fetchImpl, manual = false, force = false } = {}) {
  const provider = getShipProvider(env, { fetchImpl });
  if (!provider) return { skipped: true, reason: "disabled" };
  const o = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(orderId).first();
  if (!o) return { ok: false, status: 404, error: "Order not found" };
  if (o.status !== "pending") return { skipped: true, reason: "not_pending", ok: false, status: 409, error: "A label can only be bought while the order is waiting to ship." };
  if (o.shipping_type === "pickup") return { skipped: true, reason: "pickup", ok: false, status: 409, error: "This is a local pickup order." };
  if (!o.checkout_completed_at || !o.ship_line1) return { skipped: true, reason: "no_address", ok: false, status: 409, error: "The buyer hasn't checked out with a shipping address yet." };
  if (o.payment_method === "stripe" && o.payment_status !== "paid") return { skipped: true, reason: "unpaid", ok: false, status: 409, error: "The order isn't paid yet." };
  if (o.label_status === "purchased") return { ok: true, already: true, label: labelView(o) };

  // One buyer at a time: take the order with a conditional update; a stuck lock frees itself after 5 minutes.
  const retryable = manual ? "(label_status IS NULL OR label_status IN ('failed','needs_address','address_problem','void_rejected','voided','void_requested'))" : "label_status IS NULL";
  const lock = await env.DB.prepare(
    `UPDATE orders SET label_status = 'buying', label_next_attempt_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'
       AND (${retryable} OR (label_status = 'buying' AND COALESCE(label_next_attempt_at, 0) <= ?))`
  ).bind(now + BUY_LOCK_SEC, now, orderId, now).run();
  if (!lock.meta.changes) return { skipped: true, reason: "busy", ok: false, status: 409, error: "A label is already being bought for this order." };
  const attempts = (Number(o.label_attempts) || 0) + (manual ? 0 : 1);
  const fail = async (status, message, extra = {}) => {
    const final = await setFailure(env, now, orderId, { status, message, manual, attempts });
    if (final && deps.notify && (status === "needs_address" || status === "address_problem" || status === "failed")) {
      await deps.notify(env, now, {
        userId: o.seller_id, type: "shipping_exception", title: "We couldn't make a shipping label",
        body: String(message).slice(0, 200), link: "/account/sales", entityType: "order", entityId: orderId, eventKey: `label_problem:${orderId}:${status}`, noEmail: true,
      });
    }
    return { ok: false, status: status === "failed" ? 502 : 409, error: message, label_status: status, ...extra };
  };

  try {
    const seller = await env.DB.prepare(`SELECT name, ${SHIP_FROM_SELECT} FROM users WHERE id = ?`).bind(o.seller_id).first();
    let from = sellerFrom(seller);
    if (!from) return await fail("needs_address", "Add your ship-from street address (Settings, Shipping) and we'll make the label.");
    const lines = await loadLines(env, orderId);
    const odd = lines.find((l) => l.ship_from_zip && zip5(l.ship_from_zip) !== zip5(from.zip));
    if (odd) return await fail("needs_address", "This listing ships from a different ZIP than your saved address. Update your ship-from address and try again.");
    let to = orderTo(o);

    // Address checks. A service outage never blocks a label; a seller address that fails does; a buyer address that fails asks first.
    const vf = await provider.verifyAddress(from);
    if (vf.ok) {
      if (!vf.deliverable) return await fail("needs_address", "Your ship-from address couldn't be verified. Check the street, city and ZIP in your settings." + (vf.errors[0] ? " (" + vf.errors[0] + ")" : ""));
      from = { ...from, ...vf.address };
    }
    const vt = await provider.verifyAddress(to);
    if (vt.ok) {
      if (!vt.deliverable && !force) return await fail("address_problem", "The buyer's address couldn't be verified" + (vt.errors[0] ? " (" + vt.errors[0] + ")" : "") + ". Message the buyer to confirm it, or make the label anyway.");
      if (vt.deliverable) to = { ...to, ...vt.address, name: to.name };
    }

    const parcel = parcelForLines(lines);
    if (parcel.error) return await fail("failed", parcel.error);
    const rated = await provider.rates({ from, to, parcel });
    if (!rated.ok) return await fail("failed", rated.error);
    const pick = chooseRate(rated.rates, env);
    if (!pick) return await fail("failed", "No USPS rate for this parcel");
    const bought = await provider.buyLabel({ shipment_id: rated.shipment_id, rate_id: pick.id });
    if (!bought.ok) return await fail("failed", bought.error);
    const qr = bought.carrier === "USPS" ? await provider.qrCode(bought.shipment_id) : null;

    const cost = bought.cents != null ? bought.cents : pick.cents;
    const saved = await env.DB.prepare(
      `UPDATE orders SET label_status = 'purchased', label_provider = 'easypost', label_shipment_id = ?, label_tracker_id = ?, label_service = ?, label_cost_cents = ?,
         label_pdf_url = ?, label_qr_url = ?, label_error = NULL, label_attempts = ?, label_next_attempt_at = NULL, label_bought_at = ?, label_voided_at = NULL,
         carrier = ?, tracking_number = ?, updated_at = ? WHERE id = ? AND label_status = 'buying'`
    ).bind(bought.shipment_id, bought.tracker_id, bought.service || pick.service, cost, bought.label_url, qr, attempts, now, bought.carrier === "USPS" ? "USPS" : bought.carrier, bought.tracking_number, now, orderId).run();
    if (!saved.meta.changes) return { ok: false, status: 409, error: "The order changed while the label was being bought." };
    if (deps.notify) {
      await deps.notify(env, now, {
        userId: o.seller_id, type: "shipping_exception", title: "Your shipping label is ready",
        body: "Print it, tape it to the package and drop it off. Lot-ly marks the order shipped when the carrier scans it.", link: "/account/sales",
        entityType: "order", entityId: orderId, eventKey: `label_ready:${orderId}`, noEmail: true,
      });
    }
    const fresh = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(orderId).first();
    return { ok: true, label: labelView(fresh), cost_cents: cost, charged_cents: Number(o.shipping) || 0, shortfall_cents: Math.max(0, cost - (Number(o.shipping) || 0)) };
  } catch (e) {
    return await fail("failed", "Something went wrong buying the label. Try again in a minute.");
  }
}

/** What the seller sees. Never sent to the buyer. */
export const labelView = (o) => ({
  status: o.label_status || null, service: o.label_service || null, tracking_number: o.label_status === "purchased" ? o.tracking_number : null,
  pdf_url: o.label_pdf_url || null, qr_url: o.label_qr_url || null, error: o.label_error || null, bought_at: o.label_bought_at || null,
  voided_at: o.label_voided_at || null, provider: o.label_provider || null,
});

/** Cron: buy labels for paid orders that have none, a few per run, then retry voids that failed. */
export async function buyDueLabels(env, now, { deps = {}, fetchImpl, limit = 4 } = {}) {
  if (!shipLabelsEnabled(env)) return { skipped: true };
  const out = { bought: 0, failed: 0, voided: 0 };
  const testKey = isTestKey(env);
  let rows = [];
  try {
    const q = await env.DB.prepare(
      `SELECT o.id, bu.is_demo AS buyer_demo, bu.is_qa AS buyer_qa, su.is_demo AS seller_demo, su.is_qa AS seller_qa
       FROM orders o LEFT JOIN users bu ON bu.id = o.buyer_id LEFT JOIN users su ON su.id = o.seller_id
       WHERE o.status = 'pending' AND o.checkout_completed_at IS NOT NULL AND o.ship_line1 IS NOT NULL AND COALESCE(o.shipping_type, '') != 'pickup'
         AND (o.payment_method != 'stripe' OR o.payment_status = 'paid')
         AND (o.label_status IS NULL OR (o.label_status = 'buying' AND COALESCE(o.label_next_attempt_at, 0) <= ?1))
         AND COALESCE(o.label_next_attempt_at, 0) <= ?1
       ORDER BY o.checkout_completed_at LIMIT ?2`
    ).bind(now, limit * 3).all();
    rows = q.results || [];
  } catch { return { skipped: true, reason: "no_columns" }; }
  let n = 0;
  for (const r of rows) {
    if (n >= limit) break;
    // Demo sellers' sample orders and QA test users never spend real postage; with a test key (EZTK) they may.
    if (!testKey && (r.buyer_demo || r.buyer_qa || r.seller_demo || r.seller_qa)) continue;
    n += 1;
    const res = await buyLabelForOrder(env, now, r.id, { deps, fetchImpl });
    if (res.ok) out.bought += 1; else if (!res.skipped) out.failed += 1;
  }
  try {
    const { results } = await env.DB.prepare("SELECT * FROM orders WHERE label_status = 'void_failed' AND COALESCE(label_next_attempt_at, 0) <= ? LIMIT 5").bind(now).all();
    for (const o of results || []) { const v = await voidOrderLabel(env, now, o, { fetchImpl }); if (v.ok) out.voided += 1; }
  } catch { /* retried next run */ }
  try { await env.DB.prepare("DELETE FROM ship_webhook_events WHERE received_at < ?").bind(now - WEBHOOK_KEEP_SEC).run(); } catch { /* pruned next run */ }
  return out;
}

// ---------------------------------------------------------------- voiding

/** Refund an unused label after the order is cancelled. Best effort; a service error is retried by the cron. */
export async function voidOrderLabel(env, now, order, { fetchImpl } = {}) {
  const provider = getShipProvider(env, { fetchImpl });
  if (!provider) return { skipped: true, reason: "disabled" };
  const o = order && order.label_shipment_id !== undefined && order.label_status !== undefined ? order : await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(order && order.id).first();
  if (!o || !o.label_shipment_id) return { skipped: true, reason: "no_label" };
  if (!["purchased", "void_failed"].includes(o.label_status)) return { skipped: true, reason: "not_purchased" };
  if (o.usps_accepted_at) {
    await env.DB.prepare("UPDATE orders SET label_status = 'void_rejected', label_error = ?, updated_at = ? WHERE id = ?").bind("The carrier already scanned this package, so the label can't be refunded.", now, o.id).run();
    return { ok: false, reason: "in_use" };
  }
  const r = await provider.voidLabel(o.label_shipment_id);
  if (!r.ok && r.state == null) {
    await env.DB.prepare("UPDATE orders SET label_status = 'void_failed', label_error = ?, label_next_attempt_at = ?, updated_at = ? WHERE id = ?").bind(String(r.error || "").slice(0, 300), now + 1800, now, o.id).run();
    return { ok: false, reason: "provider" };
  }
  if (!r.ok) {
    await env.DB.prepare("UPDATE orders SET label_status = 'void_rejected', label_error = ?, updated_at = ? WHERE id = ?").bind(String(r.error || "").slice(0, 300), now, o.id).run();
    return { ok: false, reason: "rejected" };
  }
  await env.DB.prepare("UPDATE orders SET label_status = ?, label_voided_at = ?, label_pdf_url = NULL, label_qr_url = NULL, label_error = NULL, updated_at = ? WHERE id = ?")
    .bind(r.state === "refunded" ? "voided" : "void_requested", now, now, o.id).run();
  await cancelPickupQuiet(env, now, o.id, { fetchImpl }); // a booked USPS pickup for this package is no longer needed
  return { ok: true, state: r.state };
}

// ---------------------------------------------------------------- tracking webhooks

/** EasyPost tracker status to Lot-ly's order status. Out for delivery is still "shipped": only a real delivery starts the buyer's confirm window. */
export function mapTrackerStatus(status, detail) {
  const s = String(status || "").toLowerCase();
  const d = String(detail || "").toLowerCase();
  if (s === "return_to_sender") return { kind: "return_to_sender", orderStatus: null, flag: "return_to_sender" };
  if (s === "failure" || d === "lost" || d === "damaged" || d === "delivery_exception") return { kind: "exception", orderStatus: null, flag: "exception" };
  if (s === "delivered") return { kind: "delivered", orderStatus: "delivered", flag: null };
  if (s === "out_for_delivery") return { kind: "out_for_delivery", orderStatus: "shipped", flag: null };
  if (s === "in_transit" || s === "available_for_pickup") return { kind: "in_transit", orderStatus: "shipped", flag: null };
  if (s === "pre_transit") return { kind: "label_created", orderStatus: null, flag: null };
  return { kind: "other", orderStatus: null, flag: null };
}

const normalizeTracker = (t) => ({
  trackingNumber: t.tracking_code, status: t.status_detail || t.status, statusCategory: t.status,
  events: (t.details || []).map((d) => ({
    eventCode: d.status || null, eventType: String(d.message || "").slice(0, 200), eventAt: d.at, eventCity: d.city, eventState: d.state, eventZIP: d.zip, eventCountry: d.country,
    unique_key: [t.tracking_code, d.datetime || "", d.status || "", String(d.message || "").slice(0, 60)].join("|"), raw: d,
  })),
});

export const carrierHooks = (env, now, deps) => ({
  onDelivered: async (order) => {
    await deps.notify(env, now, {
      userId: order.buyer_id, type: "order_delivered", title: "Order delivered",
      body: "The carrier marked this package delivered. Confirm when it arrives so the seller can be paid.",
      link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `order_delivered:${order.id}`,
    });
    await deps.postOrderThreadEvent(env, now, order, "delivered");
  },
  onFlagged: async (order, mapped) => {
    const reason = mapped.flag === "return_to_sender" ? "The carrier is returning this package to the sender." : "The carrier reported a problem with this shipment.";
    const payload = { title: "Shipment needs attention", body: reason, link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `shipping_exception:${order.id}:${mapped.flag}` };
    await deps.notify(env, now, { userId: order.buyer_id, type: "shipping_exception", ...payload });
    await deps.notify(env, now, { userId: order.seller_id, type: "shipping_exception", ...payload });
  },
});

/** Apply one verified tracker event to its order. Exported for tests. */
export async function applyTrackerEvent(env, now, parsed, deps) {
  const t = parsed.tracker;
  const order = await env.DB.prepare(
    `SELECT * FROM orders WHERE (label_shipment_id IS NOT NULL AND label_shipment_id = ?1) OR (tracking_number = ?2 AND label_provider = 'easypost') LIMIT 1`
  ).bind(t.shipment_id || "", t.tracking_code).first();
  if (!order) return { note: "no_order" };
  const mapped = mapTrackerStatus(t.status, t.status_detail);
  const normalized = normalizeTracker(t);
  await storeTrackingEvents(env, order, normalized, now);
  if (mapped.kind === "other" && !t.details.length) return { note: "ignored", order_id: order.id };
  // A label that was voided can still get a stray event; never move an order for it.
  if (["voided", "void_requested"].includes(order.label_status)) return { note: "label_voided", order_id: order.id };
  const r = await applyMappedStatus(env, order, mapped, normalized, now, carrierHooks(env, now, deps));
  return { note: "applied", order_id: order.id, kind: r.kind, delivered: !!r.deliveredNow };
}

/** POST /api/easypost/webhook. 404 with no key, 401 without a valid signature, 200 once handled. */
export async function handleEasyPostWebhook(env, request, now, deps, { fetchImpl } = {}) {
  const provider = getShipProvider(env, { fetchImpl });
  if (!provider) return { status: 404, body: { error: "Not found" } };
  const raw = await request.text();
  const ok = await provider.verifyWebhook(raw, request.headers, { now, method: request.method });
  if (!ok.ok) return { status: 401, body: { error: "Bad signature" }, reason: ok.reason };
  let event;
  try { event = JSON.parse(raw); } catch { return { status: 400, body: { error: "Bad JSON" } }; }
  const parsed = provider.parseWebhook(event);
  if (!parsed) return { status: 200, body: { ok: true, ignored: true } };
  if (parsed.mode === "test" && !isTestKey(env)) return { status: 200, body: { ok: true, ignored: "test_event" } };
  if (parsed.mode === "production" && isTestKey(env)) return { status: 200, body: { ok: true, ignored: "live_event" } };
  if (parsed.id) {
    const seen = await env.DB.prepare("INSERT OR IGNORE INTO ship_webhook_events (id, received_at) VALUES (?, ?)").bind(parsed.id, now).run();
    if (!seen.meta.changes) return { status: 200, body: { ok: true, duplicate: true } };
  }
  try {
    const r = await applyTrackerEvent(env, now, parsed, deps);
    return { status: 200, body: { ok: true, ...r } };
  } catch (e) {
    if (parsed.id) { try { await env.DB.prepare("DELETE FROM ship_webhook_events WHERE id = ?").bind(parsed.id).run(); } catch { /* retry dedupe */ } }
    return { status: 500, body: { error: "Could not apply the event" } };
  }
}

// ---------------------------------------------------------------- routes

/**
 * Routes: POST /api/shipping/quote, POST /api/shipping/validate-address, POST /api/easypost/webhook.
 * Returns a Response or null. With no EASYPOST_API_KEY the first two answer { enabled:false } and the webhook is 404.
 */
export async function handleShipRoutes({ path, request, env, now, userIdFromRequest, json, deps, fetchImpl, rateAllow }) {
  if (path === "/api/easypost/webhook" && request.method === "POST") {
    const r = await handleEasyPostWebhook(env, request, now, deps, { fetchImpl });
    return json(r.body, r.status);
  }
  if (path === "/api/shipping/parcel-sizes" && request.method === "GET") {
    return json({ sizes: Object.values(PARCEL_SIZES).map((s) => ({ key: s.key, label: s.label, hint: s.hint, max_weight_oz: s.max_weight_oz })), enabled: shipLabelsEnabled(env) });
  }
  if ((path === "/api/shipping/quote" || path === "/api/shipping/validate-address") && request.method === "POST") {
    const userId = await userIdFromRequest();
    if (!userId) return json({ error: "Sign in" }, 401);
    if (!hasEasyPostKey(env)) return json({ enabled: false });
    if (rateAllow && !(await rateAllow(env, `shipq:${userId}`, 30, 60, now))) return json({ error: "Too many requests. Try again in a minute." }, 429);
    const body = await request.json().catch(() => ({}));
    if (path === "/api/shipping/validate-address") {
      const v = validateAddress(body && body.address && typeof body.address === "object" ? { ...body.address, name: body.address.name || "Address" } : null);
      if (v.error) return json({ enabled: true, ok: false, error: v.error, field: v.field }, 400);
      const provider = getShipProvider(env, { fetchImpl });
      const r = await provider.verifyAddress(v.address);
      if (!r.ok) return json({ enabled: true, ok: true, checked: false });
      return json({ enabled: true, ok: true, checked: true, deliverable: r.deliverable, errors: r.errors, residential: r.residential, suggestion: r.deliverable ? r.address : null });
    }
    const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(String((body && body.lot_id) || "")).first();
    if (!lot) return json({ error: "Listing not found" }, 404);
    let to = null;
    if (body && body.address_id) {
      const a = await env.DB.prepare("SELECT * FROM addresses WHERE id = ? AND user_id = ?").bind(String(body.address_id), userId).first();
      if (a) to = { name: a.name, line1: a.line1, line2: a.line2, city: a.city, state: a.state, zip: a.zip, country: a.country };
    } else if (body && body.address) {
      const v = validateAddress(body.address);
      if (!v.error) to = v.address;
    }
    if (!to) return json({ enabled: true, ok: false, reason: "no_address", error: "Choose a shipping address to see the rate" }, 400);
    const seller = await env.DB.prepare(`SELECT ${SHIP_FROM_SELECT} FROM users WHERE id = ?`).bind(lot.seller_id).first();
    const q = await quoteLotShipping(env, { lot, seller, to }, { fetchImpl, now });
    if (!q.ok) return json({ enabled: true, ok: false, reason: q.reason, error: q.error, fallback_cents: Number(lot.shipping_cents) || 0 });
    return json({ enabled: true, ok: true, cents: q.cents, text: money(q.cents), service: q.service === "GroundAdvantage" ? "USPS Ground Advantage" : q.service === "Priority" ? "USPS Priority Mail" : q.carrier + " " + q.service, days: q.days, size_class: q.size_class });
  }
  return null;
}
