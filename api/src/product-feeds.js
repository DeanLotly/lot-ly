// Product feeds for Google Merchant Center, Pinterest catalogs and Meta (Facebook/Instagram) catalogs.
// Public URLs (served by the site Worker, which forwards to these API routes and caches the answer for about an hour):
//   https://lot-ly.com/feeds/google.xml     RSS 2.0 with the g: namespace (Google Merchant Center, scheduled fetch)
//   https://lot-ly.com/feeds/pinterest.csv  UTF-8 CSV (Pinterest catalogs also read the Google XML)
//   https://lot-ly.com/feeds/meta.csv       UTF-8 CSV (Meta Commerce Manager)
//
// Only listings a buyer can buy right now go in: active, fixed-price, not a draft, not held or removed in review, not in the
// open review queue, with a photo and a price, from a seller who is not a demo (sample) or QA account, not suspended or
// deleted, and not away-and-hidden. Auctions are left out because their price changes with every bid. Local-pickup-only
// items are left out because the shopping channels expect shipping.
//
// Specs checked Dec 8, 2026:
// - Google product data specification: https://support.google.com/merchants/answer/7052112
//   WebP is an accepted image format. Availability in_stock / out_of_stock. Condition new / used / refurbished.
//   identifier_exists=no only when the product has no GTIN, MPN or brand.
// - Pinterest retail catalogs: https://help.pinterest.com/en/business/article/before-you-get-started-with-catalogs
//   Required id, title, description, link, image_link, price, availability. Availability "in stock" (with a space).
// - Meta catalog fields: https://developers.facebook.com/docs/commerce-platform/catalog/fields/
//   Required id, title, description, availability ("in stock"), condition, price, link, image_link. Images JPEG or PNG.

import { itemPath, shopPath, CATEGORY_PAGES, normalizeConditionId, escapeHtml } from "../../shared/seo.js";
import { handleFeedImage, metaImageUrl, jpegConverterOn } from "./feed-images.js";
import { awayHideSql } from "./away.js";
import { hydrateSales } from "./shop-sale.js";

export const IMG_ORIGIN = "https://img.lot-ly.com";
export const SITE_ORIGIN = "https://lot-ly.com";
export const FEED_PAGE_SIZE = 5000;          // rows per feed file; more listings spill into ?page=2, 3 ...
const QUERY_CHUNK = 1000;                    // D1 rows per query
export const FEED_CACHE_SECONDS = 3600;

export const FEEDS = {
  google: { ext: "xml", type: "application/xml; charset=utf-8", file: "google.xml" },
  pinterest: { ext: "csv", type: "text/csv; charset=utf-8", file: "pinterest.csv" },
  meta: { ext: "csv", type: "text/csv; charset=utf-8", file: "meta.csv" },
  facebook: { ext: "csv", type: "text/csv; charset=utf-8", file: "meta.csv" }, // alias
};

// Lot-ly category -> Google product taxonomy id (taxonomy-with-ids.en-US.txt, version 2021-09-21).
// Vintage has no matching Google category, so it only gets product_type.
export const GOOGLE_CATEGORY = {
  fashion: "166",       // Apparel & Accessories
  shoes: "187",         // Apparel & Accessories > Shoes
  electronics: "222",   // Electronics
  home: "536",          // Home & Garden
  toys: "1239",         // Toys & Games
  collectibles: "216",  // Arts & Entertainment > Hobbies & Creative Arts > Collectibles
  books: "784",         // Media > Books
  sports: "988",        // Sporting Goods
  art: "9",             // Home & Garden > Decor > Artwork
  watches: "201",       // Apparel & Accessories > Jewelry > Watches
};
const CATEGORY_LABEL = new Map(CATEGORY_PAGES.map((c) => [c.slug, c.label]));
const APPAREL = new Set(["fashion", "shoes"]);

const clean = (s) => String(s ?? "")
  .replace(/<\/?(?:p|br|div|span|b|i|u|strong|em|ul|ol|li|a|h[1-6])(?:\s[^>]*)?\/?>/gi, " ")
  // Control characters are not allowed in XML 1.0.
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
  .replace(/\s+/g, " ")
  .trim();

const cut = (s, max) => {
  const t = clean(s);
  if (t.length <= max) return t;
  let c = t.slice(0, max - 1);
  const sp = c.lastIndexOf(" ");
  if (sp > max * 0.6) c = c.slice(0, sp);
  return c.replace(/[\s,;:.·—-]+$/, "") + "…";
};

export const xmlEscape = (s) => escapeHtml(s);

export const csvCell = (v) => {
  const s = String(v ?? "");
  return /[",\r\n\t]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

const splitKeys = (keys) => String(keys || "").split(",").map((k) => k.trim()).filter(Boolean);

const LEGACY_IMG = /^https?:\/\/[^/]*(?:workers\.dev|lot-ly\.com)\/api\/image\/([^?#]+)/i;
export const imageUrlFor = (key) => {
  if (!key) return "";
  if (/^https?:\/\//i.test(key)) {
    const legacy = key.match(LEGACY_IMG);
    if (legacy) return `${IMG_ORIGIN}/${legacy[1]}`;
    return key;
  }
  return `${IMG_ORIGIN}/${encodeURIComponent(key)}`;
};

/** Google / Pinterest / Meta all accept new, used, refurbished. Lot-ly has no "refurbished" condition. */
export const feedCondition = (raw) => {
  const id = normalizeConditionId(raw);
  if (id === "new_with_tags" || id === "new_without_tags") return "new";
  return "used";
};

/** What the seller picked ("Who it's for") as the feed words. Anything else (blank, unknown) falls back to the title. */
export const feedGenderOf = (stored) => ({ women: "female", men: "male", unisex: "unisex" })[String(stored || "").toLowerCase()] || "";
export const feedAgeOf = (stored, title) => {
  const s = String(stored || "").toLowerCase();
  if (s === "adult" || s === "kids") return s;
  if (s === "baby") {
    // A title can say newborn or toddler, which Google and Pinterest tell apart; otherwise "baby" is infant.
    const fine = inferAgeGroup(title, "");
    return fine === "newborn" || fine === "toddler" ? fine : "infant";
  }
  return "";
};

/** Gender from clear words in the title ("women's M", "men's 40"). Used when the seller did not pick one. */
export const inferGender = (text) => {
  const s = ` ${clean(text).toLowerCase()} `;
  const f = /\b(women'?s?|woman|womens|ladies|lady|girls?'?s?)\b/.test(s);
  const m = /\b(men'?s?| man |mans|mens|boys?'?s?)\b/.test(s);
  if (f && m) return "unisex";
  if (f) return "female";
  if (m) return "male";
  if (/\bunisex\b/.test(s)) return "unisex";
  return "";
};

/** Age group from clear words in the title. */
export const inferAgeGroup = (text, gender) => {
  const s = ` ${clean(text).toLowerCase()} `;
  if (/\bnewborns?\b/.test(s)) return "newborn";
  if (/\b(infants?|baby|babies)\b/.test(s)) return "infant";
  if (/\btoddlers?\b/.test(s)) return "toddler";
  if (/\b(kids?|children|child'?s|boys?'?s?|girls?'?s?)\b/.test(s)) return "kids";
  if (gender === "male" || gender === "female") return "adult"; // "men's" / "women's" means adult sizing
  return "";
};

const money = (cents) => `${(Math.max(0, Math.round(Number(cents) || 0)) / 100).toFixed(2)} USD`;

/** Buyer shipping for one item: { pickup } or { cents } when the price is known (free = 0). */
export const shippingOf = (lot) => {
  const type = String((lot && lot.shipping_type) || "").toLowerCase();
  if (type === "pickup") return { pickup: true };
  const cents = Math.max(0, Math.round(Number(lot && lot.shipping_cents) || 0));
  return { cents };
};

/**
 * Map one lots row (joined with its seller) to the channel-neutral feed item, or null when it must not be listed.
 * Rows are expected to be pre-filtered by the SQL in feedWhereSql; this re-checks the important rules.
 */
export function mapFeedItem(row, { origin = SITE_ORIGIN } = {}) {
  if (!row || !row.id) return null;
  if (row.status !== "active") return null;
  if (row.listing_type && row.listing_type !== "fixed") return null;
  if (Number(row.seller_is_demo) === 1 || Number(row.is_demo) === 1) return null;
  if (Number(row.seller_is_qa) > 0 || Number(row.is_qa) > 0) return null;
  if (row.review_state) return null;
  const ship = shippingOf(row);
  if (ship.pickup) return null;
  const keys = splitKeys(row.image_keys);
  if (!keys.length) return null;
  const sale = row.on_sale && Number(row.sale_price) > 0 ? Math.round(Number(row.sale_price)) : 0;
  const list = Math.round(Number(row.current_bid) || 0);
  const priceCents = sale && sale < list ? list : (list || Math.round(Number(row.effective_price_cents) || 0));
  if (priceCents <= 0) return null;
  const title = cut(row.title, 150);
  if (!title) return null;
  let description = cut(row.description, 5000);
  if (!description || description.toLowerCase() === title.toLowerCase()) {
    const bits = [title, row.brand, CATEGORY_LABEL.get(row.category), "sold secondhand on Lot-ly"].filter(Boolean);
    description = cut(bits.join(" · "), 5000);
  }
  const images = keys.map(imageUrlFor).filter(Boolean);
  const brand = clean(row.brand).slice(0, 70);
  const category = String(row.category || "").toLowerCase();
  // The seller's own choice wins; the title is only a guess for listings that have none.
  const gender = feedGenderOf(row.gender) || inferGender(row.title);
  const ageGroup = feedAgeOf(row.age_group, row.title) || inferAgeGroup(row.title, gender);
  const item = {
    id: String(row.id).slice(0, 50),
    title,
    description,
    link: origin + itemPath(row),
    image_link: images[0],
    additional_image_link: images.slice(1, 11),
    availability: "in_stock",
    price: money(priceCents),
    sale_price: sale && sale < list ? money(sale) : "",
    condition: feedCondition(row.condition),
    brand,
    // identifier_exists=no only when there is no brand (Lot-ly stores no GTIN or MPN).
    identifier_exists: brand ? "" : "no",
    google_product_category: GOOGLE_CATEGORY[category] || "",
    product_type: CATEGORY_LABEL.get(category) || clean(row.category),
    size: clean(row.size).slice(0, 100),
    color: clean(row.color).slice(0, 100),
    gender: APPAREL.has(category) || gender ? gender : "",
    age_group: APPAREL.has(category) || ageGroup ? ageGroup : "",
    shipping_cents: ship.cents,
    seller_name: clean(row.seller_name),
    seller_url: origin + shopPath({ id: row.seller_id, username: row.seller_username }),
  };
  return item;
}

// ---------- SQL ----------
export const feedWhereSql = () => [
  "l.status = 'active'",
  "l.listing_type = 'fixed'",
  "COALESCE(u.is_demo, 0) = 0",
  "COALESCE(u.is_qa, 0) = 0",
  "u.deleted_at IS NULL",
  "u.suspended_at IS NULL",
  `NOT ${awayHideSql("u")}`,
  "l.review_state IS NULL",
  "COALESCE(l.shipping_type, '') != 'pickup'",
  "l.image_keys IS NOT NULL AND TRIM(l.image_keys) != ''",
  "COALESCE(l.current_bid, 0) > 0",
  "NOT EXISTS (SELECT 1 FROM moderation_flags mf WHERE mf.subject_type = 'lot' AND mf.subject_id = l.id AND mf.status = 'open')",
  // Held for one buyer by an accepted offer: nobody else can buy it until that hold ends.
  "NOT EXISTS (SELECT 1 FROM reservations r WHERE r.lot_id = l.id AND r.status = 'active' AND r.scope = 'item' AND r.expires_at > CAST(strftime('%s','now') AS INTEGER))",
].join(" AND ");

export const FEED_SELECT = `l.id, l.seller_id, l.title, l.description, l.brand, l.category, l.condition, l.size, l.color, l.gender, l.age_group, l.listing_type,
  l.current_bid, l.effective_price_cents, l.status, l.image_keys, l.shipping_type, l.shipping_cents, l.review_state,
  u.name AS seller_name, u.username AS seller_username, u.is_demo AS seller_is_demo, u.is_qa AS seller_is_qa`;

export async function loadFeedItems(env, { page = 1, pageSize = FEED_PAGE_SIZE, origin = SITE_ORIGIN, now = Math.floor(Date.now() / 1000) } = {}) {
  const where = feedWhereSql();
  const countRow = await env.DB.prepare(`SELECT COUNT(*) AS n FROM lots l JOIN users u ON u.id = l.seller_id WHERE ${where}`).first();
  const total = Number(countRow && countRow.n) || 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const rows = [];
  const end = Math.min(total, page * pageSize);
  for (let offset = (page - 1) * pageSize; offset < end; offset += QUERY_CHUNK) {
    const limit = Math.min(QUERY_CHUNK, end - offset);
    const { results } = await env.DB.prepare(
      `SELECT ${FEED_SELECT} FROM lots l JOIN users u ON u.id = l.seller_id WHERE ${where} ORDER BY l.id LIMIT ? OFFSET ?`
    ).bind(limit, offset).all();
    rows.push(...(results || []));
  }
  try { await hydrateSales(env, rows, now); } catch (_e) { /* sale prices are optional */ }
  const items = rows.map((r) => mapFeedItem(r, { origin })).filter(Boolean);
  return { items, total, pages, page };
}

// ---------- Writers ----------
const g = (tag, value) => (value == null || value === "" ? "" : `<g:${tag}>${xmlEscape(value)}</g:${tag}>`);

export function googleItemXml(it) {
  const lines = [
    g("id", it.id),
    `<title>${xmlEscape(it.title)}</title>`,
    `<description>${xmlEscape(it.description)}</description>`,
    `<link>${xmlEscape(it.link)}</link>`,
    g("image_link", it.image_link),
    ...it.additional_image_link.map((u) => g("additional_image_link", u)),
    g("availability", "in_stock"),
    g("price", it.price),
    g("sale_price", it.sale_price),
    g("condition", it.condition),
    g("brand", it.brand),
    g("identifier_exists", it.identifier_exists),
    g("google_product_category", it.google_product_category),
    g("product_type", it.product_type),
    g("size", it.size),
    g("color", it.color),
    g("gender", it.gender),
    g("age_group", it.age_group),
    `<g:shipping><g:country>US</g:country><g:service>Standard</g:service><g:price>${xmlEscape(money(it.shipping_cents))}</g:price></g:shipping>`,
  ].filter(Boolean);
  return `    <item>\n      ${lines.join("\n      ")}\n    </item>`;
}

export function googleFeedXml(items, { origin = SITE_ORIGIN } = {}) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">\n  <channel>\n    <title>Lot-ly</title>\n    <link>${xmlEscape(origin)}/</link>\n    <description>Secondhand items for sale on Lot-ly</description>\n${items.map(googleItemXml).join("\n")}${items.length ? "\n" : ""}  </channel>\n</rss>\n`;
}

const CSV_COLUMNS = [
  "id", "title", "description", "link", "image_link", "additional_image_link", "availability", "price", "sale_price",
  "condition", "brand", "google_product_category", "product_type", "size", "color", "gender", "age_group",
];

export function csvFeed(items, { extra = [] } = {}) {
  const cols = [...CSV_COLUMNS, ...extra];
  const rows = [cols.join(",")];
  for (const it of items) {
    const rec = {
      ...it,
      availability: "in stock", // Pinterest and Meta want a space, Google wants an underscore
      additional_image_link: (it.additional_image_link || []).join(","),
      shipping: money(it.shipping_cents),
    };
    rows.push(cols.map((c) => csvCell(rec[c])).join(","));
  }
  return rows.join("\r\n") + "\r\n";
}

/** Meta cannot read WebP, GIF or AVIF: give those photos a JPEG address (only when the converter is on). */
export const withMetaImages = (items, opts = {}) => items.map((it) => ({
  ...it,
  image_link: metaImageUrl(it.image_link, opts),
  additional_image_link: (it.additional_image_link || []).map((u) => metaImageUrl(u, opts)),
}));

export function renderFeed(channel, items, opts = {}) {
  if (channel === "google") return googleFeedXml(items, opts);
  if (channel === "meta" || channel === "facebook") return csvFeed(opts.jpegImages ? withMetaImages(items) : items, { extra: [] });
  return csvFeed(items); // pinterest
}

// ---------- Route ----------
/** GET /api/feeds/{google.xml|pinterest.csv|meta.csv|facebook.csv}[?page=N] */
export async function handleProductFeedRoutes({ path, request, url, env }) {
  const img = await handleFeedImage({ path, request, env });
  if (img) return img;
  const m = path.match(/^\/api\/feeds\/(google\.xml|pinterest\.csv|meta\.csv|facebook\.csv)$/);
  if (!m || (request.method !== "GET" && request.method !== "HEAD")) return null;
  const channel = m[1].split(".")[0];
  const page = Math.max(1, Math.min(1000, Math.floor(Number(url.searchParams.get("page") || 1) || 1)));
  const built = await loadFeedItems(env, { page });
  if (page > built.pages) return new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });
  const body = renderFeed(channel, built.items, { jpegImages: jpegConverterOn(env) });
  return new Response(body, {
    status: 200,
    headers: {
      "content-type": FEEDS[channel].type,
      "cache-control": `public, max-age=${FEED_CACHE_SECONDS}`,
      "x-lotly-feed-items": String(built.items.length),
      "x-lotly-feed-pages": String(built.pages),
      "x-robots-tag": "noindex",
    },
  });
}
