// Transactional email via Resend: tokens, templates, sending, notification emails, unsubscribe signing.
// Secrets (RESEND_API_KEY, EMAIL_LINK_SECRET) come from the Worker environment and are never logged.

import {
  parseStoredPrefs, channelEnabled, inQuietHours, nextQuietEnd,
  DIGEST_TYPES, isLockedType,
} from "../../shared/notify-prefs.js";

export const EMAIL_TYPE_LABELS = {
  item_sold: "Your item sells",
  offer_received: "You receive an offer",
  offer_countered: "An offer is countered",
  offer_accepted: "An offer is accepted",
  order_shipped: "Your order ships",
  checkout_needed: "You need to complete checkout",
  claim_opened: "A claim is opened on an order",
  claim_updated: "A claim is updated",
  claim_resolved: "A claim is resolved",
  auction_won: "You win an auction",
  auction_outbid: "You're outbid",
  auction_winning: "You're winning an auction",
  auction_ending_soon: "An auction you're in ends in about an hour",
  auction_lost: "An auction you bid on ends",
  new_message: "You get a new message (max 1 email per conversation per hour)",
  late_shipment: "A shipment is running late (sellers)",
  return_requested: "A buyer requests a return",
  return_accepted: "A return is accepted",
  return_declined: "A return is declined",
  return_shipped: "A return is on the way",
  return_received: "A returned item is received",
  return_refunded: "A return is refunded",
  return_escalated: "A return is escalated",
  order_picked_up: "An order is marked picked up",
  order_confirmed: "An order is confirmed and your payout is released (sellers)",
  order_cancelled: "An order is cancelled",
  order_cancel_requested: "A buyer asks to cancel an order",
  order_cancel_declined: "A cancellation request is declined",
  saved_search_match: "New listings match a saved search (at most one digest email a day)",
  price_drop: "A watched item drops in price",
  followed_seller_listing: "A seller you follow lists something new (included in the daily digest, at most one email a day)",
  tips_updates: "Tips and updates: a short welcome series with ideas to get started (at most 3 emails)",
};

export const RESET_TTL = 3600;
export const VERIFY_TTL = 3 * 86400;
const DAILY_CAP = 25;
const MESSAGE_THROTTLE = 3600;

const enc = new TextEncoder();
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const sha256hex = async (s) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
export const randomToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)));
const hmacHex = async (secret, msg) => {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(msg)));
};
const safeEq = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const siteUrl = (env) => String(env.SITE_URL || "https://lot-ly.com").replace(/\/+$/, "");
const apiUrl = (env) => String(env.API_URL || "https://lot-ly.com").replace(/\/+$/, "");
const fromAddr = (env) => env.EMAIL_FROM || "Lot-ly <no-reply@lot-ly.com>";

// Never email demo/placeholder/QA addresses.
export const undeliverableEmail = (email) => {
  const e = String(email || "").toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return true;
  const domain = e.split("@")[1];
  return /(^|\.)test$/.test(domain) || /(^|\.)invalid$/.test(domain) || /(^|\.)example$/.test(domain) ||
    ["example.com", "example.org", "example.net", "lot-ly.test"].includes(domain);
};

/** Reserved `.test` addresses (QA/CI accounts) never reach a mail provider, so we do not log them either. */
export const isReservedTestEmail = (email) => {
  const domain = String(email || "").toLowerCase().split("@")[1] || "";
  return /(^|\.)test$/.test(domain);
};

// ---- background task tracking (so sends run via ctx.waitUntil without delaying API responses) ----
const pending = [];
export const track = (promise) => {
  pending.push(Promise.resolve(promise).catch((e) => console.error("email task failed:", e && e.message ? e.message : "error")));
};
export const drain = (ctx) => {
  if (!pending.length || !ctx || !ctx.waitUntil) return;
  ctx.waitUntil(Promise.allSettled(pending.splice(0)));
};

// ---- rate limiting (fixed window). Returns true when the call is ALLOWED. ----
export const rateAllow = async (env, key, limit, windowSecs, now) => {
  try {
    const row = await env.DB.prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN window_start <= ? THEN 1 ELSE count + 1 END,
         window_start = CASE WHEN window_start <= ? THEN ? ELSE window_start END
       RETURNING count`
    ).bind(key, now, now - windowSecs, now - windowSecs, now).first();
    return !!row && row.count <= limit;
  } catch (_e) {
    return true;
  }
};

// Password-reset request limits: per IP 10/hour, per email 3/hour and 10/day. Returns true when the request may
// send. The caller answers every request with the same body, so a limit never reveals whether an account exists.
// The email counters only move when the IP is still under its limit, so one noisy address cannot burn a victim's quota.
export const FORGOT_LIMITS = { ip: [10, 3600], emailHour: [3, 3600], emailDay: [10, 86400] };
export const forgotAllowed = async (env, ip, email, now) => {
  const e = String(email || "").trim().toLowerCase();
  if (!(await rateAllow(env, `forgot:ip:${ip}`, FORGOT_LIMITS.ip[0], FORGOT_LIMITS.ip[1], now))) return false;
  const hour = await rateAllow(env, `forgot:email:${e}`, FORGOT_LIMITS.emailHour[0], FORGOT_LIMITS.emailHour[1], now);
  const day = await rateAllow(env, `forgot:emailday:${e}`, FORGOT_LIMITS.emailDay[0], FORGOT_LIMITS.emailDay[1], now);
  return hour && day;
};

// True when the key is already at/over the limit (does not increment).
export const rateBlocked = async (env, key, limit, windowSecs, now) => {
  try {
    const row = await env.DB.prepare("SELECT window_start, count FROM rate_limits WHERE key = ?").bind(key).first();
    if (!row) return false;
    if (row.window_start <= now - windowSecs) return false;
    return row.count >= limit;
  } catch (_e) {
    return false;
  }
};

// Increment a failure/attempt counter; returns the new count in the current window.
export const rateIncr = async (env, key, windowSecs, now) => {
  try {
    const row = await env.DB.prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?, ?, 1)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN window_start <= ? THEN 1 ELSE count + 1 END,
         window_start = CASE WHEN window_start <= ? THEN ? ELSE window_start END
       RETURNING count`
    ).bind(key, now, now - windowSecs, now - windowSecs, now).first();
    return row ? row.count : 1;
  } catch (_e) {
    return 0;
  }
};

export const rateClear = async (env, key) => {
  try { await env.DB.prepare("DELETE FROM rate_limits WHERE key = ?").bind(key).run(); } catch (_e) { /* ignore */ }
};

// ---- templates ----
export const renderEmail = (env, { preheader, heading, lines = [], cta, note, unsubUrl, settingsUrl }) => {
  const paras = lines.filter(Boolean).map((l) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.55;color:#22180F">${esc(l)}</p>`).join("");
  const button = cta ? `<p style="margin:22px 0"><a href="${esc(cta.url)}" style="background:#9E3B12;color:#FFF8F2;text-decoration:none;font-weight:700;font-size:15px;padding:12px 22px;border-radius:8px;display:inline-block">${esc(cta.label)}</a></p>
<p style="margin:0 0 14px;font-size:12px;color:#5C4A3A;word-break:break-all">Or paste this link into your browser:<br>${esc(cta.url)}</p>` : "";
  const noteHtml = note ? `<p style="margin:18px 0 0;font-size:13px;line-height:1.5;color:#5C4A3A">${esc(note)}</p>` : "";
  const footerLinks = unsubUrl
    ? `<p style="margin:0;font-size:12px;color:#5C4A3A">You get this because of your Lot-ly email settings. <a href="${esc(settingsUrl)}" style="color:#8B3410">Manage email settings</a> · <a href="${esc(unsubUrl)}" style="color:#8B3410">Unsubscribe</a></p>`
    : `<p style="margin:0;font-size:12px;color:#5C4A3A">This is a one-off account email from Lot-ly, so it has no unsubscribe link.</p>`;
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#F3E6D4">
<span style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader || heading)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F3E6D4;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#FBF6EE;border-radius:12px;border:1px solid #E0CDB6">
<tr><td style="background:#2A1C12;padding:20px 28px 16px;border-radius:12px 12px 0 0">
  <div style="font-family:Palatino,Georgia,serif;font-size:26px;font-weight:700;letter-spacing:-0.5px;color:#F8F0E4">Lot-ly</div>
  <div style="font-family:Palatino,Georgia,serif;font-size:13px;letter-spacing:0.12em;color:#F4D7B0;margin-top:4px">YOUR NEIGHBORHOOD MARKET, ONLINE.</div>
</td></tr>
<tr><td style="padding:24px 28px 8px;font-family:Segoe UI,system-ui,sans-serif;color:#22180F">
<h1 style="margin:0 0 14px;font-family:Palatino,Georgia,serif;font-size:22px;line-height:1.3;color:#22180F">${esc(heading)}</h1>
${paras}${button}${noteHtml}
</td></tr>
<tr><td style="padding:8px 28px 24px;font-family:Segoe UI,system-ui,sans-serif">${footerLinks}</td></tr>
</table></td></tr></table></body></html>`;
  const text = [heading, "", ...lines.filter(Boolean), ...(cta ? ["", `${cta.label}: ${cta.url}`] : []), ...(note ? ["", note] : []), "",
    "--", "Lot-ly", ...(unsubUrl ? [`Email settings: ${settingsUrl}`, `Unsubscribe: ${unsubUrl}`] : ["One-off account email; no unsubscribe link."])].join("\n");
  return { html, text };
};

// ---- Resend ----
export const sendViaResend = async (env, { to, subject, html, text, headers, idempotencyKey }) => {
  if (!env.RESEND_API_KEY) return { ok: false, error: "no_api_key" };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 10000);
  try {
    const h = { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" };
    if (idempotencyKey) h["Idempotency-Key"] = String(idempotencyKey).slice(0, 250);
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: h, signal: ctl.signal,
      body: JSON.stringify({ from: fromAddr(env), to: [to], subject, html, text, ...(headers ? { headers } : {}) }),
    });
    let data = null;
    try { data = await res.json(); } catch (_e) { data = null; }
    if (res.ok && data && data.id) return { ok: true, id: data.id };
    return { ok: false, error: `${res.status} ${(data && (data.name || data.message)) || "error"}`.slice(0, 200) };
  } catch (e) {
    return { ok: false, error: (e && e.name === "AbortError" ? "timeout" : "network_error") };
  } finally {
    clearTimeout(timer);
  }
};

const logRow = async (env, now, row) => {
  await env.DB.prepare(
    "INSERT INTO email_log (id, user_id, type, thread_key, to_domain, status, provider_id, error, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(row.id, row.userId || null, row.type, row.threadKey || null, row.domain || null, row.status, row.providerId || null, row.error || null, now).run();
};
const logUpdate = (env, id, status, providerId, error) =>
  env.DB.prepare("UPDATE email_log SET status = ?, provider_id = ?, error = ? WHERE id = ?").bind(status, providerId || null, error ? String(error).slice(0, 200) : null, id).run();

// ---- unsubscribe links (HMAC signed; no login needed) ----
export const unsubSig = async (env, userId, scope) => env.EMAIL_LINK_SECRET ? hmacHex(env.EMAIL_LINK_SECRET, `unsub:${userId}:${scope}`) : null;
export const verifyUnsub = async (env, userId, scope, sig) => {
  const good = await unsubSig(env, userId, scope);
  return !!good && safeEq(good, String(sig || ""));
};
export const unsubLinks = async (env, userId, scope) => {
  const s = await unsubSig(env, userId, scope);
  if (!s) return null;
  const q = `u=${encodeURIComponent(userId)}&t=${encodeURIComponent(scope)}&s=${s}`;
  return { page: `${siteUrl(env)}/unsubscribe?${q}`, oneClick: `${apiUrl(env)}/api/email/unsubscribe?${q}` };
};

// ---- account emails: always sent (not subject to notification prefs) ----
const sendAccountEmail = async (env, now, user, type, build) => {
  const id = crypto.randomUUID();
  const domain = String(user.email).split("@")[1] || "";
  if (isReservedTestEmail(user.email)) return { skipped: true, reserved: true };   // QA .test domains: no email_log row at all
  if (user.is_demo || undeliverableEmail(user.email)) {
    await logRow(env, now, { id, userId: user.id, type, domain, status: "skipped", error: "undeliverable" });
    return { skipped: true };
  }
  await logRow(env, now, { id, userId: user.id, type, domain, status: "queued" });
  const msg = await build();
  const r = await sendViaResend(env, { to: user.email, subject: msg.subject, html: msg.html, text: msg.text, idempotencyKey: `acct-${id}` });
  if (r.ok) await logUpdate(env, id, "sent", r.id);
  else { await logUpdate(env, id, "failed", null, r.error); console.error(`email ${type} failed: ${r.error}`); }
  return r;
};

const issueToken = async (env, now, user, kind, ttl) => {
  // Invalidate older unused tokens of the same kind so only the newest link works.
  await env.DB.prepare("UPDATE auth_tokens SET used_at = ? WHERE user_id = ? AND kind = ? AND used_at IS NULL").bind(now, user.id, kind).run();
  const raw = randomToken();
  await env.DB.prepare("INSERT INTO auth_tokens (id, user_id, kind, token_hash, email, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), user.id, kind, await sha256hex(raw), user.email, now + ttl, now).run();
  return raw;
};

export const sendPasswordReset = async (env, now, user) => {
  const raw = await issueToken(env, now, user, "reset", RESET_TTL);
  return sendAccountEmail(env, now, user, "password_reset", async () => {
    const url = `${siteUrl(env)}/reset-password?token=${raw}`;
    const { html, text } = renderEmail(env, {
      preheader: "Reset your Lot-ly password", heading: "Reset your password",
      lines: [`Hi ${user.name || "there"},`, "We got a request to reset your Lot-ly password. This link works once and expires in 1 hour."],
      cta: { label: "Choose a new password", url }, note: "If you didn't ask for this, you can ignore this email. Your password stays the same.",
    });
    return { subject: "Reset your Lot-ly password", html, text };
  });
};

export const sendVerification = async (env, now, user) => {
  const raw = await issueToken(env, now, user, "verify", VERIFY_TTL);
  return sendAccountEmail(env, now, user, "verify_email", async () => {
    const url = `${siteUrl(env)}/verify-email?token=${raw}`;
    const { html, text } = renderEmail(env, {
      preheader: "Confirm your email for Lot-ly", heading: "Confirm your email",
      lines: [`Hi ${user.name || "there"},`, "Confirm this email address so we can send you offer, order, and message updates. The link expires in 3 days."],
      cta: { label: "Verify email", url }, note: "If you didn't create a Lot-ly account, you can ignore this email.",
    });
    return { subject: "Confirm your email for Lot-ly", html, text };
  });
};

// Consume a single-use token atomically. Returns the token row (user_id, email) or null.
export const consumeToken = async (env, now, kind, raw) => {
  if (!raw || typeof raw !== "string" || raw.length > 200) return null;
  const hash = await sha256hex(raw);
  const r = await env.DB.prepare("UPDATE auth_tokens SET used_at = ? WHERE token_hash = ? AND kind = ? AND used_at IS NULL AND expires_at > ?").bind(now, hash, kind, now).run();
  if (!r.meta || !r.meta.changes) return null;
  return env.DB.prepare("SELECT user_id, email FROM auth_tokens WHERE token_hash = ?").bind(hash).first();
};

// ---- notification emails (hooked from notify(); runs in the background) ----
export const emailPrefsFor = async (env, userId) => {
  const row = await env.DB.prepare("SELECT prefs, unsub_all FROM email_prefs WHERE user_id = ?").bind(userId).first();
  let prefs = {};
  try { prefs = row && row.prefs ? JSON.parse(row.prefs) : {}; } catch (_e) { prefs = {}; }
  const types = {};
  for (const t of Object.keys(EMAIL_TYPE_LABELS)) types[t] = prefs[t] !== false;
  return { types, unsub_all: !!(row && row.unsub_all) };
};


export const loadNotifyPrefs = async (env, userId) => {
  const row = await env.DB.prepare("SELECT prefs FROM notification_prefs WHERE user_id = ?").bind(userId).first();
  return parseStoredPrefs(row && row.prefs);
};

export const syncEmailPrefsFromMatrix = async (env, userId, now, parsed, unsubAll) => {
  const stored = {};
  for (const typ of Object.keys(EMAIL_TYPE_LABELS)) {
    if (isLockedType(typ)) continue;
    const ch = DIGEST_TYPES.has(typ) ? "email_digest" : "email_instant";
    if (!channelEnabled(parsed, typ, ch)) stored[typ] = false;
  }
  const cur = await emailPrefsFor(env, userId);
  // "Tips and updates" isn't part of the notification matrix, so keep the member's own choice when the matrix is saved.
  if (cur.types.tips_updates === false) stored.tips_updates = false;
  const flag = typeof unsubAll === "boolean" ? unsubAll : cur.unsub_all;
  await env.DB.prepare(
    "INSERT INTO email_prefs (user_id, prefs, unsub_all, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET prefs = excluded.prefs, unsub_all = excluded.unsub_all, updated_at = excluded.updated_at"
  ).bind(userId, JSON.stringify(stored), flag ? 1 : 0, now).run();
};

export const queueNotificationEmail = (env, now, rec) => {
  if (!rec || !EMAIL_TYPE_LABELS[rec.type]) return;
  // Digest-only types are emailed from cron, not per event.
  if (DIGEST_TYPES.has(rec.type)) return;
  track(deliverOrDefer(env, now, rec));
};

const deliverOrDefer = async (env, now, rec) => {
  const nprefs = await loadNotifyPrefs(env, rec.userId);
  if (!channelEnabled(nprefs, rec.type, "email_instant")) return;
  if (inQuietHours(now, nprefs.quiet_hours)) {
    const sendAfter = nextQuietEnd(now, nprefs.quiet_hours);
    try {
      await env.DB.prepare(
        "INSERT INTO email_outbox (id, user_id, type, payload, send_after, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(crypto.randomUUID(), rec.userId, rec.type, JSON.stringify(rec), sendAfter, now).run();
    } catch (_e) { /* outbox table may lag a migration; skip rather than email during quiet hours */ }
    return;
  }
  return deliverNotification(env, now, rec);
};

/** Send deferred instant emails whose quiet hours have ended. Cron only. */
export const flushEmailOutbox = async (env, now) => {
  let rows = [];
  try {
    const r = await env.DB.prepare(
      "SELECT id, user_id, type, payload, send_after FROM email_outbox WHERE send_after <= ? ORDER BY send_after, created_at LIMIT 40"
    ).bind(now).all();
    rows = r.results || [];
  } catch (_e) { return 0; }
  let sent = 0;
  for (const row of rows) {
    let rec;
    try { rec = JSON.parse(row.payload); } catch { rec = null; }
    await env.DB.prepare("DELETE FROM email_outbox WHERE id = ?").bind(row.id).run();
    if (!rec || !rec.userId) continue;
    const nprefs = await loadNotifyPrefs(env, rec.userId);
    if (!channelEnabled(nprefs, rec.type, "email_instant")) continue;
    if (inQuietHours(now, nprefs.quiet_hours)) {
      const sendAfter = nextQuietEnd(now, nprefs.quiet_hours);
      await env.DB.prepare(
        "INSERT INTO email_outbox (id, user_id, type, payload, send_after, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(crypto.randomUUID(), rec.userId, rec.type, JSON.stringify(rec), sendAfter, now).run();
      continue;
    }
    await deliverNotification(env, now, rec);
    sent += 1;
  }
  return sent;
};

export const SAVED_SEARCH_DIGEST_SECS = 86400;
/** Feature 48: waiting hits older than this are dropped (the listing is probably gone and the email would be stale). */
export const DIGEST_HIT_MAX_AGE = 3 * 86400;
const DIGEST_DONE_KEEP = 14 * 86400;
const DIGEST_BATCH = 300;

/** The digest runs from the per-minute cron, but only twice an hour, so it reads the waiting rows twice an hour and no more. */
export const digestPassDue = (now) => Math.floor(now / 60) % 30 === 3;

const hitMoney = (cents) => (Number.isFinite(Number(cents)) && Number(cents) > 0 ? ` · $${(Number(cents) / 100).toFixed(2)}` : "");

/** Pure: turns waiting saved-search hits and follower notices into the email's lines and first link. */
export const buildDigestContent = (hits, follows, site) => {
  const items = [];
  const seen = new Set();
  for (const h of hits || []) {
    if (seen.has("l:" + h.lot_id)) continue;
    seen.add("l:" + h.lot_id);
    items.push({ line: `${h.title || "A new listing"}${hitMoney(h.price_cents)} (matches “${h.search_name || "your search"}”)`, link: "/item/" + encodeURIComponent(h.lot_id), kind: "search" });
  }
  for (const f of follows || []) {
    const key = "l:" + (f.entity_id || f.link);
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ line: f.body || f.title || "There's something new on Lot-ly.", link: f.link || "", kind: "follow" });
  }
  const shown = items.slice(0, 10);
  const more = items.length - shown.length;
  const lines = shown.map((it) => it.line);
  if (more > 0) lines.push(`…and ${more} more on Lot-ly.`);
  const searchOnly = shown.length > 0 && shown.every((it) => it.kind === "search");
  const heading = shown.length === 1 && searchOnly ? "A new listing matches your saved search"
    : searchOnly ? `${items.length} new listings match your saved searches`
    : shown.length === 1 ? (follows && follows[0] && follows[0].title) || "Something new on Lot-ly"
    : "Today on Lot-ly";
  const first = shown[0] && shown[0].link ? (String(shown[0].link).startsWith("http") ? shown[0].link : `${site}${shown[0].link}`) : site;
  return { heading, lines, firstLink: first, count: items.length };
};

/**
 * Email at most one saved-search / followed-seller digest per user per day.
 * Saved-search matches come from saved_search_hits (only searches the member opted into), read through a partial index so the
 * cost follows what is waiting, not what happened in the last day. Follower notices still come from the notifications index.
 */
export const sendSavedSearchDigests = async (env, now, opts = {}) => {
  if (!opts.force && !digestPassDue(now)) return { skipped: true };
  const since = now - SAVED_SEARCH_DIGEST_SECS;
  // Stale first, so an old match is never emailed.
  await env.DB.prepare("DELETE FROM saved_search_hits WHERE emailed_at IS NULL AND created_at < ?").bind(now - DIGEST_HIT_MAX_AGE).run();
  const { results: hitRows } = await env.DB.prepare(
    `SELECT search_id, lot_id, user_id, search_name, title, price_cents, created_at FROM saved_search_hits
      WHERE emailed_at IS NULL ORDER BY created_at LIMIT ?`
  ).bind(DIGEST_BATCH).all();
  const { results: followRows } = await env.DB.prepare(
    `SELECT n.user_id, n.body, n.link, n.entity_id, n.created_at, n.title
     FROM notifications n WHERE n.type = 'followed_seller_listing' AND n.created_at > ?
     ORDER BY n.created_at DESC LIMIT ?`
  ).bind(since, DIGEST_BATCH).all();
  const byUser = new Map();
  const slot = (u) => { if (!byUser.has(u)) byUser.set(u, { hits: [], follows: [], maxHit: 0 }); return byUser.get(u); };
  for (const h of hitRows || []) { const e = slot(h.user_id); e.hits.push(h); e.maxHit = Math.max(e.maxHit, h.created_at); }
  for (const f of followRows || []) { const e = slot(f.user_id); if (e.follows.length < 8) e.follows.push(f); }
  const stats = { users: byUser.size, sent: 0, consumed: 0 };
  const consume = async (userId, e) => {
    if (!e.hits.length) return;
    await env.DB.prepare("UPDATE saved_search_hits SET emailed_at = ? WHERE user_id = ? AND emailed_at IS NULL AND created_at <= ?").bind(now, userId, e.maxHit).run();
    stats.consumed += e.hits.length;
  };
  for (const [userId, e] of byUser) {
    const already = await env.DB.prepare(
      `SELECT 1 AS ok FROM email_log
        WHERE user_id = ? AND type IN ('saved_search_match', 'saved_search_digest')
          AND status IN ('queued', 'sent') AND created_at > ? LIMIT 1`
    ).bind(userId, since).first();
    if (already) continue;                                                  // one a day: leave the rows for tomorrow's pass
    const user = await env.DB.prepare("SELECT id, email, name, is_demo, email_verified_at FROM users WHERE id = ?").bind(userId).first();
    if (!user || user.is_demo || !user.email_verified_at) { if (!user) await consume(userId, e); continue; }
    const prefs = await emailPrefsFor(env, user.id);
    const nprefs = await loadNotifyPrefs(env, user.id);
    const wantSearch = e.hits.length && !prefs.unsub_all && prefs.types.saved_search_match !== false && channelEnabled(nprefs, "saved_search_match", "email_digest");
    const wantFollow = e.follows.length && !prefs.unsub_all && prefs.types.followed_seller_listing !== false && channelEnabled(nprefs, "followed_seller_listing", "email_digest");
    if (!wantSearch && !wantFollow) { await consume(userId, e); continue; }   // the member said no: drop the rows, don't keep reading them
    if (undeliverableEmail(user.email) || isReservedTestEmail(user.email)) { await consume(userId, e); continue; }
    if (inQuietHours(now, nprefs.quiet_hours)) continue;                    // try again on a later pass
    const links = await unsubLinks(env, user.id, wantSearch ? "saved_search_match" : "followed_seller_listing");
    if (!links) continue;
    const { heading, lines, firstLink } = buildDigestContent(wantSearch ? e.hits : [], wantFollow ? e.follows : [], siteUrl(env));
    if (!lines.length) { await consume(userId, e); continue; }
    const { html, text } = renderEmail(env, {
      preheader: heading, heading, lines,
      cta: { label: "View on Lot-ly", url: firstLink },
      unsubUrl: links.page, settingsUrl: `${siteUrl(env)}/account/email`,
    });
    const id = crypto.randomUUID();
    const domain = String(user.email).split("@")[1] || "";
    const ins = await env.DB.prepare(
      `INSERT INTO email_log (id, user_id, type, thread_key, to_domain, status, created_at)
       SELECT ?, ?, 'saved_search_match', 'digest', ?, 'queued', ?
       WHERE (SELECT COUNT(*) FROM email_log WHERE user_id = ? AND type IN ('saved_search_match','saved_search_digest') AND status <> 'failed' AND created_at > ?) = 0`
    ).bind(id, user.id, domain, now, user.id, since).run();
    if (!ins.meta || !ins.meta.changes) continue;
    const r = await sendViaResend(env, {
      to: user.email, subject: heading + " — Lot-ly", html, text,
      headers: { "List-Unsubscribe": `<${links.oneClick}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      idempotencyKey: `digest-search-${user.id}-${Math.floor(now / 86400)}`,
    });
    if (r.ok) { await logUpdate(env, id, "sent", r.id); stats.sent += 1; await consume(userId, e); }
    else await logUpdate(env, id, "failed", null, r.error);
  }
  // Housekeeping: old finished rows.
  await env.DB.prepare("DELETE FROM saved_search_hits WHERE emailed_at IS NOT NULL AND emailed_at < ?").bind(now - DIGEST_DONE_KEEP).run();
  return stats;
};

const deliverNotification = async (env, now, rec) => {
  const user = await env.DB.prepare("SELECT id, email, name, is_demo, email_verified_at FROM users WHERE id = ?").bind(rec.userId).first();
  if (!user || user.is_demo || !user.email_verified_at) return;           // demo + unverified: silently no email
  if (isReservedTestEmail(user.email)) return;                            // QA .test domains: no email_log row at all
  const prefs = await emailPrefsFor(env, user.id);
  if (prefs.unsub_all || prefs.types[rec.type] === false) return;
  const id = crypto.randomUUID();
  const domain = String(user.email).split("@")[1] || "";
  const threadKey = rec.type === "new_message" ? String(rec.link || rec.entityId || "thread").slice(0, 200) : null;
  // Atomic gate: per-thread throttle for messages + per-user daily cap. 'failed' rows don't count.
  const ins = await env.DB.prepare(
    `INSERT INTO email_log (id, user_id, type, thread_key, to_domain, status, created_at)
     SELECT ?, ?, ?, ?, ?, 'queued', ?
     WHERE (SELECT COUNT(*) FROM email_log WHERE user_id = ? AND status <> 'failed' AND type NOT IN ('password_reset','verify_email') AND created_at > ?) < ?
       AND (? IS NULL OR NOT EXISTS (SELECT 1 FROM email_log WHERE user_id = ? AND type = 'new_message' AND thread_key = ? AND status <> 'failed' AND created_at > ?))`
  ).bind(id, user.id, rec.type, threadKey, domain, now, user.id, now - 86400, DAILY_CAP, threadKey, user.id, threadKey, now - MESSAGE_THROTTLE).run();
  if (!ins.meta || !ins.meta.changes) return;
  if (undeliverableEmail(user.email)) { await logUpdate(env, id, "skipped", null, "undeliverable"); return; }
  const links = await unsubLinks(env, user.id, "all");
  if (!links) { await logUpdate(env, id, "skipped", null, "no_link_secret"); return; }
  const link = rec.link ? (String(rec.link).startsWith("http") ? rec.link : `${siteUrl(env)}${String(rec.link).startsWith("/") ? "" : "/"}${rec.link}`) : siteUrl(env);
  const body = rec.body ? String(rec.body).slice(0, 300) : "";
  const { html, text } = renderEmail(env, {
    preheader: body || rec.title, heading: String(rec.title || "Lot-ly update").slice(0, 160),
    lines: [body], cta: { label: "View on Lot-ly", url: link }, unsubUrl: links.page, settingsUrl: `${siteUrl(env)}/account/email`,
  });
  const r = await sendViaResend(env, {
    to: user.email, subject: String(rec.title || "Lot-ly update").slice(0, 160), html, text,
    headers: { "List-Unsubscribe": `<${links.oneClick}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    idempotencyKey: `notif-${id}`,
  });
  if (r.ok) await logUpdate(env, id, "sent", r.id);
  else { await logUpdate(env, id, "failed", null, r.error); console.error(`notification email ${rec.type} failed: ${r.error}`); }
};

// Admin/diagnostic: send a one-off test through the same pipeline (restricted to resend.dev test addresses by the caller).
export const sendTestEmail = async (env, now, to, opts = {}) => {
  const heading = opts.heading || "Lot-ly email test";
  const lines = opts.lines && opts.lines.length ? opts.lines : ["This is a delivery test from the Lot-ly API."];
  const subject = opts.subject || heading;
  const { html, text } = renderEmail(env, { heading, lines, cta: { label: "Open Lot-ly", url: siteUrl(env) } });
  const r = await sendViaResend(env, { to, subject, html, text, idempotencyKey: `test-${now}-${to}-${(opts.template || "test").slice(0, 40)}` });
  const id = crypto.randomUUID();
  await logRow(env, now, { id, type: "test", domain: String(to).split("@")[1], status: r.ok ? "sent" : "failed", providerId: r.id, error: r.ok ? null : r.error });
  return r;
};

export const pruneEmailData = async (env, now) => {
  await env.DB.prepare("DELETE FROM auth_tokens WHERE expires_at < ?").bind(now - 7 * 86400).run();
  await env.DB.prepare("DELETE FROM rate_limits WHERE window_start < ?").bind(now - 2 * 86400).run();
  await env.DB.prepare("DELETE FROM email_log WHERE created_at < ?").bind(now - 90 * 86400).run();
  try { await env.DB.prepare("DELETE FROM email_outbox WHERE created_at < ?").bind(now - 14 * 86400).run(); } catch (_e) { /* table may not exist yet */ }
};
