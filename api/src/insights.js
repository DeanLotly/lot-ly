/**
 * Feature 40: seller insights (reads only).
 *   priceNudgesFor:  the seller's active fixed-price listings that are priced well above similar items
 *   salesBreakdown:  the seller's sales split by how they happened, over a chosen range
 * Both are bounded, indexed reads. Comparable pools are shared across sellers and reused briefly inside the isolate; each
 * seller's own result is reused for a minute (and dropped when they change a price).
 */
import { priceNudge, shapeBreakdown, parseRangeDays } from "../../shared/insights.js";
import { cachedSoldPool, cachedActivePool, marketFromPools } from "./pricing.js";

const MEMO_MS = 30_000;
const memo = new Map();
const memoGet = (key, bypass) => {
  const hit = memo.get(key);
  return !bypass && hit && Date.now() - hit.at < MEMO_MS ? hit.value : null;
};
const memoSet = (key, value) => {
  if (memo.size >= 200) memo.delete(memo.keys().next().value);
  memo.set(key, { at: Date.now(), value });
  return value;
};
/** Drop a seller's cached insights (their prices or sales just changed). */
export const forgetInsights = (userId) => {
  for (const k of [...memo.keys()]) if (k.startsWith(`${userId}:`)) memo.delete(k);
};
export const _resetInsightsMemo = () => memo.clear();

export const NUDGE_LISTING_CAP = 60; // listings examined per request
export const NUDGE_LIST_MAX = 10;

export const priceNudgesFor = async (env, sellerId, { showDemo = true, bypass = false } = {}) => {
  const key = `${sellerId}:nudges`;
  const hit = memoGet(key, bypass);
  if (hit) return hit;
  const { results } = await env.DB.prepare(
    `SELECT id, title, brand, category, condition, image_keys, current_bid AS price
     FROM lots WHERE seller_id = ? AND status = 'active' AND listing_type = 'fixed' AND current_bid > 0
     ORDER BY created_at DESC LIMIT ?`
  ).bind(sellerId, NUDGE_LISTING_CAP).all();
  const lots = results || [];
  const cats = [...new Set(lots.map((l) => l.category || ""))];
  const pools = new Map();
  for (const c of cats) {
    const soldPool = await cachedSoldPool(env, { category: c, showDemo, bypass });
    pools.set(c, { soldPool, activePool: null });
  }
  const nudges = [];
  for (const l of lots) {
    const entry = pools.get(l.category || "");
    let m = marketFromPools({ target: l, soldPool: entry.soldPool, activePool: null, excludeId: l.id });
    if (m.sold.length < 3) {
      if (!entry.activePool) entry.activePool = await cachedActivePool(env, { category: l.category || "", showDemo, bypass });
      m = marketFromPools({ target: l, soldPool: entry.soldPool, activePool: entry.activePool, excludeId: l.id });
    }
    const n = priceNudge(l.price, m.suggestion);
    if (n) nudges.push({ id: l.id, title: l.title, image_keys: l.image_keys, ...n });
  }
  nudges.sort((a, b) => b.over_pct - a.over_pct || b.saves - a.saves);
  return memoSet(key, { nudges: nudges.slice(0, NUDGE_LIST_MAX), total: nudges.length, checked: lots.length });
};

/** Sales by source: one grouped read over the seller's orders in range (refunded orders are not sales). */
export const salesBreakdown = async (env, sellerId, rawDays, now, { bypass = false } = {}) => {
  const days = parseRangeDays(rawDays);
  const key = `${sellerId}:sales:${days}`;
  const hit = memoGet(key, bypass);
  if (hit) return hit;
  const since = now - days * 86400;
  const { results } = await env.DB.prepare(
    `SELECT CASE
        WHEN item_count > 1 THEN 'bundle'
        WHEN source = 'auction_bin' THEN 'buy_it_now'
        WHEN source IN ('auction', 'second_chance') THEN 'auction'
        WHEN source = 'offer' THEN CASE WHEN EXISTS (
            SELECT 1 FROM offers f WHERE f.lot_id = orders.lot_id AND f.buyer_id = orders.buyer_id AND f.status = 'accepted' AND f.auto_action = 'accepted'
          ) THEN 'auto_offer' ELSE 'offer' END
        WHEN source = 'bundle' THEN 'bundle'
        ELSE 'buy_now' END AS k,
        COUNT(*) AS n, COALESCE(SUM(amount), 0) AS total
     FROM orders WHERE seller_id = ? AND created_at >= ? AND status != 'refunded'
     GROUP BY k`
  ).bind(sellerId, since).all();
  const shaped = shapeBreakdown(results || []);
  return memoSet(key, { days, since, ...shaped });
};

/**
 * Who should hear that a Buy It Now ended a watched auction early: everyone watching it except the buyer, the seller and
 * anyone who bid (bidders get their own "Auction ended early" notice, so they never get two).
 */
export const watchersToNotify = async (env, lotId, buyerId, sellerId) => {
  const { results } = await env.DB.prepare(
    `SELECT f.user_id FROM favorites f
     WHERE f.lot_id = ? AND f.user_id != ? AND f.user_id != ?
       AND NOT EXISTS (SELECT 1 FROM auction_maxes m WHERE m.lot_id = f.lot_id AND m.bidder_id = f.user_id)
     LIMIT 500`
  ).bind(lotId, buyerId, sellerId).all();
  return (results || []).map((r) => r.user_id);
};
