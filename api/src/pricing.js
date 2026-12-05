/**
 * Feature 38: price research queries. Every lookup is a bounded, indexed read of at most POOL rows, then the shared
 * pure helpers (shared/pricing.js) pick the close matches. Nothing here writes.
 */
import { pickComparables, priceStats, suggestPrice, titleTerms } from "../../shared/pricing.js";

export const POOL = 80;
export const SOLD_STRIP_LIMIT = 8;

const clean = (v, n) => String(v == null ? "" : v).trim().slice(0, n);

const demoSql = (showDemo) => (showDemo ? "" : " AND COALESCE(u.is_demo, 0) = 0");

/** Most recent sales in a category (all categories when empty), newest first. */
export const loadSoldPool = async (env, { category = "", showDemo = true, limit = POOL } = {}) => {
  const cat = clean(category, 60);
  const sql = `SELECT l.id, l.title, l.brand, l.category, l.condition, l.listing_type, l.image_keys, l.image_width, l.image_height,
      l.sold_at, l.sold_price AS price
    FROM lots l LEFT JOIN users u ON u.id = l.seller_id
    WHERE l.status = 'sold' AND l.sold_at IS NOT NULL AND l.sold_price > 0${cat ? " AND l.category = ?" : ""}${demoSql(showDemo)}
    ORDER BY l.sold_at DESC LIMIT ?`;
  const binds = cat ? [cat, limit] : [limit];
  const { results } = await env.DB.prepare(sql).bind(...binds).all();
  return results || [];
};

/** Newest fixed-price listings in a category, for the fallback when little has sold. */
export const loadActivePool = async (env, { category = "", showDemo = true, limit = POOL } = {}) => {
  const cat = clean(category, 60);
  const sql = `SELECT l.id, l.title, l.brand, l.category, l.condition, l.listing_type, l.created_at, l.current_bid AS price
    FROM lots l LEFT JOIN users u ON u.id = l.seller_id
    WHERE l.status = 'active' AND l.listing_type = 'fixed' AND l.current_bid > 0${cat ? " AND l.category = ?" : ""}${demoSql(showDemo)}
    ORDER BY l.created_at DESC LIMIT ?`;
  const binds = cat ? [cat, limit] : [limit];
  const { results } = await env.DB.prepare(sql).bind(...binds).all();
  return results || [];
};

/** The "Similar sold items" strip for one listing. Returns null when the listing does not exist. */
export const similarSold = async (env, lotId, { showDemo = true } = {}) => {
  const target = await env.DB.prepare("SELECT id, title, brand, category, condition FROM lots WHERE id = ?").bind(lotId).first();
  if (!target) return null;
  const pool = await loadSoldPool(env, { category: target.category, showDemo });
  const picks = pickComparables(target, pool, { limit: SOLD_STRIP_LIMIT, excludeId: target.id });
  const stats = priceStats(picks.map((p) => p.price));
  return {
    items: picks.map((p) => ({
      id: p.id, title: p.title, brand: p.brand, condition: p.condition, listing_type: p.listing_type,
      image_keys: p.image_keys, image_width: p.image_width, image_height: p.image_height, price: p.price, sold_at: p.sold_at,
    })),
    summary: stats ? { n: stats.n, median: stats.median, low: stats.q1, high: stats.q3, min: stats.min, max: stats.max } : null,
  };
};

/** A suggested price range for a listing being written, from similar sold items (falling back to similar active ones). */
export const priceSuggestion = async (env, input, { showDemo = true } = {}) => {
  const target = {
    title: clean(input.title, 120), brand: clean(input.brand, 60), category: clean(input.category, 60), condition: clean(input.condition, 40),
  };
  if (titleTerms(target.title).length === 0 && !target.brand) return { source: null, n: 0, note: "Add a title to see what similar items sell for." };
  const soldPool = await loadSoldPool(env, { category: target.category, showDemo });
  const sold = pickComparables(target, soldPool, { limit: 30 });
  let active = [];
  if (sold.length < 3) {
    const activePool = await loadActivePool(env, { category: target.category, showDemo });
    active = pickComparables(target, activePool, { limit: 30, when: "created_at" });
  }
  return { ...suggestPrice({ sold, active }), sold_n: sold.length, active_n: active.length };
};
