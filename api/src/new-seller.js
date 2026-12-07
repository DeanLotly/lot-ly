// Feature 67: fraud guards for new sellers. Every number a person might want to change lives at the top of this file.

import { NEW_SELLER_SALES, STANDARD_HOLD_DAYS, NEW_SELLER_HOLD_DAYS, NEW_SELLER_MAX_PRICE_CENTS } from "../../shared/new-seller-limits.js";
export { NEW_SELLER_SALES, STANDARD_HOLD_DAYS, NEW_SELLER_HOLD_DAYS, NEW_SELLER_MAX_PRICE_CENTS };

const DAY = 86400;

const dollars = (cents) => "$" + (Number(cents) / 100).toFixed(Number(cents) % 100 === 0 ? 0 : 2);

/** "New sellers can list items up to $250. This limit lifts after your first 3 completed sales." */
export const newSellerPriceMessage = () =>
  `New sellers can list items up to ${dollars(NEW_SELLER_MAX_PRICE_CENTS)}. This limit lifts after your first ${NEW_SELLER_SALES} completed sales.`;

/** Seconds after delivery before the order confirms by itself. */
export const holdSeconds = (isNew) => (isNew ? NEW_SELLER_HOLD_DAYS : STANDARD_HOLD_DAYS) * DAY;

/** Pure rule: new unless an admin lifted the limits, the seller is an admin or demo seller, or they have enough completed sales. */
export const sellerIsNew = ({ completed = 0, lifted = false, isAdmin = false, isDemo = false } = {}) =>
  !(lifted || isAdmin || isDemo || Number(completed) >= NEW_SELLER_SALES);

/**
 * SQL for "this order's seller is still new", for a query over `orders` aliased as `o`.
 * Completed = confirmed, and no claim on that order was decided against the seller.
 */
export const newSellerSql = (o = "o") =>
  `(EXISTS (SELECT 1 FROM users nsu WHERE nsu.id = ${o}.seller_id AND COALESCE(nsu.seller_limits_lifted, 0) = 0 AND COALESCE(nsu.is_admin, 0) = 0 AND COALESCE(nsu.is_demo, 0) = 0)
    AND (SELECT COUNT(*) FROM orders nso WHERE nso.seller_id = ${o}.seller_id AND nso.status = 'confirmed'
         AND NOT EXISTS (SELECT 1 FROM claims nsc WHERE nsc.order_id = nso.id AND nsc.status = 'resolved_refund')) < ${NEW_SELLER_SALES})`;

/** Map of seller id -> { is_new, completed, lifted }. One users read and one orders read for the whole list. */
export const sellerStatuses = async (env, ids) => {
  const list = [...new Set((ids || []).filter(Boolean))];
  const out = new Map();
  if (!list.length) return out;
  const ph = list.map(() => "?").join(",");
  const users = await env.DB.prepare(`SELECT id, COALESCE(seller_limits_lifted, 0) AS lifted, COALESCE(is_admin, 0) AS is_admin, COALESCE(is_demo, 0) AS is_demo FROM users WHERE id IN (${ph})`).bind(...list).all();
  const sales = await env.DB.prepare(
    `SELECT o.seller_id, COUNT(*) AS n FROM orders o WHERE o.seller_id IN (${ph}) AND o.status = 'confirmed'
       AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.order_id = o.id AND c.status = 'resolved_refund') GROUP BY o.seller_id`
  ).bind(...list).all();
  const done = new Map(((sales && sales.results) || []).map((r) => [r.seller_id, Number(r.n) || 0]));
  for (const u of ((users && users.results) || [])) {
    const completed = done.get(u.id) || 0;
    out.set(u.id, {
      completed, lifted: !!u.lifted,
      is_new: sellerIsNew({ completed, lifted: !!u.lifted, isAdmin: !!u.is_admin, isDemo: !!u.is_demo }),
    });
  }
  return out;
};

export const sellerStatus = async (env, id) => (await sellerStatuses(env, [id])).get(id) || { completed: 0, lifted: false, is_new: true };

/** Highest price in a list of cents values (ignores blanks and junk). */
export const highestCents = (values) => {
  let hi = 0;
  for (const v of values || []) { const n = Math.round(Number(v)); if (Number.isFinite(n) && n > hi) hi = n; }
  return hi;
};

/**
 * Returns the friendly error text when this seller is new and one of `prices` is over the cap, otherwise null.
 * Only reads the database when a price is actually over the cap, so ordinary listings pay nothing.
 */
export const newSellerPriceError = async (env, sellerId, prices) => {
  if (highestCents(prices) <= NEW_SELLER_MAX_PRICE_CENTS) return null;
  const s = await sellerStatus(env, sellerId);
  return s.is_new ? newSellerPriceMessage() : null;
};

/**
 * Orders the cron should confirm by itself: delivered (or picked up) more than 2 days ago, or 5 for a new seller's sales,
 * payout still waiting, and no open claim or return. `activeClaimSql` is the list of claim statuses that still count as open.
 */
export const ordersDueForAutoConfirm = async (env, now, activeClaimSql, limit = 25) => {
  const { results } = await env.DB.prepare(
    `SELECT id, buyer_id, seller_id, lot_id, amount, shipping, payment_method FROM orders o
      WHERE status IN ('delivered', 'picked_up') AND payout_status = 'pending' AND COALESCE(admin_flag, '') != 'dispute'
        AND COALESCE(delivered_at, picked_up_at) <= ?
        AND (COALESCE(delivered_at, picked_up_at) <= ? OR NOT ${newSellerSql("o")})
        AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.order_id = o.id AND c.status IN ${activeClaimSql})
        AND NOT EXISTS (SELECT 1 FROM returns r WHERE r.order_id = o.id AND r.status IN ('requested','accepted','shipped','escalated'))
      LIMIT ${Math.max(1, Math.floor(limit))}`
  ).bind(now - holdSeconds(false), now - holdSeconds(true)).all();
  return (results || []);
};

/**
 * The buyer's "Everything's OK" tap. Allowed any time after delivery or pickup, even inside a new seller's 5-day hold:
 * the buyer confirmed receipt, so the payout is released right away. Returns the error text, or null when it's fine.
 */
export const acceptError = (order, claimStatus) => {
  if (!order || (order.status !== "delivered" && order.status !== "picked_up")) return `Cannot confirm an order that is ${order && order.status}`;
  if (["open", "return_offered", "return_accepted", "disputed", "escalated"].includes(claimStatus)) return "A buyer protection claim is open on this order. Resolve or withdraw it before confirming.";
  return null;
};
