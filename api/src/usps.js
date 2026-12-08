/**
 * USPS APIs v3 integration (tracking + OAuth). Endpoints are taken from the
 * official docs and the USPS/api-examples README — do not invent paths.
 *
 * OAuth (client credentials):
 *   POST https://apis.usps.com/oauth2/v3/token
 * Tracking v3 detail (single package):
 *   GET  https://apis.usps.com/tracking/v3/tracking/{Tracking Number}?expand=DETAIL
 * Tracking 3.2 (documented batch path; GET with a JSON array body):
 *   GET  https://apis.usps.com/tracking/v3r2/tracking/
 *
 * TEM: swap the host for https://apis-tem.usps.com (USPS_API_BASE).
 *
 * When USPS_ENABLED is not true, or USPS_CLIENT_ID / USPS_CLIENT_SECRET are
 * missing, every function degrades to a no-op so manual tracking keeps working.
 */
import { isUspsCarrier } from "./shipping.js";

export const USPS_PROD_BASE = "https://apis.usps.com";
export const USPS_TEM_BASE = "https://apis-tem.usps.com";
export const USPS_OAUTH_PATH = "/oauth2/v3/token";
export const USPS_TRACK_V3_PATH = "/tracking/v3/tracking";
export const USPS_TRACK_V3R2_PATH = "/tracking/v3r2/tracking/";

export const TOKEN_CACHE_KEY = "usps_oauth_token";
export const TOKEN_REFRESH_SKEW_SEC = 60;
export const POLL_BATCH = 15;
export const BACKOFF_MIN_SEC = 60;
export const BACKOFF_MAX_SEC = 6 * 3600;

export function uspsApiBase(env) {
  const raw = env && env.USPS_API_BASE;
  if (raw && String(raw).trim()) return String(raw).trim().replace(/\/$/, "");
  return USPS_PROD_BASE;
}

export function uspsEnabled(env) {
  if (!env) return false;
  const flag = String(env.USPS_ENABLED || "").toLowerCase().trim();
  if (flag !== "true" && flag !== "1" && flag !== "yes") return false;
  return !!(env.USPS_CLIENT_ID && env.USPS_CLIENT_SECRET);
}

export function oauthTokenUrl(base) {
  return `${base || USPS_PROD_BASE}${USPS_OAUTH_PATH}`;
}

export function trackingDetailUrl(base, trackingNumber) {
  return `${base || USPS_PROD_BASE}${USPS_TRACK_V3_PATH}/${encodeURIComponent(trackingNumber)}?expand=DETAIL`;
}

export function trackingV3r2Url(base) {
  return `${base || USPS_PROD_BASE}${USPS_TRACK_V3R2_PATH}`;
}

const truthy = (v) => v === true || v === "true" || v === "1";

/**
 * Map a USPS statusCategory / status / event text onto a Lot-ly order status.
 * accepted or in transit → shipped
 * out for delivery or delivered → delivered (starts the buyer-confirm window)
 * exception or return-to-sender → flag the order (status is not downgraded)
 */
export function mapUspsCategory(statusCategory, status, extraText) {
  const cat = String(statusCategory || "").toLowerCase().replace(/[_-]+/g, " ").trim();
  const statusText = String(status || "").toLowerCase();
  const blob = [cat, statusText, extraText || ""].join(" ");

  if (/return to sender|returned to sender|returning to sender|returning to the sender/.test(blob) || (/\breturn\b/.test(cat) && /sender|undeliverable/.test(blob))) {
    return { kind: "return_to_sender", orderStatus: null, flag: "return_to_sender" };
  }
  if (/\bexception\b|\bundeliverable\b|\balert\b/.test(cat) || /\bexception\b|\bundeliverable\b/.test(blob)) {
    return { kind: "exception", orderStatus: null, flag: "exception" };
  }
  if (cat === "delivered" || /\bdelivered\b/.test(cat) || (/\bdelivered\b/.test(statusText) && !/not delivered|undeliverable/.test(statusText))) {
    return { kind: "delivered", orderStatus: "delivered", flag: null };
  }
  if (cat.includes("out for delivery") || /out for delivery/.test(blob)) {
    return { kind: "out_for_delivery", orderStatus: "delivered", flag: null };
  }
  if (cat.includes("accepted") || /usps in possession|acceptance|accepted at/.test(blob)) {
    return { kind: "accepted", orderStatus: "shipped", flag: null };
  }
  if (cat.includes("in transit") || cat === "intransit" || /in transit|arrived at|departed/.test(blob)) {
    return { kind: "in_transit", orderStatus: "shipped", flag: null };
  }
  return { kind: "other", orderStatus: null, flag: null };
}

export function eventUniqueKey(event, trackingNumber) {
  const ev = event || {};
  return [trackingNumber || "", ev.eventCode || "", ev.eventTimestamp || "", ev.eventZIP || ev.eventZip || "", ev.eventType || ""].join("|");
}

export function parseEventTimestamp(raw) {
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

export function normalizeTrackingResponse(payload, trackingNumber) {
  const body = payload && payload.TrackResults && payload.TrackInfo ? payload.TrackInfo : payload;
  const number = (body && (body.trackingNumber || body.tracking_number)) || trackingNumber;
  const events = (body && (body.trackingEvents || body.TrackingEvents)) || [];
  const list = Array.isArray(events) ? events : [events].filter(Boolean);
  const category = body && (body.statusCategory || body.status_category);
  const status = body && body.status;
  const extra = list.map((e) => e.eventType || "").join(" ");
  const mapped = mapUspsCategory(category, status, extra);
  return {
    trackingNumber: number,
    status: status || null,
    statusCategory: category || null,
    statusSummary: (body && (body.statusSummary || body.status_summary)) || null,
    mailClass: (body && body.mailClass) || null,
    destinationCity: (body && body.destinationCity) || null,
    destinationState: (body && body.destinationState) || null,
    destinationZIP: (body && (body.destinationZIP || body.destinationZip)) || null,
    events: list.map((ev) => ({
      eventType: ev.eventType || ev.event_type || null,
      eventCode: ev.eventCode || ev.event_code || null,
      eventTimestamp: ev.eventTimestamp || ev.event_timestamp || null,
      eventAt: parseEventTimestamp(ev.eventTimestamp || ev.event_timestamp),
      eventCity: ev.eventCity || ev.event_city || null,
      eventState: ev.eventState || ev.event_state || null,
      eventZIP: ev.eventZIP || ev.eventZip || ev.event_zip || null,
      eventCountry: ev.eventCountry || ev.event_country || null,
      unique_key: eventUniqueKey(ev, number),
      raw: ev,
    })),
    mapped,
    raw: payload,
  };
}

async function readCache(env, key, now) {
  if (!env || !env.DB) return null;
  try {
    const row = await env.DB.prepare("SELECT value, expires_at FROM app_cache WHERE key = ?").bind(key).first();
    if (!row) return null;
    const ts = now || Math.floor(Date.now() / 1000);
    if (row.expires_at && row.expires_at <= ts) return null;
    return row.value;
  } catch {
    return null;
  }
}

async function writeCache(env, key, value, expiresAt) {
  if (!env || !env.DB) return;
  await env.DB.prepare(
    "INSERT INTO app_cache (key, value, expires_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at"
  ).bind(key, value, expiresAt).run();
}

async function clearCache(env, key) {
  if (!env || !env.DB) return;
  try { await env.DB.prepare("DELETE FROM app_cache WHERE key = ?").bind(key).run(); } catch { /* ignore */ }
}

/**
 * Cached OAuth2 client-credentials token. Official request body:
 * { client_id, client_secret, grant_type: "client_credentials" }
 */
export async function getAccessToken(env, { fetchImpl, now } = {}) {
  if (!uspsEnabled(env)) return null;
  const ts = now || Math.floor(Date.now() / 1000);
  const cached = await readCache(env, TOKEN_CACHE_KEY, ts);
  if (cached) {
    try {
      const parsed = JSON.parse(cached);
      if (parsed && parsed.access_token && parsed.expires_at && parsed.expires_at - TOKEN_REFRESH_SKEW_SEC > ts) {
        return parsed.access_token;
      }
    } catch { /* refresh */ }
  }
  const doFetch = fetchImpl || fetch;
  const res = await doFetch(oauthTokenUrl(uspsApiBase(env)), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: env.USPS_CLIENT_ID,
      client_secret: env.USPS_CLIENT_SECRET,
      grant_type: "client_credentials",
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    const msg = (body && (body.error_description || body.error || body.message)) || `HTTP ${res.status}`;
    throw new Error("USPS OAuth failed: " + msg);
  }
  const expiresIn = parseInt(body.expires_in, 10) || 3600;
  const record = { access_token: body.access_token, token_type: body.token_type || "Bearer", expires_at: ts + expiresIn };
  await writeCache(env, TOKEN_CACHE_KEY, JSON.stringify(record), record.expires_at);
  return record.access_token;
}

export async function fetchTrackingDetail(env, trackingNumber, { fetchImpl, token, now } = {}) {
  if (!uspsEnabled(env)) return { disabled: true };
  const doFetch = fetchImpl || fetch;
  const bearer = token || await getAccessToken(env, { fetchImpl: doFetch, now });
  const url = trackingDetailUrl(uspsApiBase(env), trackingNumber);
  const res = await doFetch(url, { method: "GET", headers: { Authorization: "Bearer " + bearer, Accept: "application/json" } });
  const payload = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, headers: res.headers, payload, normalized: res.ok ? normalizeTrackingResponse(payload, trackingNumber) : null };
}

function nextPollDelay(mapped, backoffSec) {
  if (mapped.kind === "delivered") return null; // stop
  if (mapped.flag) return Math.min(Math.max(backoffSec || BACKOFF_MIN_SEC, 30 * 60), BACKOFF_MAX_SEC);
  if (mapped.kind === "accepted") return 15 * 60;
  if (mapped.kind === "in_transit" || mapped.kind === "out_for_delivery") return 30 * 60;
  return 20 * 60;
}

function parseRetryAfter(headers, fallback) {
  if (!headers || typeof headers.get !== "function") return fallback;
  const raw = headers.get("Retry-After") || headers.get("retry-after");
  if (!raw) return fallback;
  const sec = parseInt(raw, 10);
  if (Number.isFinite(sec) && sec > 0) return Math.min(sec, BACKOFF_MAX_SEC);
  const when = Date.parse(raw);
  if (Number.isFinite(when)) return Math.min(Math.max(0, Math.ceil((when - Date.now()) / 1000)), BACKOFF_MAX_SEC);
  return fallback;
}

export async function storeTrackingEvents(env, order, normalized, now) {
  const created = now || Math.floor(Date.now() / 1000);
  let inserted = 0;
  for (const ev of normalized.events || []) {
    try {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO shipment_events
          (id, order_id, tracking_number, event_code, event_type, event_at, city, state, zip, country, status, status_category, unique_key, raw_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        crypto.randomUUID(),
        order.id,
        normalized.trackingNumber || order.tracking_number,
        ev.eventCode,
        ev.eventType,
        ev.eventAt,
        ev.eventCity,
        ev.eventState,
        ev.eventZIP,
        ev.eventCountry,
        normalized.status,
        normalized.statusCategory,
        ev.unique_key,
        JSON.stringify(ev.raw || ev),
        created
      ).run();
      inserted++;
    } catch { /* unique or missing table during tests */ }
  }
  return inserted;
}

export async function loadShipmentEvents(env, orderIds) {
  const ids = (orderIds || []).filter(Boolean);
  if (!ids.length || !env || !env.DB) return {};
  try {
    const ph = ids.map(() => "?").join(",");
    const { results } = await env.DB.prepare(
      `SELECT order_id, event_code, event_type, event_at, city, state, zip, country, status, status_category, tracking_number
       FROM shipment_events WHERE order_id IN (${ph}) ORDER BY COALESCE(event_at, created_at) ASC`
    ).bind(...ids).all();
    const map = {};
    for (const row of results || []) {
      (map[row.order_id] || (map[row.order_id] = [])).push(row);
    }
    return map;
  } catch {
    return {};
  }
}

export async function applyMappedStatus(env, order, mapped, normalized, now, hooks) {
  const updates = [
    "usps_status = ?",
    "usps_status_category = ?",
    "usps_last_poll_at = ?",
    "usps_backoff_sec = 0",
  ];
  const binds = [normalized.status, normalized.statusCategory, now];
  if (mapped.kind === "accepted" || (mapped.orderStatus === "shipped" && !order.usps_accepted_at)) {
    updates.push("usps_accepted_at = COALESCE(usps_accepted_at, ?)");
    binds.push(now);
  }
  if (mapped.flag) {
    updates.push("usps_flagged_at = COALESCE(usps_flagged_at, ?)");
    updates.push("usps_flag_reason = COALESCE(usps_flag_reason, ?)");
    binds.push(now, mapped.flag);
  }
  const delay = nextPollDelay(mapped, 0);
  if (delay == null) {
    updates.push("usps_next_poll_at = NULL");
  } else {
    updates.push("usps_next_poll_at = ?");
    binds.push(now + delay);
  }

  // Never downgrade a confirmed / refunded / picked-up order.
  const locked = ["confirmed", "refunded", "picked_up"].includes(order.status);
  if (!locked && mapped.orderStatus === "shipped" && order.status === "pending") {
    updates.push("status = 'shipped'");
    updates.push("shipped_at = COALESCE(shipped_at, ?)");
    updates.push("updated_at = ?");
    binds.push(now, now);
  }
  let deliveredNow = false;
  if (!locked && mapped.orderStatus === "delivered" && (order.status === "shipped" || order.status === "pending")) {
    updates.push("status = 'delivered'");
    updates.push("delivered_at = COALESCE(delivered_at, ?)");
    updates.push("shipped_at = COALESCE(shipped_at, ?)");
    updates.push("updated_at = ?");
    binds.push(now, now, now);
    deliveredNow = order.status !== "delivered";
  }
  binds.push(order.id);
  await env.DB.prepare(`UPDATE orders SET ${updates.join(", ")} WHERE id = ?`).bind(...binds).run();

  if (deliveredNow && hooks && hooks.onDelivered) await hooks.onDelivered(order, normalized);
  if (mapped.flag && !order.usps_flagged_at && hooks && hooks.onFlagged) await hooks.onFlagged(order, mapped, normalized);
  return { deliveredNow, flag: mapped.flag || null, kind: mapped.kind };
}

async function markBackoff(env, order, now, seconds) {
  const wait = Math.min(Math.max(seconds, BACKOFF_MIN_SEC), BACKOFF_MAX_SEC);
  try {
    await env.DB.prepare(
      "UPDATE orders SET usps_last_poll_at = ?, usps_next_poll_at = ?, usps_backoff_sec = ? WHERE id = ?"
    ).bind(now, now + wait, wait, order.id).run();
  } catch { /* ignore */ }
}

/**
 * Poll active USPS shipments. Rate-aware: limited batch, Retry-After / exponential backoff on 429 and 5xx.
 */
export async function pollUspsShipments(env, now, { fetchImpl, hooks, limit } = {}) {
  if (!uspsEnabled(env)) return { skipped: true, reason: "disabled" };
  const ts = now || Math.floor(Date.now() / 1000);
  let rows = [];
  try {
    const q = await env.DB.prepare(`
      SELECT id, buyer_id, seller_id, lot_id, status, carrier, tracking_number,
             usps_status, usps_status_category, usps_next_poll_at, usps_backoff_sec,
             usps_accepted_at, usps_flagged_at, shipped_at, delivered_at, confirmed_at
      FROM orders
      WHERE tracking_number IS NOT NULL AND tracking_number != ''
        AND LOWER(COALESCE(carrier, '')) = 'usps'
        AND status IN ('pending', 'shipped', 'delivered')
        AND confirmed_at IS NULL
        AND (usps_next_poll_at IS NULL OR usps_next_poll_at <= ?)
        AND (delivered_at IS NULL OR delivered_at >= ?)
      ORDER BY COALESCE(usps_next_poll_at, 0) ASC
      LIMIT ?
    `).bind(ts, ts - 14 * 86400, limit || POLL_BATCH).all();
    rows = q.results || [];
  } catch (err) {
    return { skipped: true, reason: err.message };
  }

  const out = { skipped: false, polled: 0, delivered: 0, flagged: 0, errors: [] };
  if (!rows.length) return out;

  let token;
  try {
    token = await getAccessToken(env, { fetchImpl, now: ts });
  } catch (err) {
    out.errors.push(err.message);
    return out;
  }

  let backoffAll = null;
  for (const order of rows) {
    if (backoffAll) {
      await markBackoff(env, order, ts, backoffAll);
      continue;
    }
    out.polled++;
    try {
      const result = await fetchTrackingDetail(env, order.tracking_number, { fetchImpl, token, now: ts });
      if (result.status === 401) {
        await clearCache(env, TOKEN_CACHE_KEY);
        token = await getAccessToken(env, { fetchImpl, now: ts });
        const retry = await fetchTrackingDetail(env, order.tracking_number, { fetchImpl, token, now: ts });
        Object.assign(result, retry);
      }
      if (result.status === 429 || (result.status && result.status >= 500)) {
        const wait = parseRetryAfter(result.headers, Math.min(((order.usps_backoff_sec || BACKOFF_MIN_SEC) * 2) || BACKOFF_MIN_SEC * 2, BACKOFF_MAX_SEC));
        await markBackoff(env, order, ts, wait);
        if (result.status === 429) backoffAll = wait;
        continue;
      }
      if (!result.ok || !result.normalized) {
        await markBackoff(env, order, ts, Math.min(((order.usps_backoff_sec || BACKOFF_MIN_SEC) * 2), BACKOFF_MAX_SEC));
        out.errors.push(`${order.id}: HTTP ${result.status}`);
        continue;
      }
      await storeTrackingEvents(env, order, result.normalized, ts);
      const applied = await applyMappedStatus(env, order, result.normalized.mapped, result.normalized, ts, hooks);
      if (applied.deliveredNow) out.delivered++;
      if (applied.flag) out.flagged++;
    } catch (err) {
      out.errors.push(`${order.id}: ${err.message}`);
      await markBackoff(env, order, ts, Math.min(((order.usps_backoff_sec || BACKOFF_MIN_SEC) * 2), BACKOFF_MAX_SEC));
    }
  }
  return out;
}

export { truthy, isUspsCarrier };
