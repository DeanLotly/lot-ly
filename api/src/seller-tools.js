import { saveLotPackage } from "./shipping.js";
import { parseBuyNow, parseOfferRules } from "../../shared/negotiate.js";
import { syncLotEffectivePrice } from "./shop-sale.js";

export const BULK_LIMIT = 50;
export const MAX_AUTO_RELIST = 10;
export const R2_IMAGE_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpe?g|webp|gif)$/i;

const sizeCategory = (category) => {
  const c = String(category || "").toLowerCase();
  if (c === "shoes") return "shoes";
  if (c === "toys") return "kids";
  if (c === "fashion" || c === "vintage" || c === "clothing") return "clothing";
  return null;
};

export const photoCount = (keys) => String(keys || "").split(",").map((s) => s.trim()).filter(Boolean).length;

/** Attribute-completeness hints for the seller dashboard and My listings. */
export const listingHealth = (lot) => {
  if (!lot) return { hints: [] };
  const hints = [];
  const photos = photoCount(lot.image_keys);
  if (photos === 0) hints.push("add photos");
  else if (photos < 3) hints.push("few photos");
  const desc = String(lot.description || "").trim();
  if (desc.length < 40) hints.push("add a description");
  if (!String(lot.brand || "").trim()) hints.push("add a brand");
  const sized = sizeCategory(lot.category);
  if (sized && !String(lot.size || "").trim()) hints.push("add a size");
  if (sized && !String(lot.measurements || "").trim()) hints.push("add measurements");
  if ((sized || String(lot.category || "").toLowerCase() === "home") && !String(lot.color || "").trim()) hints.push("add a color");
  return { hints };
};

export const parseAutoRelistMax = (raw) => {
  if (raw == null || raw === "") return 0;
  const n = parseInt(raw, 10);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_AUTO_RELIST, n);
};

export const shouldAutoRelist = (lot) => {
  if (!lot) return false;
  if (lot.relisted_to) return false;
  if (lot.status && lot.status !== "ended") return false;
  if (lot.listing_type === "fixed") return false;
  if (lot.closed_reason && lot.closed_reason !== "no_bids" && lot.closed_reason !== "reserve_not_met") return false;
  const max = parseAutoRelistMax(lot.auto_relist_max);
  const count = Math.max(0, parseInt(lot.auto_relist_count, 10) || 0);
  return max > 0 && count < max;
};

export const defaultRelistDurationSecs = (lot) => {
  const created = Number(lot && lot.created_at) || 0;
  const orig = Number(lot && (lot.original_ends_at || lot.ends_at)) || 0;
  if (created && orig > created) {
    const d = orig - created;
    if (d >= 3600 && d <= 90 * 86400) return d;
  }
  return (lot && lot.listing_type === "fixed" ? 90 : 1) * 86400;
};

export const parseRelistOptions = (body, lot, now) => {
  const src = body && typeof body === "object" ? body : {};
  let listingType = src.listing_type || lot.listing_type || "auction";
  if (listingType !== "fixed") listingType = "auction";
  let starting;
  if (src.starting_bid != null && src.starting_bid !== "") starting = Math.round(Number(src.starting_bid));
  else if (src.price != null && src.price !== "" && listingType === "fixed") starting = Math.round(Number(src.price));
  else starting = Number(lot.starting_bid) || 100;
  if (!Number.isFinite(starting) || starting <= 0) return { error: "Enter a valid price or starting bid" };
  let reserve = null;
  if (listingType === "auction") {
    if (src.reserve_price !== undefined) {
      reserve = src.reserve_price == null || src.reserve_price === "" ? null : Math.max(0, Math.round(Number(src.reserve_price)));
      if (reserve != null && !Number.isFinite(reserve)) return { error: "Enter a valid reserve" };
    } else reserve = lot.reserve_price || null;
  }
  let endsAt;
  if (src.ends_at) endsAt = Number(src.ends_at);
  else if (src.hours != null && src.hours !== "") {
    const hours = Math.max(1, parseInt(src.hours, 10) || 0);
    endsAt = now + hours * 3600;
  } else if (src.days != null && src.days !== "") {
    const days = Math.max(1, parseInt(src.days, 10) || 0);
    endsAt = now + days * 86400;
  } else {
    const dur = src.same_duration === false
      ? (listingType === "fixed" ? 90 * 86400 : 86400)
      : defaultRelistDurationSecs({ ...lot, listing_type: listingType === "fixed" ? "fixed" : lot.listing_type });
    endsAt = now + dur;
  }
  if (!Number.isFinite(endsAt) || endsAt <= now) return { error: "Choose a duration in the future" };
  if (endsAt > now + 90 * 86400) endsAt = now + 90 * 86400;
  const autoRelistMax = listingType === "auction"
    ? parseAutoRelistMax(src.auto_relist_max != null ? src.auto_relist_max : lot.auto_relist_max)
    : 0;
  return { listingType, starting, reserve, endsAt, autoRelistMax };
};

export const parseBulkBody = (body) => {
  const src = body && typeof body === "object" ? body : {};
  const action = String(src.action || "").replace(/-/g, "_");
  if (!["price", "sold_elsewhere", "draft", "delete", "shipping_preset"].includes(action)) {
    return { error: "Choose a bulk action: price, sold_elsewhere, draft, delete, or shipping_preset" };
  }
  const ids = Array.isArray(src.ids) ? [...new Set(src.ids.map((id) => String(id || "").trim()).filter(Boolean))] : [];
  if (!ids.length) return { error: "Select at least one listing" };
  if (ids.length > BULK_LIMIT) return { error: `You can update at most ${BULK_LIMIT} listings at a time` };
  let price = null;
  if (action === "price") {
    const p = src.price && typeof src.price === "object" ? src.price : src;
    const mode = p.mode === "percent" || p.percent != null || p.pct != null ? "percent" : "set";
    if (mode === "percent") {
      const percent = Number(p.percent != null ? p.percent : p.pct);
      if (!Number.isFinite(percent) || percent <= 0 || percent >= 100) return { error: "Enter a percent between 1 and 99" };
      price = { mode, percent };
    } else {
      let cents = p.cents != null ? Math.round(Number(p.cents)) : (p.amount != null ? Math.round(Number(p.amount) * 100) : Math.round(Number(p.price) * 100));
      if (!Number.isFinite(cents) || cents <= 0) return { error: "Enter a valid price" };
      price = { mode, cents };
    }
  }
  let presetId = null;
  if (action === "shipping_preset") {
    presetId = String(src.preset_id || "").trim();
    if (!presetId) return { error: "Choose a shipping preset" };
  }
  return { action, ids, price, presetId };
};

export const nextBulkPrice = (lot, price) => {
  const oldPrice = Number(lot.current_bid) || Number(lot.starting_bid) || 0;
  if (!price) return { oldPrice, newPrice: oldPrice };
  if (price.mode === "percent") {
    const newPrice = Math.max(1, Math.round(oldPrice * (100 - price.percent) / 100));
    return { oldPrice, newPrice };
  }
  return { oldPrice, newPrice: price.cents };
};

export const previewBulkPrices = (lots, price) => (lots || []).map((lot) => {
  const { oldPrice, newPrice } = nextBulkPrice(lot, price);
  return { id: lot.id, title: lot.title, old_price: oldPrice, new_price: newPrice, dropped: newPrice < oldPrice };
});

const csvEscape = (v) => {
  const s = v == null ? "" : String(v);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
};

export const listingsCsv = (lots, { origin = "https://lot-ly.com" } = {}) => {
  const header = ["title", "price", "status", "views", "watchers", "created", "url"];
  const rows = [header.join(",")];
  const base = String(origin || "https://lot-ly.com").replace(/\/+$/, "");
  for (const lot of lots || []) {
    const price = ((Number(lot.current_bid) || Number(lot.starting_bid) || 0) / 100).toFixed(2);
    const created = lot.created_at
      ? new Date(Number(lot.created_at) * 1000).toISOString().slice(0, 10)
      : "";
    rows.push([
      csvEscape(lot.title || ""),
      csvEscape(price),
      csvEscape(lot.status || ""),
      csvEscape(lot.views || 0),
      csvEscape(lot.favorite_count || lot.watchers || 0),
      csvEscape(created),
      csvEscape(`${base}/item/${lot.id}`),
    ].join(","));
  }
  return rows.join("\n") + "\n";
};

export const copyLotImages = async (env, keys, now) => {
  const list = String(keys || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!list.length) return null;
  const out = [];
  for (const key of list.slice(0, 10)) {
    if (!R2_IMAGE_KEY.test(key) || !env.IMAGES) { out.push(key); continue; }
    try {
      const obj = await env.IMAGES.get(key);
      if (!obj) { out.push(key); continue; }
      const ext = key.split(".").pop().toLowerCase();
      const fresh = crypto.randomUUID() + "." + (ext === "jpeg" ? "jpg" : ext);
      const buf = await obj.arrayBuffer();
      await env.IMAGES.put(fresh, buf, { httpMetadata: { contentType: obj.httpMetadata?.contentType || "application/octet-stream" } });
      out.push(fresh);
      try {
        const meta = await env.DB.prepare("SELECT width, height FROM image_meta WHERE key = ?").bind(key).first();
        if (meta && meta.width) {
          await env.DB.prepare("INSERT OR IGNORE INTO image_meta (key, width, height, created_at) VALUES (?, ?, ?, ?)").bind(fresh, meta.width, meta.height, now).run();
        }
      } catch (_e) { /* image_meta is optional */ }
    } catch (_e) {
      out.push(key);
    }
  }
  return out.join(",") || null;
};

export const insertListingCopy = async (env, now, lot, opts = {}) => {
  const id = crypto.randomUUID();
  const listingType = opts.listingType || lot.listing_type || "auction";
  const starting = opts.starting != null ? opts.starting : (lot.starting_bid || 100);
  const reserve = listingType === "fixed" ? null : (opts.reserve !== undefined ? opts.reserve : (lot.reserve_price || null));
  const endsAt = opts.endsAt || now + (listingType === "fixed" ? 90 * 86400 : 86400);
  const status = opts.status || "active";
  const title = opts.title != null ? opts.title : (lot.title || "Listing");
  let keys = lot.image_keys || null;
  if (opts.copyImages) keys = await copyLotImages(env, keys, now);
  const autoRelistMax = listingType === "auction" ? parseAutoRelistMax(opts.autoRelistMax != null ? opts.autoRelistMax : 0) : 0;
  const autoRelistCount = autoRelistMax ? Math.max(0, parseInt(opts.autoRelistCount, 10) || 0) : 0;
  const relistedFrom = opts.relistedFrom || null;
  await env.DB.prepare(
    `INSERT INTO lots (id, seller_id, title, description, brand, category, condition, size, shipping, shipping_type, shipping_cents, listing_type, starting_bid, current_bid, reserve_price, ends_at, original_ends_at, image_keys, min_offer_cents, status, pickup_city, handling_days, return_policy, color, material, measurements, relisted_from, auto_relist_max, auto_relist_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id, lot.seller_id, title, lot.description || "", lot.brand || "", lot.category || "general", lot.condition || "good",
    lot.size || "", lot.shipping || "", lot.shipping_type || "flat", lot.shipping_cents || 0, listingType,
    starting, starting, reserve, endsAt, endsAt, keys, listingType === "fixed" ? (lot.min_offer_cents || null) : null,
    status, lot.pickup_city || null, lot.handling_days || null, lot.return_policy || "none",
    lot.color || "", lot.material || "", lot.measurements || null, relistedFrom, autoRelistMax, autoRelistCount
  ).run();
  if (lot.gender || lot.age_group) { try { await env.DB.prepare("UPDATE lots SET gender = ?, age_group = ? WHERE id = ?").bind(lot.gender || null, lot.age_group || null, id).run(); } catch (_e) { /* columns arrive with migration 0073 */ } }
  try {
    const first = keys && String(keys).split(",").map((s) => s.trim()).filter(Boolean)[0];
    if (first) {
      const meta = await env.DB.prepare("SELECT width, height FROM image_meta WHERE key = ?").bind(first).first();
      if (meta && meta.width) {
        await env.DB.prepare("UPDATE lots SET image_width = ?, image_height = ? WHERE id = ?").bind(meta.width, meta.height, id).run();
      } else if (lot.image_width && lot.image_height && !opts.copyImages) {
        await env.DB.prepare("UPDATE lots SET image_width = ?, image_height = ? WHERE id = ?").bind(lot.image_width, lot.image_height, id).run();
      }
    } else if (lot.image_width && lot.image_height) {
      await env.DB.prepare("UPDATE lots SET image_width = ?, image_height = ? WHERE id = ?").bind(lot.image_width, lot.image_height, id).run();
    }
  } catch (_e) { /* dims are optional */ }
  try { await saveLotPackage(env, id, lot); } catch (_e) { /* package columns may not exist yet */ }
  // Feature 44: a duplicate or relist keeps its shipping preset link, ship-from ZIP and placeholder flag.
  if (lot.shipping_preset_id || lot.ship_from_zip || lot.shipping_calc) {
    try {
      await env.DB.prepare("UPDATE lots SET shipping_preset_id = ?, ship_from_zip = ?, shipping_calc = ? WHERE id = ?")
        .bind(lot.shipping_preset_id || null, lot.ship_from_zip || null, lot.shipping_calc || null, id).run();
    } catch (_e) { /* columns arrive with migration 0042 */ }
  }
  // Feature 39: a copy or relist keeps the Buy It Now price / private offer thresholds that still fit its price.
  try {
    let buyNow = null; let accept = null; let decline = null;
    if (listingType === "fixed") {
      const r = parseOfferRules(lot.auto_accept_cents, lot.auto_decline_cents, starting);
      if (!r.error) { accept = r.accept; decline = r.decline; }
    } else if (lot.buy_now_cents) {
      const r = parseBuyNow(lot.buy_now_cents, { startingBid: starting, reserve });
      if (!r.error) buyNow = r.value;
    }
    if (buyNow || accept || decline) {
      await env.DB.prepare("UPDATE lots SET buy_now_cents = ?, auto_accept_cents = ?, auto_decline_cents = ? WHERE id = ?").bind(buyNow, accept, decline, id).run();
    }
  } catch (_e) { /* columns may not exist yet during rollout */ }
  try { await syncLotEffectivePrice(env, { id, seller_id: lot.seller_id, current_bid: starting, listing_type: listingType, status }, now); } catch (_e) { /* price column arrives with migration 0056 */ }
  return id;
};

export const liveAuctionsOf = async (env, sellerId, now) => {
  const where = `seller_id = ? AND status = 'active' AND COALESCE(listing_type, 'auction') != 'fixed' AND (ends_at IS NULL OR ends_at > ?)`;
  const total = await env.DB.prepare(`SELECT COUNT(*) AS n FROM lots WHERE ${where}`).bind(sellerId, now).first();
  const { results } = await env.DB.prepare(
    `SELECT id, title, ends_at FROM lots WHERE ${where} ORDER BY ends_at ASC LIMIT 20`
  ).bind(sellerId, now).all();
  const list = results || [];
  return { count: Number(total && total.n) || list.length, auctions: list.map((l) => ({ id: l.id, title: l.title, ends_at: l.ends_at })) };
};
