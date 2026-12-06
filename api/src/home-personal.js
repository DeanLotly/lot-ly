// Feature 52: cheap signed-in home rails — "Because you favorited…".
// At most three queries: recent favorites, similar by category, optional similar by brand.
import { qaHideSql } from "./qa-hide.js";
import { hydrateSales } from "./shop-sale.js";
import { becauseYouTitle, pickBecauseSeed } from "../../shared/home-personal.js";

const SAFE_ID = /^[A-Za-z0-9_-]{8,64}$/;

const safeIds = (ids) => [...new Set((ids || []).map((id) => String(id || "")).filter((id) => SAFE_ID.test(id)))];

const similarLots = async (env, { listSelect, userId, excludeIds, showDemo, category, brand }) => {
  const exclude = safeIds(excludeIds);
  const notIn = exclude.length ? ` AND l.id NOT IN (${exclude.map(() => "?").join(",")})` : "";
  const demoSql = showDemo ? "" : " AND COALESCE(u.is_demo, 0) = 0";
  const hideSql = qaHideSql(env, "u", userId);
  const clause = category
    ? "AND l.category = ?"
    : "AND LOWER(TRIM(l.brand)) = LOWER(TRIM(?))";
  const match = category || brand;
  const { results } = await env.DB.prepare(
    `SELECT ${listSelect}
     FROM lots l
     LEFT JOIN users u ON u.id = l.seller_id
     WHERE l.status = 'active'
       AND l.seller_id != ?
       ${notIn}
       ${demoSql}
       ${hideSql}
       ${clause}
     ORDER BY l.created_at DESC
     LIMIT 8`
  ).bind(userId, ...exclude, match).all();
  return results || [];
};

export const loadHomePersonal = async (env, userId, { listSelect, publicizeLots, showDemo = false } = {}) => {
  if (!listSelect || !publicizeLots) return { because: null };
  let seeds = [];
  try {
    const { results } = await env.DB.prepare(
      `SELECT l.id, l.title, l.category, l.brand
       FROM favorites f JOIN lots l ON l.id = f.lot_id
       WHERE f.user_id = ?
       ORDER BY f.created_at DESC LIMIT 8`
    ).bind(userId).all();
    seeds = results || [];
  } catch (_e) {
    return { because: null };
  }

  const seed = pickBecauseSeed(seeds);
  if (!seed) return { because: null };

  const excludeIds = seeds.map((s) => s.id).concat(seed.id);
  let rows = [];
  try {
    if (seed.category) {
      rows = await similarLots(env, { listSelect, userId, excludeIds, showDemo, category: seed.category });
    }
    if (!rows.length && seed.brand) {
      rows = await similarLots(env, { listSelect, userId, excludeIds, showDemo, brand: seed.brand });
    }
  } catch (_e) {
    return { because: null };
  }
  if (!rows.length) return { because: null };
  try { await hydrateSales(env, rows, Math.floor(Date.now() / 1000)); } catch (_e) { /* sale tags are optional */ }
  return {
    because: {
      title: becauseYouTitle(seed),
      seed_id: seed.id,
      lots: publicizeLots(rows, userId),
    },
  };
};
