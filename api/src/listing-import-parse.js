// Listing import (Feature 66): pure helpers. URL allowlist, SSRF guards, HTML metadata parsing, label mapping.
// No network and no DB here so the parsers can be tested against saved HTML fixtures.
import { normalizeCondition, normalizeColor, SIZE_SETS } from "./catalog.js";

export const IMPORT_MAX_LINKS = 10;
export const IMPORT_PER_HOUR = 20;

/** The only sites sellers can import from. `path` must match the path of ONE listing page (not a shop or search page). */
export const IMPORT_SITES = [
  { id: "poshmark", label: "Poshmark", hosts: ["poshmark.com"], path: /^\/listing\/[^/]+/i },
  { id: "mercari", label: "Mercari", hosts: ["mercari.com"], path: /^\/(?:[a-z]{2}\/)?item\/[^/]+/i },
  { id: "depop", label: "Depop", hosts: ["depop.com"], path: /^\/(?:[a-z]{2}\/)?products\/[^/]+/i },
  { id: "ebay", label: "eBay", hosts: ["ebay.com"], path: /^\/itm\/(?:[^/]+\/)?\d{9,15}/i },
  { id: "etsy", label: "Etsy", hosts: ["etsy.com"], path: /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?listing\/\d+/i },
  { id: "vinted", label: "Vinted", hosts: ["vinted.com"], path: /^\/(?:[a-z]{2}\/)?items\/\d+/i },
];

/** Where each site serves its photos. Photo URLs outside these hosts are ignored. */
const IMAGE_HOSTS = [
  "cloudfront.net", "poshmark.com", "mercdn.net", "mercari.com", "depop.com", "ebayimg.com", "ebay.com",
  "etsystatic.com", "etsy.com", "vinted.net", "vinted.com",
];

const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const hostMatches = (host, suffix) => host === suffix || host.endsWith("." + suffix);

/** True for anything that must never be fetched: IP literals, single-label hosts, localhost, internal suffixes. */
export const isUnsafeHost = (host) => {
  const h = String(host || "").toLowerCase();
  if (!h || h.length > 253) return true;
  if (h.includes(":") || h.startsWith("[") || h.endsWith("]")) return true; // IPv6 literal or port
  if (IPV4.test(h) || /^0x[0-9a-f]+$/i.test(h) || /^\d+$/.test(h)) return true; // IPv4, hex, or decimal IP forms
  if (!h.includes(".")) return true;
  if (/\.(?:local|localhost|internal|lan|home|corp|intranet|arpa)$/.test(h)) return true;
  return !/^[a-z0-9.-]+$/.test(h);
};

const strictUrl = (raw) => {
  let u;
  try { u = new URL(String(raw || "").trim()); } catch (_e) { return null; }
  if (u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== "443") return null;
  if (isUnsafeHost(u.hostname)) return null;
  return u;
};

/** Validate a link the seller pasted. Returns { ok, url, site } or { error, code }. */
export const parseImportUrl = (raw) => {
  const text = String(raw == null ? "" : raw).trim();
  if (!text) return { error: "Paste a link to your listing.", code: "empty" };
  if (text.length > 800) return { error: "That link is too long.", code: "bad_url" };
  if (/^http:\/\//i.test(text)) return { error: "Only secure (https) links can be imported.", code: "not_https" };
  const u = strictUrl(text);
  if (!u) return { error: "That doesn't look like a valid https link.", code: "bad_url" };
  const host = u.hostname.toLowerCase();
  const site = IMPORT_SITES.find((s) => s.hosts.some((h) => hostMatches(host, h)));
  if (!site) return { error: "We can import from Poshmark, Mercari, Depop, eBay, Etsy and Vinted.", code: "site_not_supported" };
  if (!site.path.test(u.pathname)) return { error: `Paste the link to one ${site.label} listing, not a shop or search page.`, code: "not_a_listing" };
  u.hash = "";
  return { ok: true, url: u.toString(), site };
};

/** Redirect targets and photo URLs get the same checks. `kind` is "page" (listing sites) or "image" (their photo hosts). */
export const allowedFetchUrl = (raw, kind) => {
  const u = strictUrl(raw);
  if (!u) return null;
  const host = u.hostname.toLowerCase();
  const list = kind === "image" ? IMAGE_HOSTS : IMPORT_SITES.flatMap((s) => s.hosts);
  return list.some((h) => hostMatches(host, h)) ? u : null;
};

// ---- HTML reading ----
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "\u2019", lsquo: "\u2018", ldquo: "\u201c", rdquo: "\u201d", ndash: "\u2013", mdash: "\u2014", hellip: "\u2026" };
export const decodeEntities = (s) => String(s == null ? "" : s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, g) => {
  if (g[0] === "#") {
    const code = g[1] === "x" || g[1] === "X" ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
    try { return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m; } catch (_e) { return m; }
  }
  const v = ENTITIES[g.toLowerCase()];
  return v == null ? m : v;
});

const attrsOf = (tag) => {
  const out = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(tag))) out[m[1].toLowerCase()] = decodeEntities(m[2] != null ? m[2] : m[3]);
  return out;
};

/** All <meta> tags as { key: [values] }, keyed by property / name / itemprop (lower case). */
export const readMeta = (html) => {
  const meta = {};
  const re = /<meta\b[^>]*>/gi;
  let m;
  let guard = 0;
  while ((m = re.exec(html)) && guard++ < 600) {
    const a = attrsOf(m[0]);
    const key = (a.property || a.name || a.itemprop || "").toLowerCase();
    if (!key || a.content == null) continue;
    (meta[key] = meta[key] || []).push(a.content);
  }
  return meta;
};

const firstMeta = (meta, ...keys) => {
  for (const k of keys) if (meta[k] && meta[k].length && String(meta[k][0]).trim()) return String(meta[k][0]).trim();
  return "";
};

/** schema.org Product-like objects from every JSON-LD block (flattening @graph and arrays). */
export const readJsonLdProducts = (html) => {
  const out = [];
  const re = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  let guard = 0;
  while ((m = re.exec(html)) && guard++ < 30) {
    let data;
    try { data = JSON.parse(m[1].trim()); } catch (_e) { continue; }
    const stack = [data];
    let n = 0;
    while (stack.length && n++ < 200) {
      const node = stack.pop();
      if (Array.isArray(node)) { stack.push(...node); continue; }
      if (!node || typeof node !== "object") continue;
      if (node["@graph"]) stack.push(node["@graph"]);
      const t = [].concat(node["@type"] || []).map((x) => String(x).toLowerCase());
      if (t.some((x) => x === "product" || x === "individualproduct" || x === "productgroup")) out.push(node);
    }
  }
  return out;
};

const textOf = (v) => {
  if (v == null) return "";
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return textOf(v[0]);
  if (typeof v === "object") return textOf(v.name || v["@value"] || "");
  return "";
};

const cleanText = (s, max) => decodeEntities(String(s || "")).replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);

const SITE_SUFFIX = /\s*[|\u2013\u2014-]\s*(?:poshmark|mercari|depop|ebay|etsy|vinted)[^|]*$/i;
const cleanTitle = (s) => cleanText(String(s || "").replace(SITE_SUFFIX, "").replace(/^\s*Buy\s+/i, "").replace(/\s+for sale on (?:ebay|etsy)\b.*$/i, ""), 100).replace(/\s+/g, " ");

const offerOf = (p) => {
  const o = p && p.offers;
  const first = Array.isArray(o) ? o[0] : o;
  if (!first || typeof first !== "object") return null;
  if (first.offers) return offerOf({ offers: first.offers });
  return first;
};

/** "12.50", "$1,299.00", 12.5 -> cents, or null. */
export const priceToCents = (v) => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(n) || n <= 0 || n > 100000) return null;
  return Math.round(n * 100);
};

const imageUrlOf = (v) => {
  if (!v) return [];
  if (typeof v === "string") return [v];
  if (Array.isArray(v)) return v.flatMap(imageUrlOf);
  if (typeof v === "object") return imageUrlOf(v.contentUrl || v.url || v["@id"] || "");
  return [];
};

/** Ask each site's CDN for a larger copy of a thumbnail when the pattern is known. */
export const upsizeImage = (url) => {
  return String(url)
    .replace(/(i\.ebayimg\.com\/(?:thumbs\/)?images\/g\/[^/]+\/)s-l\d+\./, "$1s-l1600.")
    .replace(/(i\.etsystatic\.com\/.+\/)il_\d+x(?:\d+|N)\//, "$1il_1140xN/")
    .replace(/(i\.etsystatic\.com\/.+\/il_)\d+x(?:\d+|N)\./, "$11140xN.")
    .replace(/(di2ponv0v5otw\.cloudfront\.net\/posts\/.+\/)[ms]_(?!wp_)/, "$1l_");
};

/** Poshmark pages carry every photo of the listing in their data; the schema block only has the first. */
const poshmarkImages = (html, listingId) => {
  if (!listingId || !/^[0-9a-f]{24}$/i.test(listingId)) return [];
  const re = new RegExp(`https:(?:\\\\u002F|\\\\/|/){2}di2ponv0v5otw\\.cloudfront\\.net(?:\\\\u002F|\\\\/|/)posts(?:\\\\u002F|\\\\/|/)\\d{4}(?:\\\\u002F|\\\\/|/)\\d{2}(?:\\\\u002F|\\\\/|/)\\d{2}(?:\\\\u002F|\\\\/|/)${listingId}(?:\\\\u002F|\\\\/|/)l_([0-9a-f]{24})\\.(?:jpe?g|png)`, "gi");
  const seen = new Set();
  const out = [];
  let m;
  while ((m = re.exec(html)) && out.length < 20) {
    if (seen.has(m[1].toLowerCase())) continue;
    seen.add(m[1].toLowerCase());
    out.push(m[0].replace(/\\u002F/gi, "/").replace(/\\\//g, "/"));
  }
  return out;
};

/** Vinted marks each photo of the item with data-testid="item-photo-N"; other f800 images on the page belong to other items. */
const vintedImages = (html) => {
  const out = [];
  const re = /data-testid="item-photo-\d+"[^>]*>\s*<img\b[^>]*?\bsrc="([^"]+)"/gi;
  let m;
  while ((m = re.exec(html)) && out.length < 20) out.push(m[1]);
  return out;
};

// ---- Mapping to Lot-ly's labels. Only fill a field when the page is clear about it. ----
export const mapCondition = ({ schemaCondition, text }) => {
  const t = String(text || "").toLowerCase();
  if (/\bnwt\b|new with (?:tags?|box)|brand new with tags?|bnwt/.test(t)) return "new_with_tags";
  if (/\bnwot\b|new without tags?|new without box|brand new without/.test(t)) return "new_without_tags";
  const sc = String(schemaCondition || "").toLowerCase();
  if (/like new|very good|excellent|mint/.test(t) && !/not (?:like new|excellent)/.test(t)) return "very_good";
  const direct = normalizeCondition(String(schemaCondition || "").replace(/^.*\//, "").replace(/condition$/i, ""));
  if (direct && direct !== "new_with_tags") return direct;
  if (/refurbished/.test(sc)) return "very_good";
  if (/damaged/.test(sc)) return "satisfactory";
  return "";
};

// One keyword list per Lot-ly category. A category is only chosen when exactly one list clearly wins.
const CATEGORY_WORDS = {
  shoes: ["sneaker", "sneakers", "boots", "boot", "heels", "sandals", "loafers", "slippers", "flats", "pumps", "cleats", "shoes", "shoe", "clogs", "oxfords"],
  watches: ["watch", "watches", "chronograph", "wristwatch", "smartwatch"],
  books: ["paperback", "hardcover", "novel", "textbook", "book", "books", "cookbook"],
  electronics: ["iphone", "ipad", "macbook", "laptop", "headphones", "earbuds", "airpods", "camera", "playstation", "xbox", "nintendo", "speaker", "tablet", "monitor", "charger", "console", "smartphone", "electronics"],
  toys: ["toy", "toys", "lego", "doll", "plush", "puzzle", "board game", "baby", "toddler", "kids", "boys", "girls", "infant", "stroller", "crib"],
  collectibles: ["collectible", "collectable", "figurine", "funko", "trading card", "pokemon", "memorabilia", "coin"],
  vintage: ["vintage", "antique", "retro", "mid-century", "mid century"],
  art: ["painting", "print", "sculpture", "artwork", "canvas", "poster", "illustration", "lithograph"],
  sports: ["golf", "tennis", "yoga", "bicycle", "fitness", "baseball", "basketball", "football", "hockey", "camping", "fishing", "skateboard", "dumbbell"],
  home: ["candle", "vase", "lamp", "rug", "pillow", "blanket", "kitchen", "mug", "plate", "bowl", "furniture", "decor", "curtain", "cookware", "bedding", "towel"],
  fashion: ["dress", "jeans", "shirt", "tee", "t-shirt", "blouse", "jacket", "coat", "hoodie", "sweater", "skirt", "pants", "shorts", "leggings", "cardigan", "handbag", "purse", "scarf", "jumpsuit", "romper", "blazer", "bodysuit", "tank", "denim", "bag", "tote"],
};

export const mapCategory = ({ breadcrumb, title, tags }) => {
  const score = {};
  const add = (text, weight) => {
    const t = " " + String(text || "").toLowerCase().replace(/[^a-z0-9\- ]+/g, " ") + " ";
    for (const [cat, words] of Object.entries(CATEGORY_WORDS)) {
      for (const w of words) if (t.includes(" " + w + " ")) score[cat] = (score[cat] || 0) + weight;
    }
  };
  add(breadcrumb, 3);
  add(tags, 2);
  add(title, 2);
  const ranked = Object.entries(score).sort((a, b) => b[1] - a[1]);
  if (!ranked.length) return "";
  if (ranked.length > 1 && ranked[0][1] - ranked[1][1] < 2) return ""; // two candidates close together: let the seller choose
  if (ranked[0][1] < 2) return "";
  return ranked[0][0];
};

const KNOWN_SIZES = (() => {
  const m = new Map();
  for (const set of Object.values(SIZE_SETS)) for (const s of set.sizes) m.set(s.toLowerCase(), s);
  return m;
})();

export const mapSize = (raw) => {
  const s = String(raw || "").trim();
  if (!s) return "";
  const k = s.toLowerCase().replace(/^(?:us|size)\s*/, "").trim();
  return KNOWN_SIZES.get(s.toLowerCase()) || KNOWN_SIZES.get("us " + k) || KNOWN_SIZES.get(k) || "";
};

/** Read one listing page. Returns plain fields; anything the page doesn't clearly say is "" / null. */
export const parseListingHtml = (html, { siteId, url } = {}) => {
  const src = String(html || "");
  const meta = readMeta(src);
  const products = readJsonLdProducts(src);
  const p = products[0] || null;
  const offer = offerOf(p);

  const titleTag = (/<title[^>]*>([\s\S]*?)<\/title>/i.exec(src) || [])[1];
  const title = cleanTitle(textOf(p && p.name) || firstMeta(meta, "og:title", "twitter:title") || titleTag || "");
  let description = cleanText(textOf(p && p.description) || firstMeta(meta, "og:description", "twitter:description", "description"), 2000);
  if (siteId === "poshmark" && !p) description = description.replace(/^Shop .*? closet or find the perfect look from millions of stylists\. Fast shipping and buyer protection\.\s*/i, "");

  const brand = cleanText(textOf(p && p.brand) || firstMeta(meta, "product:brand", "og:brand", "brand"), 60);

  const priceRaw = (offer && (offer.price != null ? offer.price : offer.lowPrice)) ?? firstMeta(meta, "product:price:amount", "og:price:amount", "price");
  const currency = String((offer && offer.priceCurrency) || firstMeta(meta, "product:price:currency", "og:price:currency", "pricecurrency") || "").toUpperCase();
  const priceCents = priceToCents(priceRaw);
  const usd = !currency || currency === "USD";

  const sizeRaw = textOf(p && p.size) || (Array.isArray(p && p.additionalProperty) ? textOf((p.additionalProperty.find((x) => /size/i.test(textOf(x && x.name))) || {}).value) : "");
  const colorRaw = textOf(p && p.color) || firstMeta(meta, "product:color");

  const crumbs = [];
  if (p && p.category) crumbs.push(textOf(p.category).replace(/[<>/]+/g, " "));
  const tags = [textOf(p && p.keywords), firstMeta(meta, "keywords")].filter(Boolean).join(" ");
  for (const m of src.matchAll(/"@type"\s*:\s*"ListItem"[^}]*?"name"\s*:\s*"([^"]{1,60})"/g)) crumbs.push(decodeEntities(m[1]));

  const schemaCondition = textOf(offer && offer.itemCondition) || firstMeta(meta, "product:condition", "og:condition");
  const condition = mapCondition({ schemaCondition, text: title + " " + description.slice(0, 400) });
  const category = mapCategory({ breadcrumb: crumbs.join(" "), title, tags });

  // Photos
  let images = [];
  const listingId = (/\/listing\/(?:[^/]*-)?([0-9a-f]{24})\/?$/i.exec(String(url || "").split("?")[0]) || [])[1];
  if (siteId === "poshmark") images = poshmarkImages(src, listingId);
  const first = imageUrlOf(p && p.image).concat(meta["og:image"] || []);
  if (siteId === "vinted") images = first.slice(0, 1).concat(vintedImages(src));
  images = images.concat(imageUrlOf(p && p.image), meta["og:image"] || [], meta["og:image:secure_url"] || [], meta["twitter:image"] || [], meta["twitter:image:src"] || []);
  const seen = new Set();
  images = images
    .map((u) => decodeEntities(u).trim())
    .filter((u) => /^https:\/\//i.test(u) && allowedFetchUrl(u, "image"))
    .filter((u) => { const k = upsizeImage(u).split("?")[0].replace(/\/[sml]_(?:wp_)?/, "/x_"); if (seen.has(k)) return false; seen.add(k); return true; });

  return {
    title,
    description,
    brand,
    price_cents: usd ? priceCents : null,
    price_other_currency: !usd && priceCents ? currency : "",
    condition,
    size: mapSize(sizeRaw),
    color: normalizeColor(colorRaw) || "",
    category,
    images,
  };
};
