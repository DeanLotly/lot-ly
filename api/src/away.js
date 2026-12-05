// Feature 45: seller vacation mode ("holiday mode" / "time away").
//
// What "away" means (set in /api/seller-settings): listings stay visible with an "Away until ..." banner, but buying,
// offers, bids and reservations are blocked. Running auctions keep running. Hiding the listings from browse and search is
// the seller's choice (vacation_hide). Messages still work and get an automatic note.
//
// Ending: a seller can turn it off, or the cron does it on the return date. Either way followers get a "back" notice.
// Feature 46 adds a seller-editable auto-reply (sent once per conversation per stint, see `autoReplyOnce`) and pauses the
// handling-time clock of unshipped orders while the seller is away (`accrueAwayPause`), so a holiday never makes an order late.
// The notice goes out in small batches so a shop with many followers never runs the cron out of subrequests:
// `vacation_back_for` marks a stint that still owes its notice and `vacation_back_cursor` remembers where the last batch stopped.
import { shopPath } from "../../shared/seo.js";
import { renderAutoReply, templateOf, REPLY_TEMPLATE_MAX } from "../../shared/auto-reply.js";
import { scanMessage } from "./trust.js";

export const BACK_BATCH = 150;            // followers told per seller per cron run
export const BACK_SELLERS_PER_RUN = 3;
export const MANUAL_BACK_MIN_SECONDS = 86400; // switching off by hand only tells followers after a break of a day or more

/** SQL for "this seller is away AND chose to hide their listings from browse and search". `a` is the users alias. */
export const awayHideSql = (a, nowExpr = "CAST(strftime('%s','now') AS INTEGER)") =>
  `(${a}.vacation_mode = 1 AND ${a}.vacation_hide = 1 AND (${a}.vacation_until IS NULL OR ${a}.vacation_until > ${nowExpr}))`;

/** Is this users row away right now? */
export const isAwayNow = (u, now) => !!(u && Number(u.vacation_mode) === 1 && (!u.vacation_until || Number(u.vacation_until) > now));

/**
 * The vacation columns to write for a settings change. `cur` is the seller's current row.
 * Returns [[column, value], ...]; `body.vacation_mode` true/false switches it, `vacation_hide` is the search choice.
 */
export const vacationTransition = (cur, body, now) => {
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);
  const out = [];
  if (has("vacation_hide")) out.push(["vacation_hide", body.vacation_hide ? 1 : 0]);
  if (!has("vacation_mode")) return out;
  const turningOn = !!body.vacation_mode;
  const wasOn = Number(cur && cur.vacation_mode) === 1;
  if (turningOn && !wasOn) {
    out.push(["vacation_started_at", now], ["vacation_back_for", null], ["vacation_back_cursor", null]);
  } else if (!turningOn && wasOn) {
    const started = Number(cur.vacation_started_at) || 0;
    // Long enough to be worth telling followers about; a quick on-off toggle stays quiet.
    if (started && now - started >= MANUAL_BACK_MIN_SECONDS) out.push(["vacation_back_for", started], ["vacation_back_cursor", null]);
    out.push(["vacation_started_at", null]);
  }
  return out;
};

/** Cron: turn off every vacation whose return date has passed and queue the "back" notice. One UPDATE, then one pause update per seller. */
export const endDueVacations = async (env, now) => {
  const r = await env.DB.prepare(
    `UPDATE users SET vacation_mode = 0, vacation_until = NULL,
       vacation_back_for = COALESCE(vacation_started_at, ?), vacation_back_cursor = NULL, vacation_started_at = NULL
     WHERE vacation_mode = 1 AND vacation_until IS NOT NULL AND vacation_until <= ?
     RETURNING id, vacation_back_for`
  ).bind(now, now).all();
  const ended = (r && r.results) || [];
  // The stint's start was just moved to vacation_back_for; bank the away time on each seller's open orders.
  for (const u of ended) { try { await accrueAwayPause(env, u.id, u.vacation_back_for, now); } catch (_e) { /* retried by nothing: a missed pause only means a slightly early late-flag */ } }
  return ended.length;
};

/** Cron: tell followers a seller is back, one batch at a time. Returns how many notices were written. */
export const announceBack = async (env, now, { notify }) => {
  const { results: sellers } = await env.DB.prepare(
    "SELECT id, name, username, vacation_mode, vacation_back_for, vacation_back_cursor FROM users WHERE vacation_back_for IS NOT NULL LIMIT ?"
  ).bind(BACK_SELLERS_PER_RUN).all();
  let sent = 0;
  for (const s of sellers || []) {
    // Away again already: the notice would be wrong, so drop it.
    if (Number(s.vacation_mode) === 1) {
      await env.DB.prepare("UPDATE users SET vacation_back_for = NULL, vacation_back_cursor = NULL WHERE id = ?").bind(s.id).run();
      continue;
    }
    const { results: followers } = await env.DB.prepare(
      "SELECT follower_id FROM follows WHERE seller_id = ? AND follower_id > ? ORDER BY follower_id LIMIT ?"
    ).bind(s.id, s.vacation_back_cursor || "", BACK_BATCH).all();
    const handle = s.username ? "@" + s.username : (s.name || "A seller you follow");
    const link = shopPath({ id: s.id, username: s.username });
    for (const f of followers || []) {
      if (f.follower_id === s.id) continue;
      const ok = await notify(env, now, {
        userId: f.follower_id, actorId: s.id, type: "seller_back",
        title: `${handle} is back`,
        body: "Their shop is open again, so buying, offers and bids are back on.",
        link, entityType: "user", entityId: s.id,
        eventKey: `seller_back:${f.follower_id}:${s.id}:${s.vacation_back_for}`,
      });
      if (ok) sent += 1;
    }
    if ((followers || []).length < BACK_BATCH) {
      await env.DB.prepare("UPDATE users SET vacation_back_for = NULL, vacation_back_cursor = NULL WHERE id = ?").bind(s.id).run();
    } else {
      await env.DB.prepare("UPDATE users SET vacation_back_cursor = ? WHERE id = ?").bind(followers[followers.length - 1].follower_id, s.id).run();
    }
  }
  return sent;
};

export const sweepVacations = async (env, now, deps) => {
  const ended = await endDueVacations(env, now);
  const notified = await announceBack(env, now, deps);
  return { ended, notified };
};


// ---- Feature 46 (a): auto-reply template ----

/** Validate the seller's template. Returns { value } (null clears it) or { error, code }. */
export const cleanReplyTemplate = (raw) => {
  const text = String(raw == null ? "" : raw).replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (!text) return { value: null };
  if (text.length > REPLY_TEMPLATE_MAX) return { error: `Keep the auto-reply under ${REPLY_TEMPLATE_MAX} characters`, code: "too_long" };
  const scan = scanMessage(text);
  if (scan.flagged) {
    return { error: "The auto-reply goes out in your name to every buyer who writes, so please leave out phone numbers, email addresses, links and payment or chat apps.", code: "contact_info" };
  }
  return { value: text };
};

/** Start of the conversation window the "once" rule looks at: this stint, or 30 days for a stint with no start on record. */
export const replyWindowStart = (u, now) => Number(u && u.vacation_started_at) || now - 30 * 86400;

/**
 * Send the auto-reply to this buyer if the seller is away, has not switched it off, and has not already sent one in this
 * conversation (same buyer and listing) during the current stint. Returns the body sent, or null. Best effort.
 */
export const autoReplyOnce = async (env, now, { senderId, recipientId, lotId }) => {
  try {
    if (!recipientId || recipientId === senderId) return null;
    const u = await env.DB.prepare(
      "SELECT name, vacation_mode, vacation_until, vacation_message, vacation_reply, vacation_reply_off, vacation_started_at FROM users WHERE id = ?"
    ).bind(recipientId).first();
    if (!isAwayNow(u, now) || Number(u.vacation_reply_off) === 1) return null;
    const already = await env.DB.prepare(
      "SELECT 1 AS ok FROM messages WHERE kind = 'auto' AND from_user = ? AND to_user = ? AND COALESCE(lot_id, '') = ? AND created_at >= ? LIMIT 1"
    ).bind(recipientId, senderId, lotId || "", replyWindowStart(u, now)).first();
    if (already) return null;
    const template = templateOf(u);
    let buyer = "";
    if (!template || /\{buyer\}/i.test(template)) {
      const b = await env.DB.prepare("SELECT name FROM users WHERE id = ?").bind(senderId).first();
      buyer = (b && b.name) || "";
    }
    const body = renderAutoReply(template, { buyer, shop: u.name, until: u.vacation_until });
    await env.DB.prepare("INSERT INTO messages (id, lot_id, from_user, to_user, body, created_at, kind) VALUES (?, ?, ?, ?, ?, ?, 'auto')")
      .bind(crypto.randomUUID(), lotId || null, recipientId, senderId, body, now).run();
    return body;
  } catch (_e) { return null; }
};

// ---- Feature 46 (a): the handling-time pause ----
// An unshipped order's clock stops while its seller is away. The time is added to orders.handling_paused_seconds when the
// vacation ends (or the order ships during it), and shipByOf() (shared/cancel.js) adds it to the ship-by date. While the
// seller is still away, the same function adds the time so far, so the order never shows as late.

const OPEN_ORDER_SQL = `status = 'pending' AND cancelled_at IS NULL AND shipped_at IS NULL AND checkout_completed_at IS NOT NULL
  AND COALESCE(shipping_type, '') != 'pickup'`;

/** Add the away time so far to this seller's open orders; `since` is when the vacation began. Returns rows changed. */
export const accrueAwayPause = async (env, sellerId, since, now) => {
  const start = Number(since) || 0;
  if (!sellerId || !start || now <= start) return 0;
  const r = await env.DB.prepare(
    `UPDATE orders SET handling_paused_seconds = COALESCE(handling_paused_seconds, 0) + (?1 - MAX(checkout_completed_at, ?2))
     WHERE seller_id = ?3 AND ${OPEN_ORDER_SQL} AND ?1 > MAX(checkout_completed_at, ?2)`
  ).bind(now, start, sellerId).run();
  return (r && r.meta && r.meta.changes) || 0;
};

/** One order just shipped while its seller is away: bank the away time it spent waiting, so shipping speed ignores the trip. */
export const accrueShipPause = async (env, orderId, now) => {
  const r = await env.DB.prepare(
    `UPDATE orders SET handling_paused_seconds = COALESCE(handling_paused_seconds, 0) + (?1 - MAX(checkout_completed_at, (SELECT u.vacation_started_at FROM users u WHERE u.id = orders.seller_id)))
     WHERE id = ?2 AND checkout_completed_at IS NOT NULL
       AND (SELECT u.vacation_mode FROM users u WHERE u.id = orders.seller_id) = 1
       AND (SELECT u.vacation_started_at FROM users u WHERE u.id = orders.seller_id) IS NOT NULL
       AND ?1 > MAX(checkout_completed_at, (SELECT u.vacation_started_at FROM users u WHERE u.id = orders.seller_id))`
  ).bind(now, orderId).run();
  return (r && r.meta && r.meta.changes) || 0;
};
