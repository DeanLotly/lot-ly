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
  return { ok: true, sale: { ...publicSale({ ...open, ended_at: null }, now - 1), ended_at: now, ends_at: open.ends_at, percent: open.percent } };
};

export const currentShopSale = async (env, { userId, now }) => {
  if (!userId) return { error: "Sign in", status: 401 };
  const open = await loadOpenSale(env, userId);
  return { sale: saleIsActive(open, now) ? publicSale(open, now) : null };
};
