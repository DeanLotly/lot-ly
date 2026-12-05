// Feature 46: tighter offer rules for buyers whose email address isn't verified yet.
//
// Offers are free to make and sellers act on them, so an address nobody has confirmed gets a smaller allowance:
//  - at most UNVERIFIED_MAX_OPEN offers waiting for an answer at once;
//  - no single offer above UNVERIFIED_MAX_CENTS;
//  - an offer at or above the seller's auto-accept price is NOT accepted automatically: it waits for the seller, who sees that
//    the buyer hasn't verified their email.
// Verifying lifts all three. Buy-now purchases and bids are not touched (sellers can still ask for a verified email there).

export const UNVERIFIED_MAX_OPEN = 2;
export const UNVERIFIED_MAX_CENTS = 10000;

const money = (c) => "$" + (c / 100).toFixed(2).replace(/\.00$/, "");

/** Pure rule: returns null when allowed, else { code, error }. `openCount` is the buyer's pending offers. */
export const unverifiedOfferRule = ({ amount, openCount }) => {
  const ask = "We emailed you a link when you signed up. You can ask for a new one in your account settings.";
  if (Number(amount) > UNVERIFIED_MAX_CENTS) {
    return { code: "verify_email_offers", reason: "amount", error: `Verify your email to make offers over ${money(UNVERIFIED_MAX_CENTS)}. ${ask}` };
  }
  if (Number(openCount) >= UNVERIFIED_MAX_OPEN) {
    return { code: "verify_email_offers", reason: "open", error: `Until your email is verified you can have ${UNVERIFIED_MAX_OPEN} offers open at a time. Wait for an answer, or verify your email. ${ask}` };
  }
  return null;
};

/**
 * Check a buyer before an offer. Returns { verified, blocked } where blocked is null or { status, body }.
 * `checkOpen` is false for a counter (it replaces an offer the buyer already has open).
 * Verified buyers cost one primary-key read and nothing else.
 */
export const offerTrust = async (env, userId, amount, { checkOpen = true } = {}) => {
  let u = null;
  try { u = await env.DB.prepare("SELECT email_verified_at FROM users WHERE id = ?").bind(userId).first(); } catch (_e) { return { verified: true, blocked: null }; }
  if (!u || u.email_verified_at) return { verified: true, blocked: null };
  let openCount = 0;
  if (checkOpen) {
    const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM offers WHERE buyer_id = ? AND status = 'pending' AND from_role = 'buyer'").bind(userId).first();
    openCount = Number(r && r.n) || 0;
  }
  const rule = unverifiedOfferRule({ amount, openCount });
  return { verified: false, blocked: rule ? { status: 403, body: { error: rule.error, code: rule.code, reason: rule.reason, can_resend: true } } : null };
};
