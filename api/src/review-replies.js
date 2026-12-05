// Feature 45: public seller replies to reviews.
// One reply per review, shown under the review, editable for 7 days after it is posted. Replies are public, so the same
// trust.js rules that guard chat apply, in their strict form: a reply that carries off-platform contact details or payment
// apps is refused (chat only warns). A moderator can remove a reply; the seller then can't post another.
import { scanMessage } from "./trust.js";

export const REPLY_EDIT_SECONDS = 7 * 86400;
export const REPLY_MIN = 2;
export const REPLY_MAX = 1000;

export const replyEditUntil = (review) => (review && review.reply && review.reply_at ? Number(review.reply_at) + REPLY_EDIT_SECONDS : null);

export const canEditReply = (review, now) => {
  const until = replyEditUntil(review);
  return !!(until && !review.reply_removed_at && now < until);
};

/** Validate reply text. Returns { text } or { error, code }. */
export const checkReplyText = (raw) => {
  const text = String(raw == null ? "" : raw).replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (!text) return { error: "Write a short reply", code: "empty" };
  if (text.length < REPLY_MIN) return { error: "Write a short reply", code: "empty" };
  if (text.length > REPLY_MAX) return { error: `Keep the reply under ${REPLY_MAX} characters`, code: "too_long" };
  const scan = scanMessage(text);
  if (scan.flagged) {
    return {
      error: "Replies are public, so please leave out phone numbers, email addresses, links and payment or chat apps. Keep it about the order.",
      code: "contact_info", signals: scan.signals,
    };
  }
  return { text };
};

/** How a review row shows its reply to the public. A removed reply shows nothing. */
export const replyPublic = (r) => {
  const removed = !!(r && r.reply_removed_at);
  const reply = !removed && r && r.reply ? r.reply : null;
  return {
    reply,
    reply_at: reply ? r.reply_at || null : null,
    reply_edited_at: reply ? r.reply_edited_at || null : null,
    reply_edit_until: reply ? replyEditUntil(r) : null,
    reply_removed: removed,
  };
};

/** Shape a list of review rows for the public: drop the raw reply columns, add the public reply fields. */
export const shapeReviewReplies = (rows) => (rows || []).map((r) => {
  const { reply: _r, reply_at: _a, reply_edited_at: _e, reply_removed_at: _x, ...rest } = r;
  return { ...rest, ...replyPublic(r) };
});
