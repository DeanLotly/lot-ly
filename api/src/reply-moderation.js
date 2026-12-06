// Feature 47: moderation of seller replies to reviews.
//
// Anyone signed in can report a reply (reports row, subject_type 'review_reply', subject_id = review id). Admins get one
// queue with three filters: Reported (open reports first), Recent (replies from the last 30 days) and Removed (can be restored).
// Removing keeps the text so a mistake can be undone; the seller is told why. All queries are bounded and index-backed.
import { REPLY_MAX } from "./review-replies.js";

export const REPLY_REPORT_REASONS = ["harassment", "inappropriate", "spam", "scam", "other"];
export const QUEUE_FILTERS = ["reported", "recent", "removed"];
export const RECENT_DAYS = 30;
export const QUEUE_LIMIT = 50;

export const cleanNote = (v, max = 500) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Validate a report on a reply. Returns { ok } or { error, status, code }. `review` is the reviews row. */
export const checkReplyReport = (review, reporterId, reason) => {
  if (!review) return { error: "Reply not found", status: 404, code: "not_found" };
  if (!review.reply || review.reply_removed_at) return { error: "That reply is no longer shown", status: 404, code: "not_found" };
  if (review.reviewee_id === reporterId) return { error: "You can't report your own reply", status: 400, code: "own_reply" };
  if (!REPLY_REPORT_REASONS.includes(String(reason || "").toLowerCase())) return { error: "Choose a reason: " + REPLY_REPORT_REASONS.join(", "), status: 400, code: "reason" };
  return { ok: true };
};

/** File a report. Returns { id } or { duplicate: true }. */
export const fileReplyReport = async (env, now, { reviewId, reporterId, reason, note }) => {
  const exists = await env.DB.prepare("SELECT id FROM reports WHERE subject_type = 'review_reply' AND subject_id = ? AND reporter_id = ? AND status = 'open'").bind(reviewId, reporterId).first();
  if (exists) return { duplicate: true };
  const id = crypto.randomUUID();
  try {
    await env.DB.prepare("INSERT INTO reports (id, reporter_id, subject_type, subject_id, reason, note, status, created_at) VALUES (?, ?, 'review_reply', ?, ?, ?, 'open', ?)")
      .bind(id, reporterId, reviewId, String(reason).toLowerCase(), cleanNote(note, 1000) || null, now).run();
  } catch (e) {
    if (/UNIQUE/i.test(String(e && e.message))) return { duplicate: true };
    throw e;
  }
  return { id };
};

const BASE = `SELECT r.id, r.rating, r.body AS review_body, r.reply, r.reply_at, r.reply_edited_at, r.reply_removed_at, r.reply_removed_text, r.reply_removed_note,
    r.reviewer_id, r.reviewee_id, ru.name AS reviewer_name, su.name AS seller_name, su.username AS seller_username,
    (SELECT COUNT(*) FROM reports x WHERE x.subject_type = 'review_reply' AND x.subject_id = r.id AND x.status = 'open') AS open_reports
  FROM reviews r LEFT JOIN users ru ON ru.id = r.reviewer_id LEFT JOIN users su ON su.id = r.reviewee_id`;

const shape = (row, reports) => ({
  id: row.id, rating: row.rating, review_body: row.review_body || "",
  reply: row.reply_removed_at ? null : row.reply,
  removed_text: row.reply_removed_at ? row.reply_removed_text || null : null,
  removed_note: row.reply_removed_at ? row.reply_removed_note || null : null,
  reply_at: row.reply_at || null, reply_edited_at: row.reply_edited_at || null, reply_removed_at: row.reply_removed_at || null,
  reviewer_name: row.reviewer_name || "Buyer", seller_name: row.seller_name || row.seller_username || "Seller", seller_id: row.reviewee_id,
  open_reports: Number(row.open_reports) || 0,
  reports: reports || [],
});

/** The queue rows for one filter, each with its open reports (reason, note, who) attached. */
export const listReplyQueue = async (env, filter, now) => {
  let rows;
  if (filter === "removed") {
    rows = (await env.DB.prepare(`${BASE} WHERE r.reply_removed_at IS NOT NULL ORDER BY r.reply_removed_at DESC LIMIT ${QUEUE_LIMIT}`).all()).results || [];
  } else if (filter === "recent") {
    rows = (await env.DB.prepare(`${BASE} WHERE r.reply IS NOT NULL AND r.reply_removed_at IS NULL AND r.reply_at >= ? ORDER BY r.reply_at DESC LIMIT ${QUEUE_LIMIT}`).bind(now - RECENT_DAYS * 86400).all()).results || [];
  } else {
    rows = (await env.DB.prepare(`${BASE} WHERE r.id IN (SELECT subject_id FROM reports WHERE subject_type = 'review_reply' AND status = 'open') AND r.reply IS NOT NULL AND r.reply_removed_at IS NULL ORDER BY open_reports DESC, r.reply_at DESC LIMIT ${QUEUE_LIMIT}`).all()).results || [];
  }
  const ids = rows.map((r) => r.id);
  const by = {};
  if (ids.length) {
    const ph = ids.map(() => "?").join(",");
    const { results } = await env.DB.prepare(`SELECT x.id, x.subject_id, x.reason, x.note, x.created_at, u.name AS reporter_name FROM reports x LEFT JOIN users u ON u.id = x.reporter_id WHERE x.subject_type = 'review_reply' AND x.status = 'open' AND x.subject_id IN (${ph}) ORDER BY x.created_at DESC`).bind(...ids).all();
    for (const x of results || []) (by[x.subject_id] ||= []).push({ id: x.id, reason: x.reason, note: x.note || "", created_at: x.created_at, reporter_name: x.reporter_name || "Member" });
  }
  return rows.map((r) => shape(r, by[r.id]));
};

/** Close every open report on a reply. Returns how many were closed. */
export const closeReplyReports = async (env, now, reviewId, adminId, status, note) => {
  const r = await env.DB.prepare("UPDATE reports SET status = ?, admin_note = COALESCE(?, admin_note), reviewed_by = ?, reviewed_at = ? WHERE subject_type = 'review_reply' AND subject_id = ? AND status = 'open'")
    .bind(status, note || null, adminId, now, reviewId).run();
  return (r && r.meta && r.meta.changes) || 0;
};

/** Remove a reply but keep its text. Returns false when there was nothing to remove. */
export const removeReply = async (env, now, review, adminId, note) => {
  if (!review || !review.reply) return false;
  const n = cleanNote(note, 300);
  const r = await env.DB.prepare("UPDATE reviews SET reply_removed_text = reply, reply = NULL, reply_removed_at = ?, reply_removed_by = ?, reply_removed_note = ? WHERE id = ? AND reply IS NOT NULL")
    .bind(now, adminId, n || null, review.id).run();
  if (!(r && r.meta && r.meta.changes)) return false;
  await closeReplyReports(env, now, review.id, adminId, "reviewed", "Reply removed" + (n ? ": " + n : ""));
  return true;
};

/** Put a removed reply back. Returns false when it can't be restored. */
export const restoreReply = async (env, now, review) => {
  if (!review || !review.reply_removed_at || !review.reply_removed_text || review.reply) return false;
  const text = String(review.reply_removed_text).slice(0, REPLY_MAX);
  const r = await env.DB.prepare("UPDATE reviews SET reply = ?, reply_removed_text = NULL, reply_removed_at = NULL, reply_removed_by = NULL, reply_removed_note = NULL WHERE id = ? AND reply IS NULL AND reply_removed_at IS NOT NULL")
    .bind(text, review.id).run();
  return !!(r && r.meta && r.meta.changes);
};

/** How many open reply reports there are (for Needs attention). */
export const countReplyReports = async (env) => {
  const r = await env.DB.prepare("SELECT COUNT(DISTINCT subject_id) AS n FROM reports WHERE subject_type = 'review_reply' AND status = 'open'").first();
  return (r && r.n) || 0;
};
