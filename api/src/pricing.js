/**
 * Feature 38: price research queries. Every lookup is a bounded, indexed read of at most POOL rows, then the shared
 * pure helpers (shared/pricing.js) pick the close matches. Nothing here writes.
 */
import { pickComparables, priceStats, suggestPrice, titleTerms } from "../../shared/pricing.js";
import { qaHideSql, qaViewKey } from "./qa-hide.js";
import { priceNudge, trendPoints } from "../../shared/insights.js";

export const POOL = 80;
export const SOLD_STRIP_LIMIT = 8;

const clean = (v, n) => String(v == null ? "" : v).trim().slice(0, n);

const demoSql = (showDemo, env) => (showDemo ? "" : " AND COALESCE(u.is_demo, 0) = 0") + qaHideSql(env, "u");

/** Most recent sales in a category (all categories when empty), newest first. */
export const loadSoldPool = async (env, { category = "", showDemo = true, limit = POOL } = {}) => {
  const cat = clean(category, 60);
  const sql = `SELECT l.id, l.title, l.brand, l.category, l.condition, l.listing_type, l.image_keys, l.image_width, l.image_height,
      l.sold_at, l.sold_price AS price
    FROM lots l LEFT JOIN users u ON u.id = l.seller_id
    WHERE l.status = 'sold' AND l.sold_at IS NOT NULL AND l.sold_price > 0${cat ? " AND l.category = ?" : ""}${demoSql(showDemo, env)}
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
    WHERE l.status = 'active' AND l.listing_type = 'fixed' AND l.current_bid > 0${cat ? " AND l.category = ?" : ""}${demoSql(showDemo, env)}
    ORDER BY l.created_at DESC LIMIT ?`;
  const binds = cat ? [cat, limit] : [limit];
  const { results } = await env.DB.prepare(sql).bind(...binds).all();
  return results || [];
};

// Feature 40: the active-listing pool is shared by every seller's nudge, so it is reused briefly inside the isolate.
const POOL_MEMO_MS = 30_000;
const poolMemo = new Map();
export const _resetPoolMemo = () => poolMemo.clear();
const memoPool = async (key, bypass, load) => {
  const hit = poolMemo.get(key);
  if (!bypass && hit && Date.now() - hit.at < POOL_MEMO_MS) return hit.rows;
  const rows = await load();
  if (poolMemo.size >= 60) poolMemo.delete(poolMemo.keys().next().value);
  poolMemo.set(key, { at: Date.now(), rows });
  return rows;
};
export const cachedSoldPool = (env, o = {}) => memoPool(`s:${clean(o.category, 60)}:${o.showDemo !== false ? 1 : 0}:${qaViewKey(env)}`, !!o.bypass, () => loadSoldPool(env, o));
export const cachedActivePool = (env, o = {}) => memoPool(`a:${clean(o.category, 60)}:${o.showDemo !== false ? 1 : 0}:${qaViewKey(env)}`, !!o.bypass, () => loadActivePool(env, o));

/** Sold comps first; similar active listings only when fewer than three have sold. Returns the suggestion and the sold picks. */
export const marketFromPools = ({ target, soldPool, activePool, excludeId = null }) => {
  const sold = pickComparables(target, soldPool || [], { limit: 30, excludeId });
  let active = [];
  if (sold.length < 3 && activePool) active = pickComparables(target, activePool, { limit: 30, when: "created_at", excludeId });
  return { sold, suggestion: suggestPrice({ sold, active }) };
};

/**
 * The "Similar sold items" strip for one listing, plus (Feature 40) the data behind the owner's chart and price nudge.
 * Returns null when the listing does not exist. Everything in it is already public (sold prices, the listing's own price).
 */
export const similarSold = async (env, lotId, { showDemo = true, bypass = false } = {}) => {
  const target = await env.DB.prepare("SELECT id, title, brand, category, condition, listing_type, status, current_bid FROM lots WHERE id = ?").bind(lotId).first();
  if (!target) return null;
  const pool = await loadSoldPool(env, { category: target.category, showDemo });
  const picks = pickComparables(target, pool, { limit: 30, excludeId: target.id });
  const strip = picks.slice(0, SOLD_STRIP_LIMIT);
  const stats = priceStats(strip.map((p) => p.price));
  const nudgeable = target.status === "active" && target.listing_type === "fixed";
  let market = null, nudge = null;
  if (nudgeable || picks.length) {
    const activePool = picks.length < 3 && nudgeable ? await cachedActivePool(env, { category: target.category, showDemo, bypass }) : null;
    market = marketFromPools({ target, soldPool: pool, activePool, excludeId: target.id }).suggestion;
    if (!market.source) market = null;
    else if (nudgeable) nudge = priceNudge(target.current_bid, market);
  }
  return {
    items: strip.map((p) => ({
      id: p.id, title: p.title, brand: p.brand, condition: p.condition, listing_type: p.listing_type,
      image_keys: p.image_keys, image_width: p.image_width, image_height: p.image_height, price: p.price, sold_at: p.sold_at,
    })),
    summary: stats ? { n: stats.n, median: stats.median, low: stats.q1, high: stats.q3, min: stats.min, max: stats.max } : null,
    trend: trendPoints(picks),
    market: market ? { source: market.source, n: market.n, low: market.low, mid: market.mid, high: market.high } : null,
    nudge,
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
  const out = { ...suggestPrice({ sold, active }), sold_n: sold.length, active_n: active.length };
  out.points = out.source === "sold" ? trendPoints(sold) : [];
  return out;
};
