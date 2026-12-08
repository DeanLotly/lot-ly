/**
 * USPS home pickup for a prepaid label, booked through EasyPost's Pickup API. Same gate as labels: it needs EASYPOST_API_KEY and does
 * nothing without it. We only book a pickup when EasyPost quotes it at $0.00 (USPS Package Pickup is free), so it never touches the
 * platform's Wallet. The seller's phone number is sent to the carrier for the driver and is not stored.
 *
 *   GET  /api/shipping/pickup-dates           days a seller can choose
 *   POST /api/orders/:id/usps-pickup          { date, phone, instructions }
 *   POST /api/orders/:id/usps-pickup/cancel
 */
import { getShipProvider, shipLabelsEnabled } from "./ship-provider.js";
import { SHIP_FROM_SELECT, shipFromOf } from "./ship-from.js";
import { isFederalHoliday } from "../../shared/dmca.js";

export const PICKUP_DAYS_AHEAD = 7;     // how many choosable days to show
export const PICKUP_LOCK_SEC = 10 * 60; // a stuck "scheduling" row frees itself after this
export const PICKUP_TZ = "America/Chicago";

const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 24);

const localDate = (now) => new Intl.DateTimeFormat("en-CA", { timeZone: PICKUP_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(now * 1000));

/** Days a pickup can be booked: tomorrow onward (Central time), no Sundays, no federal holidays, PICKUP_DAYS_AHEAD of them. */
export const pickupDates = (now) => {
  const out = [];
  const d = new Date(localDate(now) + "T12:00:00Z");
  for (let guard = 0; out.length < PICKUP_DAYS_AHEAD && guard < 30; guard++) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() === 0 || isFederalHoliday(d)) continue;
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
};

/** 10-digit US phone from what a person types, or null. */
export const cleanPhone = (v) => {
  let digits = String(v == null ? "" : v).replace(/\D/g, "");
  if (digits.length === 11 && digits[0] === "1") digits = digits.slice(1);
  return /^[2-9]\d{9}$/.test(digits) ? digits : null;
};

const cleanNote = (v) => String(v == null ? "" : v).replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200);

export const pickupView = (r) => (r ? {
  status: r.status, date: r.pickup_date, confirmation: r.confirmation || null, instructions: r.instructions || null,
  error: r.status === "failed" ? (r.error || "The pickup could not be booked") : null,
} : null);

/** Attach the newest pickup of each order as `usps_pickup` (seller views only use it). Never throws. */
export async function attachPickups(env, orders) {
  const list = (orders || []).filter((o) => o && o.label_status === "purchased");
  if (!list.length || !shipLabelsEnabled(env)) return orders;
  try {
    const ids = [...new Set(list.map((o) => o.id))].slice(0, 100);
    const { results } = await env.DB.prepare(
      `SELECT order_id, status, pickup_date, confirmation, instructions, error, created_at FROM order_pickups WHERE order_id IN (${ids.map(() => "?").join(",")}) ORDER BY created_at ASC`
    ).bind(...ids).all();
    const latest = new Map();
    for (const r of results || []) latest.set(r.order_id, r);
    return orders.map((o) => (latest.has(o.id) ? { ...o, usps_pickup: pickupView(latest.get(o.id)) } : o));
  } catch { return orders; }
}

const ORDER_COLS = "id, seller_id, status, shipping_type, label_status, label_shipment_id, label_provider, carrier, usps_accepted_at";

export async function schedulePickup(env, now, { orderId, userId, date, phone, instructions }, { fetchImpl } = {}) {
  const provider = getShipProvider(env, { fetchImpl });
  if (!provider) return { ok: false, status: 404, error: "Pickups aren't turned on yet." };
  const o = await env.DB.prepare(`SELECT ${ORDER_COLS} FROM orders WHERE id = ?`).bind(orderId).first();
  if (!o) return { ok: false, status: 404, error: "Order not found" };
  if (o.seller_id !== userId) return { ok: false, status: 403, error: "Only the seller can book a pickup" };
  if (o.shipping_type === "pickup") return { ok: false, status: 409, error: "This is a local pickup order." };
  if (o.status !== "pending" || o.usps_accepted_at) return { ok: false, status: 409, error: "A pickup can only be booked before the package ships." };
  if (o.label_status !== "purchased" || !o.label_shipment_id || o.label_provider !== "easypost" || String(o.carrier || "").toUpperCase() !== "USPS") {
    return { ok: false, status: 409, error: "Get the shipping label first. A pickup goes with a Lot-ly USPS label." };
  }
  const day = String(date || "");
  if (!pickupDates(now).includes(day)) return { ok: false, status: 400, error: "Choose one of the pickup days shown." };
  const tel = cleanPhone(phone);
  if (!tel) return { ok: false, status: 400, error: "Enter a 10-digit phone number the driver can call." };
  const note = cleanNote(instructions);

  const seller = await env.DB.prepare(`SELECT name, ${SHIP_FROM_SELECT} FROM users WHERE id = ?`).bind(userId).first();
  const f = shipFromOf(seller);
  if (!f || !f.line1 || !f.city || !f.state || !f.zip) return { ok: false, status: 409, error: "Add your ship-from street address (Settings, Shipping) so USPS knows where to come." };
  const address = { name: f.name || (seller && seller.name) || "", line1: f.line1, line2: f.line2, city: f.city, state: f.state, zip: f.zip, country: "US", phone: tel };

  // One request at a time per order. A stuck "scheduling" row from a crashed request frees itself.
  await env.DB.prepare("UPDATE order_pickups SET status = 'failed', error = 'Timed out', updated_at = ? WHERE order_id = ? AND status = 'scheduling' AND updated_at <= ?")
    .bind(now, orderId, now - PICKUP_LOCK_SEC).run();
  const id = newId();
  try {
    await env.DB.prepare("INSERT INTO order_pickups (id, order_id, seller_id, status, pickup_date, instructions, created_at, updated_at) VALUES (?, ?, ?, 'scheduling', ?, ?, ?, ?)")
      .bind(id, orderId, userId, day, note || null, now, now).run();
  } catch { return { ok: false, status: 409, error: "A pickup is already booked or being booked for this order." }; }
  const fail = async (message, status = 502, providerId = null) => {
    await env.DB.prepare("UPDATE order_pickups SET status = 'failed', error = ?, provider_pickup_id = COALESCE(?, provider_pickup_id), updated_at = ? WHERE id = ?")
      .bind(String(message).slice(0, 300), providerId, now, id).run();
    return { ok: false, status, error: String(message).slice(0, 300) };
  };

  try {
    const made = await provider.createPickup({ shipment_id: o.label_shipment_id, address, date: day, instructions: note, reference: `${orderId}:${id}` });
    if (!made.ok) return await fail(made.error || "USPS has no pickup available for that day", 409, made.pickup_id || null);
    const usps = made.rates.filter((r) => r.carrier === "USPS");
    const free = usps.find((r) => r.cents === 0);
    if (!free) return await fail(usps.length ? "USPS would charge for a pickup on that day, so we didn't book it. Drop the package off instead." : "USPS has no pickup available for that day", 409, made.pickup_id);
    const bought = await provider.buyPickup({ pickup_id: made.pickup_id, carrier: free.carrier, service: free.service });
    if (!bought.ok) return await fail(bought.error || "The pickup could not be booked", 502, made.pickup_id);
    await env.DB.prepare("UPDATE order_pickups SET status = 'scheduled', provider_pickup_id = ?, confirmation = ?, service = ?, cost_cents = 0, error = NULL, updated_at = ? WHERE id = ?")
      .bind(made.pickup_id, bought.confirmation, free.service, now, id).run();
    const row = await env.DB.prepare("SELECT status, pickup_date, confirmation, instructions, error FROM order_pickups WHERE id = ?").bind(id).first();
    return { ok: true, pickup: pickupView(row) };
  } catch {
    return await fail("Something went wrong booking the pickup. Try again in a minute.");
  }
}

export async function cancelPickup(env, now, { orderId, userId }, { fetchImpl } = {}) {
  const provider = getShipProvider(env, { fetchImpl });
  if (!provider) return { ok: false, status: 404, error: "Pickups aren't turned on yet." };
  const r = await env.DB.prepare("SELECT id, seller_id, provider_pickup_id FROM order_pickups WHERE order_id = ? AND status = 'scheduled'").bind(orderId).first();
  if (!r) return { ok: false, status: 404, error: "There is no pickup to cancel." };
  if (userId && r.seller_id !== userId) return { ok: false, status: 403, error: "Only the seller can cancel a pickup" };
  const c = r.provider_pickup_id ? await provider.cancelPickup(r.provider_pickup_id) : { ok: true };
  if (!c.ok) return { ok: false, status: 502, error: c.error || "The carrier could not cancel the pickup. Try again in a minute." };
  await env.DB.prepare("UPDATE order_pickups SET status = 'canceled', canceled_at = ?, updated_at = ? WHERE id = ? AND status = 'scheduled'").bind(now, now, r.id).run();
  return { ok: true, pickup: { status: "canceled", date: null, confirmation: null, instructions: null, error: null } };
}

/** Called when a label is voided or an order is cancelled: cancel any booked pickup, quietly. */
export async function cancelPickupQuiet(env, now, orderId, opts = {}) {
  try { return await cancelPickup(env, now, { orderId, userId: null }, opts); } catch { return { ok: false }; }
}

export async function handlePickupRoutes({ path, request, env, now, userIdFromRequest, json, rateAllow, fetchImpl }) {
  if (path === "/api/shipping/pickup-dates" && request.method === "GET") {
    if (!shipLabelsEnabled(env)) return json({ enabled: false, dates: [] });
    return json({ enabled: true, dates: pickupDates(now), time_zone: PICKUP_TZ });
  }
  const m = path.match(/^\/api\/orders\/([^/]+)\/usps-pickup(\/cancel)?$/);
  if (!m || request.method !== "POST") return null;
  const userId = await userIdFromRequest();
  if (!userId) return json({ error: "Sign in" }, 401);
  if (!shipLabelsEnabled(env)) return json({ enabled: false, error: "Pickups aren't turned on yet." }, 404);
  if (rateAllow && !(await rateAllow(env, `pickup:${userId}`, 12, 3600, now))) return json({ error: "Too many pickup requests. Try again later." }, 429);
  if (m[2]) {
    const r = await cancelPickup(env, now, { orderId: m[1], userId }, { fetchImpl });
    return r.ok ? json({ ok: true, pickup: r.pickup }) : json({ error: r.error }, r.status);
  }
  const body = await request.json().catch(() => ({}));
  const r = await schedulePickup(env, now, { orderId: m[1], userId, date: body && body.date, phone: body && body.phone, instructions: body && body.instructions }, { fetchImpl });
  return r.ok ? json({ ok: true, pickup: r.pickup }, 201) : json({ error: r.error }, r.status);
}
