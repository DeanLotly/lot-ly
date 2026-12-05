// Feature 45: seller vacation mode ("holiday mode" / "time away").
//
// What "away" means (set in /api/seller-settings): listings stay visible with an "Away until ..." banner, but buying,
// offers, bids and reservations are blocked. Running auctions keep running. Hiding the listings from browse and search is
// the seller's choice (vacation_hide). Messages still work and get an automatic note.
//
// Ending: a seller can turn it off, or the cron does it on the return date. Either way followers get a "back" notice.
// The notice goes out in small batches so a shop with many followers never runs the cron out of subrequests:
// `vacation_back_for` marks a stint that still owes its notice and `vacation_back_cursor` remembers where the last batch stopped.
import { shopPath } from "../../shared/seo.js";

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

/** Cron: turn off every vacation whose return date has passed and queue the "back" notice. One UPDATE, no reads. */
export const endDueVacations = async (env, now) => {
  const r = await env.DB.prepare(
    `UPDATE users SET vacation_mode = 0, vacation_until = NULL,
       vacation_back_for = COALESCE(vacation_started_at, ?), vacation_back_cursor = NULL, vacation_started_at = NULL
     WHERE vacation_mode = 1 AND vacation_until IS NOT NULL AND vacation_until <= ?`
  ).bind(now, now).run();
  return (r && r.meta && r.meta.changes) || 0;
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
