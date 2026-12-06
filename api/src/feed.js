// Personalized "For you" feed (Feature 33). Scoring is intentionally simple and explainable.
// Detection-style internals stay on the server; ordinary clients only see listings.

import { lotMatchesFilters } from "./catalog.js";
import { publicizeLots } from "./auction.js";
import { hydrateSales } from "./shop-sale.js";
import { qaHideSql } from "./qa-hide.js";

export const FEED_CACHE_TTL = 60;
export const FEED_POOL_LIMIT = 150;
export const FEED_LOOKBACK_DAYS = 30;
export const MAX_PER_SELLER = 3;
export const MAX_SAME_CATEGORY_RUN = 2;

const emptyPrefs = () => ({
  categories: [],
  sizes: [],
  brands: [],
  min_price: null,
  max_price: null,
  onboarded: false,
});

const arr = (v, max = 24) => {
  const raw = Array.isArray(v) ? v : (typeof v === "string" ? (() => { try { return JSON.parse(v); } catch { return String(v).split(","); } })() : []);
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const s = String(item || "").trim();
    if (!s) continue;
    const k = s.toLowerCase();
    if (seen.has(k) || out.length >= max) continue;
    seen.add(k);
    out.push(s);
  }
  return out;
};

const cents = (v) => {
  if (v == null || v === "") return null;
  const n = parseInt(v, 10);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.min(n, 10_000_000);
};

export const normalizeFeedPrefs = (input, { onboarded } = {}) => {
  const src = input && typeof input === "object" ? input : {};
  const prefs = {
    categories: arr(src.categories, 16).map((s) => s.toLowerCase()),
    sizes: arr(src.sizes, 24),
    brands: arr(src.brands, 20),
    min_price: cents(src.min_price),
    max_price: cents(src.max_price),
    onboarded: onboarded != null ? !!onboarded : !!src.onboarded,
  };
  if (prefs.min_price != null && prefs.max_price != null && prefs.min_price > prefs.max_price) {
    const t = prefs.min_price; prefs.min_price = prefs.max_price; prefs.max_price = t;
  }
  return prefs;
};

export const publicFeedPrefs = (row) => {
  if (!row) return emptyPrefs();
  const prefs = normalizeFeedPrefs({
    categories: row.categories,
    sizes: row.sizes,
    brands: row.brands,
    min_price: row.min_price,
    max_price: row.max_price,
    onboarded: !!row.onboarded_at,
  }, { onboarded: !!row.onboarded_at });
  return prefs;
};

export const loadFeedPrefs = async (env, userId) => {
  if (!userId) return emptyPrefs();
  try {
    const row = await env.DB.prepare("SELECT * FROM feed_prefs WHERE user_id = ?").bind(userId).first();
    return publicFeedPrefs(row);
  } catch (_e) {
    return emptyPrefs();
  }
};

export const saveFeedPrefs = async (env, userId, now, input, { complete = false } = {}) => {
  const current = await env.DB.prepare("SELECT * FROM feed_prefs WHERE user_id = ?").bind(userId).first().catch(() => null);
  const merged = normalizeFeedPrefs({
    ...(current || {}),
    ...input,
    categories: input.categories != null ? input.categories : (current && current.categories),
    sizes: input.sizes != null ? input.sizes : (current && current.sizes),
    brands: input.brands != null ? input.brands : (current && current.brands),
    min_price: Object.prototype.hasOwnProperty.call(input, "min_price") ? input.min_price : (current && current.min_price),
    max_price: Object.prototype.hasOwnProperty.call(input, "max_price") ? input.max_price : (current && current.max_price),
  }, { onboarded: complete || !!(current && current.onboarded_at) });
  const onboardedAt = complete ? (current && current.onboarded_at) || now : (current && current.onboarded_at) || null;
  if (complete && !onboardedAt) {
    // complete is true so stamp it
  }
  const stamp = complete ? (onboardedAt || now) : (current && current.onboarded_at) || (merged.onboarded ? now : null);
  await env.DB.prepare(
    `INSERT INTO feed_prefs (user_id, categories, sizes, brands, min_price, max_price, onboarded_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       categories = excluded.categories,
       sizes = excluded.sizes,
       brands = excluded.brands,
       min_price = excluded.min_price,
       max_price = excluded.max_price,
       onboarded_at = COALESCE(excluded.onboarded_at, feed_prefs.onboarded_at),
       updated_at = excluded.updated_at`
  ).bind(
    userId,
    JSON.stringify(merged.categories),
    JSON.stringify(merged.sizes),
    JSON.stringify(merged.brands),
    merged.min_price,
    merged.max_price,
    complete ? (current && current.onboarded_at) || now : (current && current.onboarded_at) || null,
    now
  ).run();
  merged.onboarded = !!(complete || (current && current.onboarded_at));
  return merged;
};

const bump = (map, key, weight = 1) => {
  if (!key) return;
  const k = String(key).trim();
  if (!k) return;
  const id = k.toLowerCase();
  const rec = map.get(id) || { value: k, weight: 0 };
  rec.weight += weight;
  map.set(id, rec);
};

const topValues = (map, n = 12) => [...map.values()].sort((a, b) => b.weight - a.weight).slice(0, n);

const brandMatch = (lotBrand, wanted) => {
  const hay = String(lotBrand || "").toLowerCase();
  if (!hay) return null;
  for (const w of wanted || []) {
    const b = String(w).toLowerCase();
    if (b && hay.includes(b)) return w;
  }
  return null;
};

const categoryLabel = (slug) => {
  const map = {
    fashion: "Fashion", shoes: "Shoes", electronics: "Electronics", home: "Home & Design",
    toys: "Toys & Kids", collectibles: "Collectibles", books: "Books", sports: "Sports",
    vintage: "Vintage", art: "Art", watches: "Watches",
  };
  const k = String(slug || "").toLowerCase();
  return map[k] || (slug ? String(slug) : "");
};

export const loadFeedSignals = async (env, userId, now) => {
  const prefs = await loadFeedPrefs(env, userId);
  const favCats = new Map();
  const favBrands = new Map();
  const favSizes = new Map();
  const viewCats = new Map();
  const viewBrands = new Map();
  let favorites = [];
  let views = [];
  let searches = [];
  let followed = [];

  try {
    const { results } = await env.DB.prepare(
      `SELECT l.category, l.brand, l.size, l.title
       FROM favorites f JOIN lots l ON l.id = f.lot_id
       WHERE f.user_id = ?
       ORDER BY f.created_at DESC LIMIT 50`
    ).bind(userId).all();
    favorites = results || [];
    for (const r of favorites) {
      bump(favCats, r.category, 2);
      bump(favBrands, r.brand, 2);
      bump(favSizes, r.size, 1);
    }
  } catch (_e) { /* tables may be empty */ }

  try {
    const { results } = await env.DB.prepare(
      `SELECT l.category, l.brand, rv.viewed_at
       FROM recent_views rv JOIN lots l ON l.id = rv.lot_id
       WHERE rv.user_id = ?
       ORDER BY rv.viewed_at DESC LIMIT 40`
    ).bind(userId).all();
    views = results || [];
    for (const r of views) {
      const age = Math.max(0, (now - (r.viewed_at || now)) / 86400);
      const w = age < 2 ? 2 : (age < 7 ? 1 : 0.5);
      bump(viewCats, r.category, w);
      bump(viewBrands, r.brand, w);
    }
  } catch (_e) {}

  try {
    const { results } = await env.DB.prepare(
      "SELECT id, name, filters FROM saved_searches WHERE user_id = ? ORDER BY updated_at DESC LIMIT 20"
    ).bind(userId).all();
    searches = (results || []).map((s) => {
      let filters = {};
      try { filters = s.filters ? JSON.parse(s.filters) : {}; } catch { filters = {}; }
      return { id: s.id, name: s.name || "Saved search", filters };
    });
  } catch (_e) {}

  try {
    const { results } = await env.DB.prepare("SELECT seller_id FROM follows WHERE follower_id = ?").bind(userId).all();
    followed = (results || []).map((r) => r.seller_id).filter(Boolean);
  } catch (_e) {}

  return {
    prefs,
    favoriteCategories: topValues(favCats),
    favoriteBrands: topValues(favBrands),
    favoriteSizes: topValues(favSizes),
    viewedCategories: topValues(viewCats),
    viewedBrands: topValues(viewBrands),
    searches,
    followed: new Set(followed),
  };
};

/** Score a single active listing. Higher is better. Reasons are short and safe to show to admins. */
export const scoreLot = (lot, signals, now) => {
  let score = 0;
  const reasons = [];
  const ageDays = Math.max(0, (now - (Number(lot.created_at) || now)) / 86400);
  const recency = Math.max(0, 12 - ageDays * 0.4);
  score += recency;
  if (recency >= 8) reasons.push({ key: "recency", points: recency, text: "Listed recently" });

  if (signals.followed && signals.followed.has(lot.seller_id)) {
    score += 20;
    reasons.push({ key: "follow", points: 20, text: "From a shop you follow" });
  }

  const cat = String(lot.category || "").toLowerCase();
  const favCat = (signals.favoriteCategories || []).find((c) => c.value.toLowerCase() === cat);
  if (favCat) {
    const pts = 10;
    score += pts;
    reasons.push({ key: "favorite_category", points: pts, text: "You liked items in " + (categoryLabel(favCat.value) || favCat.value) });
  }
  const favBrand = brandMatch(lot.brand, (signals.favoriteBrands || []).map((b) => b.value));
  if (favBrand) {
    const pts = 12;
    score += pts;
    reasons.push({ key: "favorite_brand", points: pts, text: "You liked " + favBrand });
  }

  const viewCat = (signals.viewedCategories || []).find((c) => c.value.toLowerCase() === cat);
  if (viewCat && !favCat) {
    const pts = 6;
    score += pts;
    reasons.push({ key: "viewed_category", points: pts, text: "You recently looked at " + (categoryLabel(viewCat.value) || viewCat.value) });
  }
  const viewBrand = brandMatch(lot.brand, (signals.viewedBrands || []).map((b) => b.value));
  if (viewBrand && !favBrand) {
    const pts = 7;
    score += pts;
    reasons.push({ key: "viewed_brand", points: pts, text: "You recently looked at " + viewBrand });
  }

  for (const s of signals.searches || []) {
    if (lotMatchesFilters(lot, s.filters || {})) {
      const pts = 15;
      score += pts;
      reasons.push({ key: "saved_search", points: pts, text: "Matches your saved search" + (s.name ? " “" + String(s.name).slice(0, 40) + "”" : "") });
      break;
    }
  }

  const prefs = signals.prefs || emptyPrefs();
  if (cat && prefs.categories.includes(cat)) {
    const pts = 8;
    score += pts;
    reasons.push({ key: "pref_category", points: pts, text: "You picked " + (categoryLabel(cat) || cat) });
  }
  const prefBrand = brandMatch(lot.brand, prefs.brands);
  if (prefBrand) {
    const pts = 10;
    score += pts;
    reasons.push({ key: "pref_brand", points: pts, text: "You picked " + prefBrand });
  }
  if (prefs.sizes.length && lot.size) {
    const hit = prefs.sizes.find((s) => String(s).toLowerCase() === String(lot.size).toLowerCase());
    if (hit) {
      const pts = 6;
      score += pts;
      reasons.push({ key: "pref_size", points: pts, text: "In your sizes" });
    }
  }
  const price = Number(lot.current_bid) || 0;
  if ((prefs.min_price != null || prefs.max_price != null) && price > 0) {
    const minOk = prefs.min_price == null || price >= prefs.min_price;
    const maxOk = prefs.max_price == null || price <= prefs.max_price;
    if (minOk && maxOk) {
      const pts = 4;
      score += pts;
      reasons.push({ key: "pref_price", points: pts, text: "In your price range" });
    }
  }

  reasons.sort((a, b) => b.points - a.points);
  return { score: Math.round(score * 10) / 10, reasons };
};

export const diversifyFeed = (ranked, { maxPerSeller = MAX_PER_SELLER, maxRun = MAX_SAME_CATEGORY_RUN } = {}) => {
  const picked = [];
  const leftover = [];
  const perSeller = new Map();
  for (const item of ranked || []) {
    const seller = item.lot && item.lot.seller_id;
    const cat = String((item.lot && item.lot.category) || "");
    const used = perSeller.get(seller) || 0;
    const last = picked[picked.length - 1];
    const prev = picked[picked.length - 2];
    const run = maxRun > 0 && last && prev
      && String(last.lot.category || "") === cat
      && String(prev.lot.category || "") === cat
      && cat !== "";
    if (seller && used >= maxPerSeller) { leftover.push(item); continue; }
    if (run) { leftover.push(item); continue; }
    picked.push(item);
    if (seller) perSeller.set(seller, used + 1);
  }
  // Fill gaps so a strict diversity cap does not starve the feed.
  for (const item of leftover) {
    const seller = item.lot && item.lot.seller_id;
    const used = perSeller.get(seller) || 0;
    if (seller && used >= maxPerSeller) continue;
    picked.push(item);
    if (seller) perSeller.set(seller, used + 1);
  }
  // Anything still unused (over the seller cap) stays out of For you; Newest remains the full catalog.
  return picked;
};

export const applyBrowseFilters = (lot, filters) => {
  if (!filters) return true;
  return lotMatchesFilters(lot, filters);
};

export const publicizeFeedItem = (item, { explain = false } = {}) => {
  const lot = item.lot;
  if (!explain) return lot;
  return {
    ...lot,
    feed_explain: {
      score: item.score,
      reasons: (item.reasons || []).slice(0, 3).map((r) => r.text),
    },
  };
};

const awaySql = "(u.vacation_mode = 1 AND (u.vacation_until IS NULL OR u.vacation_until > ?))";

export const loadFeedCandidates = async (env, userId, now, { followed = [], filters, includeDemo = false } = {}) => {
  const since = now - FEED_LOOKBACK_DAYS * 86400;
  const followedIds = [...new Set((followed || []).filter(Boolean))].slice(0, 80);
  const demoClause = (includeDemo ? "1=1" : "COALESCE(u.is_demo, 0) = 0") + qaHideSql(env, "u", userId);
  // Always exclude own, sold/inactive, away, and blocked sellers.
  let where = `l.status = 'active' AND l.seller_id != ? AND NOT ${awaySql} AND ${demoClause}
    AND l.seller_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?)
    AND l.seller_id NOT IN (SELECT blocker_id FROM blocks WHERE blocked_id = ?)`;
  const binds = [userId, now, userId, userId];
  // Candidate pool: recent actives, plus older actives from shops the user follows.
  if (followedIds.length) {
    where += ` AND (l.created_at >= ? OR l.seller_id IN (${followedIds.map(() => "?").join(",")}))`;
    binds.push(since, ...followedIds);
  } else {
    where += " AND l.created_at >= ?";
    binds.push(since);
  }
  if (filters && filters.category && filters.category !== "All") {
    where += " AND l.category = ?";
    binds.push(filters.category);
  }
  const favSelect = ", EXISTS(SELECT 1 FROM favorites f WHERE f.lot_id = l.id AND f.user_id = ?) AS favorited";
  const { results } = await env.DB.prepare(
    `SELECT l.id, l.seller_id, l.title, l.brand, l.category, l.condition, l.size, l.listing_type, l.starting_bid, l.current_bid, l.reserve_price, l.ends_at, l.image_keys, l.image_width, l.image_height, l.status, l.views, l.created_at, l.shipping_type, l.shipping_cents, l.pickup_city, l.min_offer_cents, l.buy_now_cents, l.closed_reason, l.quantity, l.variant_dims, l.price_from,
            (SELECT COALESCE(SUM(r.quantity), 0) FROM reservations r WHERE r.lot_id = l.id AND r.status = 'active' AND r.expires_at > CAST(strftime('%s','now') AS INTEGER)) AS held_units,
            u.name AS seller_name, u.username AS seller_username, u.is_demo AS seller_is_demo,
            0 AS seller_away, NULL AS seller_away_until,
            u.bundle_tiers AS seller_bundle_tiers,
            u.seller_rating_avg AS seller_rating_avg,
            u.seller_rating_count AS seller_rating_count,
            COALESCE(u.badge_fast_shipper, 0) AS seller_fast_shipper,
            COALESCE(u.badge_top_rated, 0) AS seller_top_rated,
            (SELECT COUNT(*) FROM bids WHERE lot_id = l.id) as bid_count,
            (SELECT COUNT(*) FROM favorites f WHERE f.lot_id = l.id) AS favorite_count
            ${favSelect}
     FROM lots l LEFT JOIN users u ON u.id = l.seller_id
     WHERE ${where}
     ORDER BY l.created_at DESC
     LIMIT ?`
  ).bind(userId, ...binds, FEED_POOL_LIMIT).all();
  return results || [];
};

export const rankFeed = (lots, signals, now, filters) => {
  const ranked = [];
  for (const lot of lots || []) {
    if (filters && !applyBrowseFilters(lot, filters)) continue;
    const { score, reasons } = scoreLot(lot, signals, now);
    ranked.push({ lot, score, reasons });
  }
  ranked.sort((a, b) => b.score - a.score || (b.lot.created_at || 0) - (a.lot.created_at || 0) || String(b.lot.id).localeCompare(String(a.lot.id)));
  return diversifyFeed(ranked);
};

export const pageFeed = (ranked, { limit = 24, cursor } = {}) => {
  const cap = Math.min(60, Math.max(1, parseInt(limit, 10) || 24));
  let start = 0;
  if (cursor && cursor.id) {
    const i = ranked.findIndex((r) => r.lot.id === cursor.id);
    start = i >= 0 ? i + 1 : 0;
  } else if (cursor && Number.isFinite(cursor.i)) {
    start = Math.max(0, cursor.i);
  }
  const slice = ranked.slice(start, start + cap);
  const nextIndex = start + slice.length;
  const has_more = nextIndex < ranked.length;
  const last = slice[slice.length - 1];
  return {
    items: slice,
    total: ranked.length,
    has_more,
    next_cursor: has_more && last ? { id: last.lot.id, i: nextIndex } : null,
  };
};

export const filterKey = (filters) => {
  if (!filters) return "";
  const keys = ["q", "category", "min_price", "max_price", "condition", "size", "brand", "color", "material", "type"];
  const parts = [];
  for (const k of keys) {
    const v = filters[k];
    if (v != null && String(v).trim() !== "") parts.push(k + "=" + String(v));
  }
  return parts.join("&");
};


const rankingCacheKey = (userId, fkey) =>
  new Request("https://lot-ly.internal/feed/v1/" + encodeURIComponent(userId) + "?" + (fkey || ""));

export const bustFeedCache = async (userId) => {
  if (!userId || typeof caches === "undefined" || !caches.default) return;
  try { await caches.default.delete(rankingCacheKey(userId, "")); } catch (_e) {}
};

const readRankingCache = async (userId, fkey) => {
  if (typeof caches === "undefined" || !caches.default) return null;
  try {
    const hit = await caches.default.match(rankingCacheKey(userId, fkey));
    if (!hit) return null;
    const data = await hit.json();
    const built = data && data.built_at;
    if (!built || (Math.floor(Date.now() / 1000) - built) > FEED_CACHE_TTL) return null;
    return data.ranked || null;
  } catch {
    return null;
  }
};

const writeRankingCache = async (userId, fkey, ranked, now) => {
  if (typeof caches === "undefined" || !caches.default) return;
  try {
    const slim = (ranked || []).map((r) => ({
      lot: r.lot,
      score: r.score,
      reasons: r.reasons,
    }));
    const res = new Response(JSON.stringify({ built_at: now, ranked: slim }), {
      headers: { "Content-Type": "application/json", "Cache-Control": "private, max-age=" + FEED_CACHE_TTL },
    });
    await caches.default.put(rankingCacheKey(userId, fkey), res);
  } catch (_e) { /* cache is best-effort */ }
};

const browseFiltersFromUrl = (url) => {
  const q = url.searchParams;
  const pick = (k) => {
    const v = q.get(k);
    return v != null && String(v).trim() !== "" ? v : "";
  };
  const filters = {
    q: pick("q") || pick("query"),
    category: pick("category"),
    min_price: pick("min_price"),
    max_price: pick("max_price"),
    condition: pick("condition"),
    size: pick("size"),
    brand: pick("brand"),
    color: pick("color"),
    material: pick("material"),
    type: pick("type") || pick("listing_type"),
  };
  if (Object.values(filters).every((v) => !v)) return null;
  return filters;
};

export const serveForYouFeed = async (env, { userId, now, url, explain = false, includeDemo = false, decodeCursor, encodeCursor }) => {
  const filters = browseFiltersFromUrl(url);
  const fkey = filterKey(filters);
  const limit = url.searchParams.get("limit");
  const cursor = url.searchParams.get("cursor") && decodeCursor
    ? decodeCursor(url.searchParams.get("cursor"))
    : null;
  let ranked = await readRankingCache(userId, fkey);
  if (!ranked) {
    const signals = await loadFeedSignals(env, userId, now);
    const lots = await loadFeedCandidates(env, userId, now, {
      followed: [...signals.followed],
      filters: filters && filters.category ? { category: filters.category } : null,
      includeDemo,
    });
    ranked = rankFeed(lots, signals, now, filters);
    await writeRankingCache(userId, fkey, ranked, now);
  }
  const page = pageFeed(ranked, { limit, cursor });
  const feedLots = page.items.map((i) => i.lot);
  try { await hydrateSales(env, feedLots, now); } catch (_e) { /* sale tags are optional */ }
  const presented = publicizeLots(feedLots, userId);
  const lots = presented.map((lot, i) => publicizeFeedItem({
    lot, score: page.items[i].score, reasons: page.items[i].reasons,
  }, { explain }));
  if (userId && lots.length) {
    try {
      const ids = lots.map((l) => l.id);
      const ph = ids.map(() => "?").join(",");
      const { results: mine } = await env.DB.prepare(
        `SELECT lot_id, max_amount FROM auction_maxes WHERE bidder_id = ? AND lot_id IN (${ph})`
      ).bind(userId, ...ids).all();
      const map = Object.fromEntries((mine || []).map((m) => [m.lot_id, m.max_amount]));
      for (const l of lots) if (map[l.id] != null) l.my_max = map[l.id];
    } catch (_e) {}
  }
  const next = page.next_cursor && encodeCursor ? encodeCursor(page.next_cursor) : (page.next_cursor || null);
  return {
    lots,
    total: page.total,
    limit: Math.min(60, Math.max(1, parseInt(limit, 10) || 24)),
    has_more: page.has_more,
    next_cursor: next,
    next_page: null,
    sort: "for_you",
    feed: "for_you",
  };
};
