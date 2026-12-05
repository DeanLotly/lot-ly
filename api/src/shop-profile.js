import { lastActiveLabel, responseTimeLabel, median, cityOnly, memberSinceLabel } from "../../shared/shop.js";
import { itemPath, shopPath } from "../../shared/seo.js";
import { cancelRateSummary, SELLER_FAULT_SQL, CANCEL_RATE_DAYS } from "../../shared/cancel.js";

export { lastActiveLabel, responseTimeLabel, median, cityOnly, memberSinceLabel };

const MSG_KINDS = `COALESCE(m1.kind, 'user') NOT IN ('system', 'auto', 'event')`;

export const sellerLastActiveAt = async (env, sellerId) => {
  const row = await env.DB.prepare(
    "SELECT MAX(last_seen_at) AS t FROM sessions WHERE user_id = ?"
  ).bind(sellerId).first();
  return row && row.t ? Number(row.t) : null;
};

export const sellerResponseMedian = async (env, sellerId, now) => {
  const since = now - 180 * 86400;
  try {
    const { results } = await env.DB.prepare(
      `SELECT MIN(m2.created_at) - m1.created_at AS dt
         FROM messages m1
         JOIN messages m2
           ON m2.from_user = m1.to_user
          AND m2.to_user = m1.from_user
          AND COALESCE(m2.lot_id, '') = COALESCE(m1.lot_id, '')
          AND m2.created_at > m1.created_at
          AND COALESCE(m2.kind, 'user') NOT IN ('system', 'auto', 'event')
        WHERE m1.to_user = ?
          AND m1.from_user != ?
          AND ${MSG_KINDS}
          AND m1.created_at > ?
        GROUP BY m1.id
        HAVING dt >= 30 AND dt < 14 * 86400
        LIMIT 200`
    ).bind(sellerId, sellerId, since).all();
    return median((results || []).map((r) => r.dt));
  } catch (_e) {
    return null;
  }
};

/**
 * Feature 39: seller-fault cancellations over the last 90 days, as a share of the orders that were checked out in that
 * window. One indexed read (orders by seller, newest first). Shown only from 5 orders (see cancelRateSummary).
 */
export const sellerCancelRate = async (env, sellerId, now) => {
  try {
    const since = now - CANCEL_RATE_DAYS * 86400;
    const row = await env.DB.prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN ${SELLER_FAULT_SQL} THEN 1 ELSE 0 END), 0) AS c
         FROM orders WHERE seller_id = ? AND created_at >= ? AND status NOT IN ('awaiting_checkout', 'awaiting_payment')`
    ).bind(sellerId, since).first();
    return cancelRateSummary(row && row.n, row && row.c);
  } catch (_e) {
    return cancelRateSummary(0, 0);
  }
};

export const shopStats = async (env, sellerId, now) => {
  const [lastAt, medianSecs, cancellation] = await Promise.all([
    sellerLastActiveAt(env, sellerId),
    sellerResponseMedian(env, sellerId, now),
    sellerCancelRate(env, sellerId, now),
  ]);
  return {
    last_active_at: lastAt,
    last_active: lastActiveLabel(lastAt, now),
    response_seconds: medianSecs,
    response_time: responseTimeLabel(medianSecs),
    cancellation,
    member_since_label: null, // filled by caller with created_at
  };
};

/** Batch in-app "new listing from @x" notices: at most one per seller per follower per UTC day. */
export const notifyFollowersOfNewListings = async (env, now, notify) => {
  const day = Math.floor(now / 86400) * 86400;
  const since = now - 86400;
  let lots = [];
  try {
    const { results } = await env.DB.prepare(
      `SELECT l.id, l.title, l.seller_id, l.created_at, u.username, u.name, u.is_demo
         FROM lots l JOIN users u ON u.id = l.seller_id
        WHERE l.status = 'active' AND l.created_at >= ? AND COALESCE(u.is_demo, 0) = 0
        ORDER BY l.created_at DESC
        LIMIT 200`
    ).bind(since).all();
    lots = results || [];
  } catch (_e) { return 0; }
  // One lot per seller (the newest) for the notice body.
  const bySeller = new Map();
  for (const lot of lots) {
    if (!bySeller.has(lot.seller_id)) bySeller.set(lot.seller_id, lot);
  }
  let sent = 0;
  for (const [sellerId, lot] of bySeller) {
    const { results: followers } = await env.DB.prepare(
      "SELECT follower_id FROM follows WHERE seller_id = ?"
    ).bind(sellerId).all();
    const handle = lot.username ? "@" + lot.username : (lot.name || "a seller you follow");
    const path = shopPath({ id: sellerId, username: lot.username });
    for (const f of followers || []) {
      if (f.follower_id === sellerId) continue;
      const ins = await env.DB.prepare(
        `INSERT OR IGNORE INTO follower_listing_notices (follower_id, seller_id, day, lot_id, created_at)
         VALUES (?, ?, ?, ?, ?)`
      ).bind(f.follower_id, sellerId, day, lot.id, now).run();
      if (!ins.meta || !ins.meta.changes) continue;
      await notify(env, now, {
        userId: f.follower_id,
        actorId: sellerId,
        type: "followed_seller_listing",
        title: "New listing from " + handle,
        body: (lot.title || "A new listing") + " is up in their shop.",
        link: path,
        entityType: "lot",
        entityId: lot.id,
        eventKey: `followed_seller_listing:${f.follower_id}:${sellerId}:${day}`,
      });
      sent += 1;
    }
  }
  return sent;
};

export const sanitizeShopFields = (body) => {
  const out = {};
  if (Object.prototype.hasOwnProperty.call(body, "shop_city") || Object.prototype.hasOwnProperty.call(body, "city")) {
    const raw = body.shop_city != null ? body.shop_city : body.city;
    const city = cityOnly(raw);
    if (String(raw || "").trim() && !city) return { error: "Enter a city name only, without a street address" };
    out.shop_city = city || null;
  }
  const clip = (key, alt, max) => {
    if (!Object.prototype.hasOwnProperty.call(body, key) && (alt == null || !Object.prototype.hasOwnProperty.call(body, alt))) return;
    const v = String((body[key] != null ? body[key] : body[alt]) || "").trim().slice(0, max);
    out[key] = v || null;
  };
  clip("shop_bio", "bio", 2000);
  clip("shop_policies", "policies", 2000);
  clip("shop_shipping", "shipping", 1000);
  clip("shop_returns", "returns", 1000);
  if (Object.prototype.hasOwnProperty.call(body, "avatar_key")) {
    const k = body.avatar_key == null || body.avatar_key === "" ? null : String(body.avatar_key).trim();
    if (k && (k.includes("..") || k.includes("/") || !/^[0-9a-f-]{36}\.(png|jpe?g|webp|gif)$/i.test(k))) {
      return { error: "Choose a photo you uploaded on Lot-ly" };
    }
    out.avatar_key = k;
  }
  return out;
};
