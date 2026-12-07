// Self-serve account deletion. Apple requires it inside the app (App Store Review Guideline 5.1.1(v)).
//
// What happens:
//   - Deletion is refused while the member has open orders (as buyer or seller), open claims or returns, a payout
//     that is not finished, money in their balance, or an auction with bids. `deletionBlockers` says what to finish.
//   - Otherwise the account is anonymized in one batch: the row stays (orders, claims, returns and the ledger point at it)
//     but the name becomes "Deleted member" and the email, username, password, avatar, bio and addresses are wiped.
//   - Active listings end, drafts are deleted, sessions end, and favorites, follows, saved searches, carts, notifications,
//     preferences and blocks are deleted.
import { isE2eEmail } from "./e2e-admin.js";

export const DELETED_NAME = "Deleted member";
export const DELETE_WORD = "DELETE";

const OPEN_ORDER = "('awaiting_checkout','awaiting_payment','pending','shipped','delivered','picked_up')";
const ACTIVE_CLAIM = "('open','return_offered','return_accepted','disputed','escalated')";
const DONE_RETURN = "('refunded','received','declined')";
const OPEN_PAYOUT = "('due','transfer_due','transferring','refund_due','refund_reversing')";

const n = async (env, sql, ...binds) => {
  const row = await env.DB.prepare(sql).bind(...binds).first();
  return Number((row && row.n) || 0);
};
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const money = (cents) => "$" + (Number(cents || 0) / 100).toFixed(2);

/** What stops this member from deleting right now. Empty list = free to delete. Each item: { code, text, link }. */
export const deletionBlockers = async (env, userId) => {
  const user = await env.DB.prepare("SELECT id, is_admin, is_demo, suspended_at, balance, deleted_at FROM users WHERE id = ?").bind(userId).first();
  if (!user) return [{ code: "not_found", text: "We couldn't find your account.", link: null }];
  if (user.deleted_at) return [{ code: "already_deleted", text: "This account has already been deleted.", link: null }];
  const out = [];
  if (Number(user.is_admin) === 1 || Number(user.is_demo) === 1) {
    out.push({ code: "protected", text: "This account can't be deleted from the app. Please contact support.", link: "/account/support" });
    return out;
  }
  if (user.suspended_at) {
    out.push({ code: "suspended", text: "Your account is suspended, so it can't be deleted yet. Please contact support.", link: "/account/support" });
    return out;
  }
  const buying = await n(env, `SELECT COUNT(*) AS n FROM orders WHERE buyer_id = ? AND status IN ${OPEN_ORDER}`, userId);
  if (buying) out.push({ code: "open_purchases", text: `You have ${plural(buying, "purchase", "purchases")} that ${buying === 1 ? "isn't" : "aren't"} finished. Wait until ${buying === 1 ? "it's" : "they're"} delivered and confirmed, or cancel ${buying === 1 ? "it" : "them"}.`, link: "/account/orders" });
  const selling = await n(env, `SELECT COUNT(*) AS n FROM orders WHERE seller_id = ? AND status IN ${OPEN_ORDER}`, userId);
  if (selling) out.push({ code: "open_sales", text: `You have ${plural(selling, "sale", "sales")} that ${selling === 1 ? "isn't" : "aren't"} finished. Ship ${selling === 1 ? "it" : "them"} and wait for the buyer to confirm, or cancel ${selling === 1 ? "it" : "them"}.`, link: "/account/sales" });
  const claims = await n(env, `SELECT COUNT(*) AS n FROM claims WHERE (buyer_id = ?1 OR seller_id = ?1) AND status IN ${ACTIVE_CLAIM}`, userId);
  if (claims) out.push({ code: "open_claims", text: `You have ${plural(claims, "open claim", "open claims")}. Finish ${claims === 1 ? "it" : "them"} first.`, link: "/account/claims" });
  const returns = await n(env, `SELECT COUNT(*) AS n FROM returns WHERE (buyer_id = ?1 OR seller_id = ?1) AND status NOT IN ${DONE_RETURN}`, userId);
  if (returns) out.push({ code: "open_returns", text: `You have ${plural(returns, "return", "returns")} in progress. Finish ${returns === 1 ? "it" : "them"} first.`, link: "/account/orders" });
  const payouts = await n(env, `SELECT COUNT(*) AS n FROM orders WHERE (seller_id = ?1 OR buyer_id = ?1) AND payout_status IN ${OPEN_PAYOUT}`, userId);
  if (payouts) out.push({ code: "pending_payout", text: "A payout or refund is still being sent. Please check again in a day or two.", link: "/account/wallet" });
  const bal = Number(user.balance) || 0;
  if (bal > 0) out.push({ code: "balance", text: `You have ${money(bal)} in your Lot-ly balance. Message support to cash it out, then come back to delete your account.`, link: "/account/support" });
  const auctions = await n(env, "SELECT COUNT(*) AS n FROM lots l WHERE l.seller_id = ? AND l.status = 'active' AND EXISTS (SELECT 1 FROM bids b WHERE b.lot_id = l.id)", userId);
  if (auctions) out.push({ code: "auction_bids", text: `You have ${plural(auctions, "auction", "auctions")} with bids. Let ${auctions === 1 ? "it" : "them"} end first.`, link: "/account/listings" });
  const leading = await n(env, "SELECT COUNT(*) AS n FROM lots WHERE leading_bidder_id = ? AND status = 'active'", userId);
  if (leading) out.push({ code: "leading_bid", text: `You're the top bidder on ${plural(leading, "auction", "auctions")}. Wait until ${leading === 1 ? "it ends" : "they end"}.`, link: "/account/bids" });
  return out;
};

/**
 * Anonymize and close the account. Call only after the password was checked. Returns { ok: true } or { blockers }.
 * One D1 batch, so a failure leaves the account exactly as it was.
 */
export const deleteAccount = async (env, now, userId) => {
  const blockers = await deletionBlockers(env, userId);
  if (blockers.length) return { ok: false, blockers };
  const me = await env.DB.prepare("SELECT avatar_key, email FROM users WHERE id = ?").bind(userId).first();
  // Throwaway QA accounts keep a qa-e2e address (reserved .test domain, no personal data) so the e2e cleanup can still find and remove them.
  const anonEmail = me && isE2eEmail(me.email)
    ? `qa-e2e-deleted-${String(userId).replace(/[^a-z0-9]/gi, "").slice(0, 12).toLowerCase()}-${me.email.slice(0, -"@lot-ly.test".length).split("-").pop()}@lot-ly.test`
    : `deleted-${userId}@deleted.lot-ly.invalid`;
  const own = "SELECT id FROM lots WHERE seller_id = ?";
  const st = (sql, ...binds) => env.DB.prepare(sql).bind(...binds);
  await env.DB.batch([
    // Listings: active ones end, drafts go away (sold and ended ones stay as order history).
    st("UPDATE offers SET status = 'declined', updated_at = ? WHERE status = 'pending' AND (buyer_id = ? OR lot_id IN (" + own + "))", now, userId, userId),
    st("UPDATE reservations SET status = 'released', ended_at = ? WHERE status = 'active' AND (buyer_id = ? OR seller_id = ?)", now, userId, userId),
    st("DELETE FROM cart_items WHERE user_id = ? OR lot_id IN (" + own + ")", userId, userId),
    st("UPDATE lots SET status = 'ended', closed_reason = 'account_deleted', scheduled_at = NULL WHERE seller_id = ? AND status IN ('active','scheduled')", userId),
    st("DELETE FROM lot_variants WHERE lot_id IN (SELECT id FROM lots WHERE seller_id = ? AND status = 'draft' AND id NOT IN (SELECT lot_id FROM order_items) AND id NOT IN (SELECT lot_id FROM orders))", userId),
    st("DELETE FROM lots WHERE seller_id = ? AND status = 'draft' AND id NOT IN (SELECT lot_id FROM order_items) AND id NOT IN (SELECT lot_id FROM orders)", userId),
    // Public questions they asked.
    st("UPDATE listing_questions SET deleted_at = ?, deleted_by = ? WHERE asker_id = ? AND deleted_at IS NULL", now, userId, userId),
    // Order records stay; the buyer's street address does not.
    st("UPDATE orders SET ship_name = ?, ship_line1 = NULL, ship_line2 = NULL WHERE buyer_id = ?", DELETED_NAME, userId),
    // Their personal data and activity.
    st("DELETE FROM favorites WHERE user_id = ?", userId),
    st("DELETE FROM follows WHERE follower_id = ? OR seller_id = ?", userId, userId),
    st("DELETE FROM follower_listing_notices WHERE follower_id = ? OR seller_id = ?", userId, userId),
    st("DELETE FROM saved_search_hits WHERE user_id = ?", userId),
    st("DELETE FROM saved_searches WHERE user_id = ?", userId),
    st("DELETE FROM recent_searches WHERE user_id = ?", userId),
    st("DELETE FROM recent_views WHERE user_id = ?", userId),
    st("DELETE FROM blocks WHERE blocker_id = ? OR blocked_id = ?", userId, userId),
    st("DELETE FROM conversation_state WHERE user_id = ? OR other_id = ?", userId, userId),
    st("DELETE FROM notifications WHERE user_id = ?", userId),
    st("DELETE FROM notification_prefs WHERE user_id = ?", userId),
    st("DELETE FROM email_prefs WHERE user_id = ?", userId),
    st("DELETE FROM email_outbox WHERE user_id = ?", userId),
    st("DELETE FROM email_log WHERE user_id = ?", userId),
    st("DELETE FROM feed_prefs WHERE user_id = ?", userId),
    st("DELETE FROM help_feedback WHERE user_id = ?", userId),
    st("DELETE FROM addresses WHERE user_id = ?", userId),
    st("DELETE FROM shipping_presets WHERE user_id = ?", userId),
    st("DELETE FROM push_tokens WHERE user_id = ?", userId),
    st("DELETE FROM auth_tokens WHERE user_id = ?", userId),
    st("DELETE FROM sessions WHERE user_id = ?", userId),
    // The account itself: the row stays so records keep pointing at "Deleted member".
    st(`UPDATE users SET name = ?, email = ?, username = NULL, password_hash = NULL, avatar_key = NULL, email_verified_at = NULL,
          shop_city = NULL, shop_bio = NULL, shop_policies = NULL, shop_shipping = NULL, shop_returns = NULL,
          ship_from_name = NULL, ship_from_line1 = NULL, ship_from_line2 = NULL, ship_from_city = NULL, ship_from_state = NULL, ship_from_zip = NULL,
          vacation_mode = 0, vacation_until = NULL, vacation_message = NULL, vacation_reply = NULL, bundle_tiers = NULL, deleted_at = ?
        WHERE id = ?`, DELETED_NAME, anonEmail, now, userId),
  ]);
  if (me && me.avatar_key) {
    try { await env.IMAGES.delete(me.avatar_key); } catch (_e) { /* best effort; the key is no longer linked to anyone */ }
    try { await env.DB.prepare("DELETE FROM image_meta WHERE key = ?").bind(me.avatar_key).run(); } catch (_e) { /* optional */ }
  }
  return { ok: true };
};
