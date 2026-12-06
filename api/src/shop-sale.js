// Feature 58: a seller can start a shop-wide sale (percent off every active listing).
// The sale lives in shop_sales. Listing prices (current_bid) are not overwritten.

import {
  SALE_MAX_DAYS, attachSale, effectivePrice, parseSaleFloor, parseSalePercent, parseSaleWindow,
  publicSale, saleIsActive, salePriceCents,
} from "../../shared/shop-sale.js";

export {
  SALE_MAX_DAYS, attachSale, effectivePrice, parseSaleFloor, parseSalePercent, parseSaleWindow,
  publicSale, saleIsActive, salePriceCents,
};
export { checkoutUnitPrice, saleTagLabel, saleEndsLabel, SALE_MIN_PCT, SALE_MAX_PCT, listPriceOf } from "../../shared/shop-sale.js";

const SALE_COLS = "id, seller_id, percent, min_price_cents, starts_at, ends_at, ended_at, created_at";

export const loadActiveSale = async (env, sellerId, now) => {
  if (!sellerId) return null;
  return env.DB.prepare(
    `SELECT ${SALE_COLS} FROM shop_sales
     WHERE seller_id = ? AND ended_at IS NULL AND starts_at <= ? AND ends_at > ?
     ORDER BY starts_at DESC LIMIT 1`
  ).bind(sellerId, now, now).first();
};

export const loadOpenSale = async (env, sellerId) => {
  if (!sellerId) return null;
  return env.DB.prepare(
    `SELECT ${SALE_COLS} FROM shop_sales
     WHERE seller_id = ? AND ended_at IS NULL
     ORDER BY starts_at DESC LIMIT 1`
  ).bind(sellerId).first();
};

export const loadActiveSalesBySeller = async (env, sellerIds, now) => {
  const ids = [...new Set((sellerIds || []).filter(Boolean))];
  const map = new Map();
  if (!ids.length) return map;
  const ph = ids.map(() => "?").join(",");
  const { results } = await env.DB.prepare(
    `SELECT ${SALE_COLS} FROM shop_sales
     WHERE ended_at IS NULL AND starts_at <= ? AND ends_at > ? AND seller_id IN (${ph})`
  ).bind(now, now, ...ids).all();
  for (const r of results || []) map.set(r.seller_id, r);
  return map;
};

/** Attach sale fields on one or many listings. One indexed lookup for the unique sellers. */
export const hydrateSales = async (env, lots, now) => {
  const list = Array.isArray(lots) ? lots : (lots ? [lots] : []);
  if (!list.length) return lots;
  const map = await loadActiveSalesBySeller(env, list.map((l) => l && l.seller_id), now);
  for (const l of list) if (l) attachSale(l, map.get(l.seller_id), now);
  return lots;
};

export const closeExpiredSales = async (env, sellerId, now) => {
  const r = await env.DB.prepare(
    "UPDATE shop_sales SET ended_at = ? WHERE seller_id = ? AND ended_at IS NULL AND ends_at <= ?"
  ).bind(now, sellerId, now).run();
  return r && r.meta ? Number(r.meta.changes) || 0 : 0;
};

export const startShopSale = async (env, { userId, body = {}, now, onPriceDrop }) => {
  if (!userId) return { error: "Sign in", status: 401 };
  const pct = parseSalePercent(body.percent);
  if (pct.error) return { error: pct.error, status: 400 };
  const floor = parseSaleFloor(body.min_price_cents, body.min_price);
  if (floor.error) return { error: floor.error, status: 400 };
  const window = parseSaleWindow(now, body);
  if (window.error) return { error: window.error, status: 400 };

  await closeExpiredSales(env, userId, now);
  const open = await loadOpenSale(env, userId);
  if (open && saleIsActive(open, now)) {
    return { error: "You already have a sale running. End it first, then start a new one.", status: 409, sale: publicSale(open, now) };
  }

  const id = crypto.randomUUID();
  try {
    await env.DB.prepare(
      `INSERT INTO shop_sales (id, seller_id, percent, min_price_cents, starts_at, ends_at, ended_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`
    ).bind(id, userId, pct.percent, floor.min_price_cents, window.starts_at, window.ends_at, now).run();
  } catch (_e) {
    const again = await loadOpenSale(env, userId);
    if (again && saleIsActive(again, now)) {
      return { error: "You already have a sale running. End it first, then start a new one.", status: 409, sale: publicSale(again, now) };
    }
    return { error: "Could not start the sale. Please try again.", status: 500 };
  }

  const sale = { id, seller_id: userId, percent: pct.percent, min_price_cents: floor.min_price_cents, starts_at: window.starts_at, ends_at: window.ends_at, ended_at: null, created_at: now };

  if (typeof onPriceDrop === "function") {
    try {
      const { results } = await env.DB.prepare(
        `SELECT l.id, l.title, l.current_bid, l.listing_type, l.status, l.seller_id
         FROM lots l
         WHERE l.seller_id = ? AND l.status = 'active' AND (l.listing_type = 'fixed' OR l.listing_type IS NULL)
           AND EXISTS (SELECT 1 FROM favorites f WHERE f.lot_id = l.id)
         LIMIT 200`
      ).bind(userId).all();
      for (const lot of results || []) {
        const next = salePriceCents(lot.current_bid, sale.percent, sale.min_price_cents);
        await onPriceDrop(lot, Number(lot.current_bid) || 0, next);
      }
    } catch (_e) { /* in-app notices are best-effort */ }
  }

  try { await syncSellerEffectivePrices(env, userId, now); } catch (_e) { /* price column arrives with migration 0056 */ }
  return { ok: true, sale: publicSale(sale, now) };
};

export const endShopSale = async (env, { userId, now }) => {
  if (!userId) return { error: "Sign in", status: 401 };
  const open = await loadOpenSale(env, userId);
  if (!open) return { error: "You don't have a sale running", status: 404 };
  if (open.ended_at) return { error: "You don't have a sale running", status: 404 };
  const r = await env.DB.prepare(
    "UPDATE shop_sales SET ended_at = ? WHERE id = ? AND seller_id = ? AND ended_at IS NULL"
  ).bind(now, open.id, userId).run();
  if (!r.meta.changes) return { error: "You don't have a sale running", status: 404 };
  try { await syncSellerEffectivePrices(env, userId, now); } catch (_e) { /* price column arrives with migration 0056 */ }
  return { ok: true, sale: { ...publicSale({ ...open, ended_at: null }, now - 1), ended_at: now, ends_at: open.ends_at, percent: open.percent } };
};

export const currentShopSale = async (env, { userId, now }) => {
  if (!userId) return { error: "Sign in", status: 401 };
  const open = await loadOpenSale(env, userId);
  return { sale: saleIsActive(open, now) ? publicSale(open, now) : null };
};


/** One UPDATE that writes effective_price_cents for every listing of a seller. */
export const syncSellerEffectivePrices = async (env, sellerId, now) => {
  if (!sellerId) return 0;
  const sale = await loadActiveSale(env, sellerId, now);
  if (!sale) {
    const r = await env.DB.prepare(
      "UPDATE lots SET effective_price_cents = current_bid WHERE seller_id = ? AND (effective_price_cents IS NULL OR effective_price_cents != current_bid)"
    ).bind(sellerId).run();
    return r && r.meta ? Number(r.meta.changes) || 0 : 0;
  }
  const floor = sale.min_price_cents == null || sale.min_price_cents === "" ? null : Math.round(Number(sale.min_price_cents));
  const r = await env.DB.prepare(
    `UPDATE lots SET effective_price_cents = CASE
       WHEN listing_type = 'fixed' AND status = 'active' THEN
         MIN(current_bid,
           MAX(
             CASE WHEN ? IS NOT NULL AND ? > 0 THEN ? ELSE 0 END,
             MAX(1, CAST(ROUND(current_bid * (100.0 - ?) / 100.0) AS INTEGER))
           )
         )
       ELSE current_bid
     END
     WHERE seller_id = ?`
  ).bind(floor, floor, floor, sale.percent, sellerId).run();
  return r && r.meta ? Number(r.meta.changes) || 0 : 0;
};

/** Set effective_price_cents on one listing from its current list price and any running sale. */
export const syncLotEffectivePrice = async (env, lotOrId, now) => {
  const lot = typeof lotOrId === "string"
    ? await env.DB.prepare("SELECT id, seller_id, current_bid, listing_type, status FROM lots WHERE id = ?").bind(lotOrId).first()
    : lotOrId;
  if (!lot || !lot.id) return 0;
  const sale = (lot.listing_type === "fixed" && (!lot.status || lot.status === "active"))
    ? await loadActiveSale(env, lot.seller_id, now)
    : null;
  const price = effectivePrice(lot, sale, now);
  try {
    const r = await env.DB.prepare("UPDATE lots SET effective_price_cents = ? WHERE id = ?").bind(price, lot.id).run();
    return r && r.meta ? Number(r.meta.changes) || 0 : 0;
  } catch (_e) {
    return 0;
  }
};

/**
 * Close shop sales whose end date has passed and restore those sellers' list prices.
 * One indexed query when nothing is due. Used by the per-minute cron, and is cheap enough to call lazily.
 */
export const expireShopSales = async (env, now, limit = 25) => {
  const { results } = await env.DB.prepare(
    "SELECT DISTINCT seller_id FROM shop_sales WHERE ended_at IS NULL AND ends_at <= ? LIMIT ?"
  ).bind(now, limit).all();
  if (!results || !results.length) return 0;
  let n = 0;
  for (const row of results) {
    n += await closeExpiredSales(env, row.seller_id, now);
    await syncSellerEffectivePrices(env, row.seller_id, now);
  }
  return n;
};
