// Feature 43: seller protections.
//  - buyerGate: one place that decides whether a buyer may buy / bid / offer / message a seller (blocks + shop-wide requirements).
//  - unpaid orders: an awaiting-checkout order that is never paid is cancelled (cron), the buyer gets an unpaid-item strike.
//  - strikes: counted per buyer over 90 days across all sellers.
// Messages for a blocked buyer are polite and say nothing about who blocked whom; the person who set the block hears the truth.

export const STRIKE_WINDOW_DAYS = 90;
export const STRIKE_LIMIT = 2;
export const CHECKOUT_WINDOW_SEC = 3 * 86400;      // time a winner / accepted offer has to complete checkout
export const SELLER_CANCEL_AFTER_SEC = 86400;      // a seller can cancel an unpaid order a day after it was placed

export const POLITE_MSG = "We can\u2019t complete that with this seller right now. Please try another listing, or contact support if you think this is a mistake.";
export const POLITE_MESSAGE_MSG = "That message couldn\u2019t be sent right now.";
export const BLOCKED_BY_YOU_MSG = "You\u2019ve blocked this member. Unblock them in your account settings to continue.";

const money = (cents) => `$${(Number(cents || 0) / 100).toFixed(2)}`;
export const isUniqueErr = (e) => /UNIQUE|constraint/i.test(String(e && e.message));

/** Unpaid-item strikes in the last 90 days (all sellers). */
export const strikeCount = async (env, buyerId, now) => {
  try {
    const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM buyer_strikes WHERE buyer_id = ? AND created_at >= ?").bind(buyerId, now - STRIKE_WINDOW_DAYS * 86400).first();
    return Number(row && row.n) || 0;
  } catch (_e) { return 0; } // table arrives with migration 0041
};

const hasCompletedPurchase = async (env, buyerId) => {
  const row = await env.DB.prepare("SELECT 1 AS ok FROM orders WHERE buyer_id = ? AND status IN ('delivered', 'picked_up', 'confirmed') LIMIT 1").bind(buyerId).first();
  return !!(row && row.ok);
};

/**
 * Who may do what with this seller. `actorId` is the person acting (buyer, bidder or message sender), `otherId` the seller.
 * action: 'buy' | 'offer' | 'bid' | 'message' | 'checkout' ('message' and 'checkout' only look at blocks).
 * Returns null when allowed, else { error, code, status }.
 */
export const buyerGate = async (env, now, { actorId, otherId, action = "buy", amountCents = 0, lot = null }) => {
  if (!actorId || !otherId || actorId === otherId) return null;
  const blk = await env.DB.prepare(
    "SELECT blocker_id FROM blocks WHERE (blocker_id = ?1 AND blocked_id = ?2) OR (blocker_id = ?2 AND blocked_id = ?1) LIMIT 1"
  ).bind(actorId, otherId).first();
  if (blk) {
    if (blk.blocker_id === actorId) return { error: BLOCKED_BY_YOU_MSG, code: "blocked_by_you", status: 403 };
    return { error: action === "message" ? POLITE_MESSAGE_MSG : POLITE_MSG, code: "unavailable", status: 403 };
  }
  if (action === "message" || action === "checkout") return null;
  let seller = null;
  try {
    seller = await env.DB.prepare("SELECT req_unpaid_block, req_verified_email, req_prior_purchase, req_bid_threshold_cents FROM users WHERE id = ?").bind(otherId).first();
  } catch (_e) { return null; } // columns arrive with migration 0041
  if (!seller) return null;
  if (Number(seller.req_unpaid_block) === 1 && (await strikeCount(env, actorId, now)) >= STRIKE_LIMIT) {
    return { error: POLITE_MSG, code: "unavailable", status: 403 };
  }
  if (action === "bid" && (Number(seller.req_verified_email) === 1 || Number(seller.req_prior_purchase) === 1)) {
    const threshold = Math.max(0, Number(seller.req_bid_threshold_cents) || 0);
    const over = threshold <= 0 || Math.max(Number(amountCents) || 0, Number(lot && lot.current_bid) || 0) > threshold;
    if (over) {
      const where = threshold > 0 ? ` on items over ${money(threshold)}` : "";
      if (Number(seller.req_verified_email) === 1) {
        const me = await env.DB.prepare("SELECT email_verified_at FROM users WHERE id = ?").bind(actorId).first();
        if (!me || !me.email_verified_at) {
          return { error: `This seller asks bidders${where} to verify their email address first. Open the verification link we emailed you, or ask for a new one in your account settings.`, code: "verify_email", status: 403 };
        }
      }
      if (Number(seller.req_prior_purchase) === 1 && !(await hasCompletedPurchase(env, actorId))) {
        return { error: `This seller asks bidders${where} to have completed at least one purchase on Lot-ly first. Buy now listings are open to everyone.`, code: "needs_purchase", status: 403 };
      }
    }
  }
  return null;
};

/** Seller's own settings, as the API shows them. */
export const requirementsOf = (u) => ({
  unpaid_block: Number(u && u.req_unpaid_block) === 1,
  verified_email: Number(u && u.req_verified_email) === 1,
  prior_purchase: Number(u && u.req_prior_purchase) === 1,
  bid_threshold_cents: Math.max(0, Number(u && u.req_bid_threshold_cents) || 0),
});

/** Read the requirement fields out of a settings body. Returns { sets: [[col, val]...] } or { error }. */
export const parseRequirements = (body) => {
  const sets = [];
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);
  const flag = (k, col) => { if (has(k)) sets.push([col, body[k] ? 1 : 0]); };
  flag("req_unpaid_block", "req_unpaid_block");
  flag("req_verified_email", "req_verified_email");
  flag("req_prior_purchase", "req_prior_purchase");
  if (has("req_bid_threshold_cents") || has("req_bid_threshold")) {
    const raw = has("req_bid_threshold_cents") ? body.req_bid_threshold_cents : (body.req_bid_threshold === "" || body.req_bid_threshold == null ? 0 : Math.round(parseFloat(body.req_bid_threshold) * 100));
    const n = raw === "" || raw == null ? 0 : parseInt(raw, 10);
    if (!Number.isFinite(n) || n < 0 || n > 100000000) return { error: "Enter a valid amount for the bid threshold" };
    sets.push(["req_bid_threshold_cents", n]);
  }
  return { sets };
};

// ---------------------------------------------------------------- unpaid orders

/**
 * Cancel an awaiting-checkout order that was never paid. The order ends as 'refunded' with cancel_reason 'nonpayment'
 * (no money moved, nothing to refund), which restocks stocked lines and lets the listing be relisted or offered to a
 * runner-up. The buyer gets one strike. Atomic: only the call that cancels it records the strike and notifies.
 * reason: 'expired' (the cron) | 'seller_cancelled'. Returns true when this call cancelled it.
 */
export const voidUnpaidOrder = async (env, now, order, { reason }, deps) => {
  const note = reason === "expired" ? "Checkout wasn't completed in time" : "Cancelled by the seller: not paid";
  const r = await env.DB.prepare(
    `UPDATE orders SET status = 'refunded', refunded_at = ?, updated_at = ?, payout_status = 'refunded',
       cancelled_at = ?, cancel_by = 'buyer', cancel_reason = 'nonpayment', cancel_note = ?
     WHERE id = ? AND status = 'awaiting_checkout'`
  ).bind(now, now, now, note, order.id).run();
  if (!r.meta.changes) return false;
  try {
    await env.DB.prepare(
      "INSERT OR IGNORE INTO buyer_strikes (id, buyer_id, seller_id, order_id, lot_id, amount, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(`strike_${order.id}`, order.buyer_id, order.seller_id, order.id, order.lot_id || null, Number(order.amount) || 0, reason, now).run();
  } catch (_e) { /* the strike table arrives with migration 0041 */ }
  const title = order.title || "an item";
  const isAuction = order.source === "auction" || order.source === "auction_bin" || order.source === "second_chance";
  await deps.notify(env, now, {
    userId: order.buyer_id, actorId: order.seller_id, type: "unpaid_order_cancelled",
    title: "Your unpaid order was cancelled",
    body: `${title} was cancelled because checkout wasn't completed in time. It counts as an unpaid-item strike. Some sellers don't accept buyers with 2 or more in 90 days, so please check out promptly next time.`,
    link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `unpaid_order_cancelled:${order.id}`,
  });
  await deps.notify(env, now, {
    userId: order.seller_id, actorId: order.buyer_id, type: "unpaid_order_seller",
    title: "An unpaid order was cancelled",
    body: `${title} wasn't paid for, so the order was cancelled and the buyer got an unpaid-item strike.${isAuction && order.lot_id ? " You can relist it, or send a second-chance offer to another bidder from My listings." : " You can relist it."}`,
    link: "/account/listings", entityType: "order", entityId: order.id, eventKey: `unpaid_order_seller:${order.id}`,
  });
  try { await deps.postOrderThreadEvent(env, now, { ...order, cancel_by: "buyer", cancel_reason: "nonpayment", cancelled_at: now }, "cancelled"); } catch (_e) { /* thread note is best-effort */ }
  return true;
};

/** Cron (every minute): stamp new deadlines, then cancel the orders whose deadline passed. Two cheap indexed reads when idle. */
export const sweepUnpaidOrders = async (env, now, deps) => {
  try {
    await env.DB.prepare("UPDATE orders SET checkout_due_at = created_at + ? WHERE status = 'awaiting_checkout' AND checkout_due_at IS NULL").bind(CHECKOUT_WINDOW_SEC).run();
    const { results } = await env.DB.prepare(
      `SELECT o.*, l.title AS title FROM orders o LEFT JOIN lots l ON l.id = o.lot_id
       WHERE o.status = 'awaiting_checkout' AND o.checkout_due_at IS NOT NULL AND o.checkout_due_at <= ? LIMIT 25`
    ).bind(now).all();
    let n = 0;
    for (const o of results || []) { if (await voidUnpaidOrder(env, now, o, { reason: "expired" }, deps)) n += 1; }
    return n;
  } catch (_e) { return 0; } // columns arrive with migration 0041
};

/**
 * Feature 44: a gentle heads-up on an auction listing when this seller's verified-email or prior-purchase rule would stop
 * the signed-in viewer from bidding. Only those two rules are ever mentioned: never blocks, never unpaid-strike gating.
 * Returns null when there is nothing to say, else { code, message, steps, threshold_cents }.
 */
export const bidNotice = async (env, now, { viewerId, lot }) => {
  if (!viewerId || !lot || lot.listing_type === "fixed" || lot.seller_id === viewerId || lot.status !== "active") return null;
  let seller = null;
  try {
    seller = await env.DB.prepare("SELECT req_verified_email, req_prior_purchase, req_bid_threshold_cents FROM users WHERE id = ?").bind(lot.seller_id).first();
  } catch (_e) { return null; }
  if (!seller || (Number(seller.req_verified_email) !== 1 && Number(seller.req_prior_purchase) !== 1)) return null;
  // Someone who can't deal with this seller at all hears nothing here; the polite refusal comes if they try.
  const blk = await env.DB.prepare("SELECT 1 AS x FROM blocks WHERE (blocker_id = ?1 AND blocked_id = ?2) OR (blocker_id = ?2 AND blocked_id = ?1) LIMIT 1").bind(viewerId, lot.seller_id).first();
  if (blk) return null;
  const threshold = Math.max(0, Number(seller.req_bid_threshold_cents) || 0);
  const unmet = [];
  if (Number(seller.req_verified_email) === 1) {
    const me = await env.DB.prepare("SELECT email_verified_at FROM users WHERE id = ?").bind(viewerId).first();
    if (!me || !me.email_verified_at) unmet.push("verify_email");
  }
  if (Number(seller.req_prior_purchase) === 1 && !(await hasCompletedPurchase(env, viewerId))) unmet.push("needs_purchase");
  if (!unmet.length) return null;
  const where = threshold > 0 ? ` on bids over ${money(threshold)}` : "";
  const steps = [];
  if (unmet.includes("verify_email")) steps.push("Verify your email: open the link we sent you, or ask for a new one in your account settings.");
  if (unmet.includes("needs_purchase")) steps.push("Complete one purchase on Lot-ly first, then come back and bid.");
  const what = unmet.includes("verify_email") && unmet.includes("needs_purchase")
    ? "a verified email and at least one completed purchase"
    : (unmet.includes("verify_email") ? "a verified email" : "at least one completed purchase");
  return {
    code: unmet[0], unmet,
    message: `This seller asks bidders${where} to have ${what}.`,
    steps, threshold_cents: threshold || null,
  };
};
