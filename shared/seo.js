// Shared URL, Open Graph and JSON-LD helpers for the site Worker, API and SPA.
// No network, no secrets — safe to import anywhere.

export const CATEGORY_PAGES = [
  { slug: "fashion", label: "Fashion" },
  { slug: "shoes", label: "Shoes" },
  { slug: "electronics", label: "Electronics" },
  { slug: "home", label: "Home & Design" },
  { slug: "toys", label: "Toys & Kids" },
  { slug: "collectibles", label: "Collectibles" },
  { slug: "books", label: "Books" },
  { slug: "sports", label: "Sports" },
  { slug: "vintage", label: "Vintage" },
  { slug: "art", label: "Art" },
  { slug: "watches", label: "Watches" },
];

const CATEGORY_BY_SLUG = new Map(CATEGORY_PAGES.map((c) => [c.slug, c]));

export const UUID_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:-(.*))?$/i;

export const RESERVED_USERNAMES = new Set([
  "account", "admin", "api", "item", "items", "shop", "shops", "c", "seller", "sellers",
  "search", "help", "following", "watchlist", "privacy", "terms", "buyer-protection",
  "reset-password", "verify-email", "unsubscribe", "assets", "sitemap", "robots",
  "login", "register", "logout", "static", "www", "support", "about", "legal",
  "messages", "orders", "sell", "lot-ly", "lotly", "official", "home", "category",
]);

export const CONDITION_SCHEMA = {
  new_with_tags: "https://schema.org/NewCondition",
  new_without_tags: "https://schema.org/NewCondition",
  very_good: "https://schema.org/UsedCondition",
  good: "https://schema.org/UsedCondition",
  satisfactory: "https://schema.org/UsedCondition",
};

const CONDITION_ALIASES = {
  new: "new_with_tags",
  like_new: "very_good",
  fair: "satisfactory",
};

export function slugify(value, fallback = "item") {
  const s = String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return s || fallback;
}

export function categoryFromSlug(raw) {
  if (!raw) return null;
  const key = String(raw).trim().toLowerCase();
  return CATEGORY_BY_SLUG.get(key) || null;
}

export function categorySlugOf(lotOrLabel) {
  if (!lotOrLabel) return "";
  if (typeof lotOrLabel === "string") {
    const direct = categoryFromSlug(lotOrLabel);
    if (direct) return direct.slug;
    const lower = lotOrLabel.trim().toLowerCase();
    const byLabel = CATEGORY_PAGES.find((c) => c.label.toLowerCase() === lower || c.slug === lower);
    return byLabel ? byLabel.slug : slugify(lotOrLabel, "");
  }
  return categorySlugOf(lotOrLabel.category || "");
}

export function categoryPath(slug) {
  const cat = categoryFromSlug(slug) || { slug: slugify(slug, "category") };
  return `/c/${cat.slug}`;
}

export function itemSlug(lotOrTitle) {
  const title = typeof lotOrTitle === "string" ? lotOrTitle : (lotOrTitle && lotOrTitle.title) || "";
  return slugify(title, "item");
}

export function itemPath(lot) {
  if (!lot || !lot.id) return "/";
  return `/item/${lot.id}-${itemSlug(lot)}`;
}

export function itemIdFromParam(param) {
  const raw = String(param || "").trim();
  if (!raw) return "";
  const uuid = raw.match(UUID_RE);
  if (uuid) return uuid[1];
  return raw;
}

export function matchesItemParam(lot, param) {
  if (!lot || !lot.id || param == null || param === "") return false;
  const raw = String(param);
  if (raw === lot.id) return true;
  if (raw === `${lot.id}-${itemSlug(lot)}`) return true;
  if (raw.startsWith(lot.id + "-")) return true;
  return false;
}

export function shopPath(seller) {
  if (!seller) return "/";
  const username = seller.username || seller.seller_username;
  if (username) return `/shop/${encodeURIComponent(username)}`;
  const id = seller.id || seller.seller_id;
  return id ? `/seller/${encodeURIComponent(id)}` : "/";
}

export function isReservedUsername(name) {
  const s = String(name || "").trim().toLowerCase();
  return !s || RESERVED_USERNAMES.has(s);
}

export function suggestUsernameBase(name, email) {
  const fromName = slugify((name || "").trim(), "");
  const fromEmail = slugify(String(email || "").split("@")[0] || "", "");
  const base = (fromName || fromEmail || "shop").slice(0, 24);
  if (isReservedUsername(base) || base.length < 2) return "shop";
  return base;
}

export function normalizeConditionId(raw) {
  if (raw == null || raw === "") return null;
  const key = String(raw).trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (CONDITION_SCHEMA[key]) return key;
  if (CONDITION_ALIASES[key]) return CONDITION_ALIASES[key];
  return null;
}

export function conditionSchemaUrl(raw) {
  const id = normalizeConditionId(raw);
  return id ? CONDITION_SCHEMA[id] : "https://schema.org/UsedCondition";
}

export function offerAvailability(lot) {
  const status = lot && lot.status;
  if (!status || status === "active") {
    // Held for one buyer by an accepted offer: others cannot buy it until the hold ends.
    const held = Number(lot && lot.held_units) || 0;
    const units = lot && lot.quantity != null ? Number(lot.quantity) : 1;
    if (held > 0 && held >= Math.max(1, units || 1)) return "https://schema.org/OutOfStock";
    return "https://schema.org/InStock";
  }
  if (status === "sold") return "https://schema.org/SoldOut";
  return "https://schema.org/OutOfStock";
}

export function priceAmount(cents) {
  return (Number(cents || 0) / 100).toFixed(2);
}

export function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function compactText(s, max = 240) {
  const out = String(s || "").replace(/\s+/g, " ").trim();
  if (!max || out.length <= max) return out;
  // Cut on a word boundary and end with "…" so search snippets and share cards never stop mid-word.
  let cut = out.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  if (space > max * 0.6) cut = cut.slice(0, space);
  return cut.replace(/[\s,;:.·—-]+$/, "") + "…";
}

/** The price a buyer actually pays: sale price when a shop-wide sale is on, otherwise the list price. */
export function offerPriceCents(lot) {
  if (!lot) return 0;
  const sale = lot.sale_price != null ? Number(lot.sale_price) : NaN;
  if (Number.isFinite(sale) && sale > 0) return Math.round(sale);
  const effective = lot.effective_price_cents != null ? Number(lot.effective_price_cents) : NaN;
  if (Number.isFinite(effective) && effective > 0) return Math.round(effective);
  return Math.round(Number(lot.current_bid || 0)) || 0;
}

const CONDITION_LABELS = {
  new_with_tags: "New with tags",
  new_without_tags: "New without tags",
  very_good: "Very good",
  good: "Good",
  satisfactory: "Satisfactory",
};

export function conditionLabel(raw) {
  const id = normalizeConditionId(raw);
  if (id && CONDITION_LABELS[id]) return CONDITION_LABELS[id];
  const s = String(raw || "").trim();
  if (!s) return "";
  return s.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Open Graph product:condition — new, used, or refurbished. */
export function productConditionOg(raw) {
  const id = normalizeConditionId(raw);
  if (id === "new_with_tags" || id === "new_without_tags") return "new";
  return raw ? "used" : "";
}

export function itemIsSold(lot) {
  if (!lot) return false;
  if (lot.status === "sold") return true;
  if (lot.status === "ended" && lot.closed_reason && lot.closed_reason !== "no_bids" && lot.closed_reason !== "reserve_not_met") return true;
  return false;
}

export function itemIsHidden(lot, extra = {}) {
  if (extra.removed || extra.qaHidden) return true;
  if (!lot) return true;
  const s = lot.status;
  return s === "deleted" || s === "hidden" || s === "removed";
}

/**
 * Server-injected share tags for an item page.
 * Sold items say "Sold" in the title. Hidden, removed and QA listings get a plain
 * unavailable title and noindex. Callers HTML-escape these values before injecting.
 */
export function shareItemTags(lot, { url, image, removed, qaHidden } = {}) {
  const hidden = itemIsHidden(lot, { removed, qaHidden });
  if (hidden) {
    return {
      title: "This listing is no longer available | Lot-ly",
      description: "This listing is no longer available on Lot-ly. See similar items.",
      url: url || "",
      image,
      type: "product",
      robots: "noindex, follow",
      sold: false,
      hidden: true,
    };
  }
  const titleText = (lot && lot.title) || "Listing";
  const cents = offerPriceCents(lot);
  const price = `$${priceAmount(cents)}`;
  const cond = conditionLabel(lot && lot.condition);
  const condOg = productConditionOg(lot && lot.condition);
  const sold = itemIsSold(lot);
  const ended = lot && lot.status === "ended" && !sold;
  const kind = lot && lot.listing_type === "fixed" ? "Buy now" : "Auction";
  const from = lot && lot.seller_name ? `from ${lot.seller_name}` : "";
  if (sold) {
    return {
      title: `Sold — ${titleText} | Lot-ly`,
      description: compactText(`Sold${cents ? " for " + price : ""}${cond ? " · " + cond : ""}${from ? " · " + from : ""}. See similar items on Lot-ly.`),
      url: url || "",
      image,
      type: "product",
      price,
      priceAmount: priceAmount(cents),
      condition: cond,
      productCondition: condOg,
      sold: true,
      hidden: false,
    };
  }
  if (ended) {
    return {
      title: `Ended — ${titleText} | Lot-ly`,
      description: compactText(`This auction has ended${cond ? " · " + cond : ""}${from ? " · " + from : ""}. See similar items on Lot-ly.`),
      url: url || "",
      image,
      type: "product",
      price,
      priceAmount: priceAmount(cents),
      condition: cond,
      productCondition: condOg,
      robots: "noindex, follow",
      sold: false,
      hidden: false,
    };
  }
  const bits = [kind + " for " + price, cond, lot && lot.brand, lot && lot.size && ("Size " + lot.size), from].filter(Boolean);
  const rest = compactText(lot && lot.description, 200);
  return {
    title: `${titleText} — ${price} | Lot-ly`,
    description: compactText(bits.join(" · ") + (rest ? ". " + rest : " on Lot-ly, a secondhand marketplace.")),
    url: url || "",
    image,
    type: "product",
    price,
    priceAmount: priceAmount(cents),
    condition: cond,
    productCondition: condOg,
    sold: false,
    hidden: false,
  };
}

export const SITEMAP_PAGE_SIZE = 4500;
export const SITEMAP_CACHE_CONTROL = "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400";
export const SEO_HTML_CACHE_CONTROL = "public, max-age=60, s-maxage=300, stale-while-revalidate=60";
export const SEO_LOOKUP_TTL_SECONDS = 180;

export function parseSitemapRequest(pathname, searchParams) {
  const path = (pathname || "/").replace(/\/+$/, "") || "/";
  const pageParam = searchParams && typeof searchParams.get === "function" ? searchParams.get("page") : (searchParams && searchParams.page);
  if (path === "/sitemap.xml") {
    const p = Math.floor(Number(pageParam || 1) || 1);
    return { name: "sitemap", page: p >= 1 ? p : 1, isIndex: true };
  }
  const m = path.match(/^\/sitemap-(\d+)\.xml$/);
  if (m) return { name: "sitemap", page: Math.max(1, Number(m[1])), isIndex: false };
  return null;
}

export function sitemapLastmod(t) {
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0) return "";
  const ms = n > 1e12 ? n : n * 1000;
  try { return new Date(ms).toISOString(); } catch { return ""; }
}

export function buildUrlsetXml(urls, escape = escapeHtml) {
  const body = (urls || []).map((u) => {
    const last = u.lastmod
      ? (typeof u.lastmod === "string" && /T/.test(u.lastmod) ? u.lastmod : sitemapLastmod(u.lastmod))
      : "";
    return `  <url>\n    <loc>${escape(u.loc)}</loc>${last ? `\n    <lastmod>${escape(last)}</lastmod>` : ""}\n    <changefreq>${escape(u.changefreq || "weekly")}</changefreq>\n    <priority>${escape(u.priority || "0.5")}</priority>\n  </url>`;
  }).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}

export function buildSitemapIndexXml(sitemaps, escape = escapeHtml) {
  const body = (sitemaps || []).map((u) => {
    const last = u.lastmod || "";
    return `  <sitemap>\n    <loc>${escape(u.loc)}</loc>${last ? `\n    <lastmod>${escape(last)}</lastmod>` : ""}\n  </sitemap>`;
  }).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</sitemapindex>\n`;
}

export function sitemapIndexLocs(origin, pages) {
  const base = String(origin || "").replace(/\/$/, "");
  const n = Math.max(1, Number(pages) || 1);
  return Array.from({ length: n }, (_, i) => ({ loc: `${base}/sitemap-${i + 1}.xml` }));
}

export function isUnavailableLot(lot) {
  if (!lot) return true;
  const s = lot.status;
  return s === "sold" || s === "ended" || s === "deleted" || s === "hidden" || s === "removed";
}

export function unavailableCopy(lot) {
  const s = lot && lot.status;
  if (s === "sold" && lot.quantity != null) return "Sold out"; // Feature 41: every unit of a stocked listing sold
  if (s === "sold" || s === "deleted" || s === "hidden" || s === "removed") return "This item has sold";
  if (s === "ended") {
    if (lot.closed_reason === "no_bids") return "This item has ended";
    if (lot.closed_reason === "reserve_not_met") return "This item has ended";
    return "This item has ended";
  }
  return "This item has sold";
}

/** All photos of a listing as absolute img.lot-ly.com URLs (originals, which are the largest copies). */
export function lotImageUrls(keys, imgOrigin = "https://img.lot-ly.com") {
  const legacy = /^https?:\/\/[^/]*(?:workers\.dev|lot-ly\.com)\/api\/image\/([^?#]+)/i;
  return String(keys || "").split(",").map((k) => k.trim()).filter(Boolean).map((k) => {
    if (/^https?:\/\//i.test(k)) {
      const m = k.match(legacy);
      return m ? `${imgOrigin}/${m[1]}` : k;
    }
    return `${imgOrigin}/${encodeURIComponent(k)}`;
  });
}

export function productJsonLd(lot, { url, image, images, origin } = {}) {
  const name = String((lot && lot.title) || "Listing");
  const description = compactText((lot && lot.description) || name, 500);
  const offerUrl = url || "";
  const img = image || undefined;
  const brand = lot && lot.brand ? { "@type": "Brand", "name": String(lot.brand) } : undefined;
  const category = lot && lot.category ? String(lot.category) : undefined;
  const condition = conditionSchemaUrl(lot && lot.condition);
  const sellerName = lot && (lot.seller_name || lot.seller_username);
  const base = String(origin || (offerUrl.match(/^https?:\/\/[^/]+/) || [""])[0] || "").replace(/\/$/, "");
  const seller = sellerName ? {
    "@type": "Person",
    name: String(sellerName),
    ...(base && lot.seller_id ? { url: base + shopPath({ id: lot.seller_id, username: lot.seller_username }) } : {}),
  } : undefined;
  const offer = {
    "@type": "Offer",
    url: offerUrl,
    price: priceAmount(offerPriceCents(lot)),
    priceCurrency: "USD",
    availability: offerAvailability(lot),
    itemCondition: condition,
    seller,
  };
  const gallery = Array.isArray(images) ? images.filter(Boolean) : [];
  const imgOut = gallery.length > 1 ? gallery : (gallery[0] || img);
  const product = {
    "@context": "https://schema.org",
    "@type": "Product",
    name,
    description,
    sku: lot && lot.id ? String(lot.id) : undefined,
    url: offerUrl || undefined,
    image: imgOut,
    category,
    brand,
    itemCondition: condition,
    offers: offer,
  };
  return product;
}

export function breadcrumbJsonLd(items) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: (items || []).map((it, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: it.name,
      item: it.item,
    })),
  };
}

export function itemBreadcrumbs(lot, origin) {
  const base = String(origin || "").replace(/\/$/, "");
  const crumbs = [{ name: "Home", item: `${base}/` }];
  const slug = categorySlugOf(lot);
  const cat = categoryFromSlug(slug);
  if (cat) crumbs.push({ name: cat.label, item: `${base}${categoryPath(cat.slug)}` });
  crumbs.push({ name: String((lot && lot.title) || "Listing"), item: `${base}${itemPath(lot)}` });
  return breadcrumbJsonLd(crumbs);
}

export function shopBreadcrumbs(seller, origin) {
  const base = String(origin || "").replace(/\/$/, "");
  const name = (seller && (seller.name || seller.username)) || "Shop";
  return breadcrumbJsonLd([
    { name: "Home", item: `${base}/` },
    { name, item: `${base}${shopPath(seller)}` },
  ]);
}

export function categoryBreadcrumbs(slug, origin) {
  const base = String(origin || "").replace(/\/$/, "");
  const cat = categoryFromSlug(slug) || { slug, label: slug };
  return breadcrumbJsonLd([
    { name: "Home", item: `${base}/` },
    { name: cat.label, item: `${base}${categoryPath(cat.slug)}` },
  ]);
}

export function parseSeoPath(pathname) {
  const path = (pathname || "/").replace(/\/+$/, "") || "/";
  let m;
  if ((m = path.match(/^\/item\/([^/]+)$/))) {
    const param = decodeURIComponent(m[1]);
    return { name: "item", param, id: itemIdFromParam(param) };
  }
  if ((m = path.match(/^\/shop\/([^/]+)$/))) return { name: "shop", id: decodeURIComponent(m[1]) };
  if ((m = path.match(/^\/seller\/([^/]+)$/))) return { name: "seller", id: decodeURIComponent(m[1]) };
  if ((m = path.match(/^\/c\/([^/]+)$/))) return { name: "category", category: decodeURIComponent(m[1]).toLowerCase() };
  return null;
}

export function robotsTxt(origin) {
  const sitemap = `${String(origin || "").replace(/\/$/, "")}/sitemap.xml`;
  return [
    "User-agent: *",
    "Allow: /",
    "Disallow: /account",
    "Disallow: /account/",
    "Disallow: /admin",
    "Disallow: /admin/",
    "Disallow: /api",
    "Disallow: /api/",
    "Disallow: /cart",
    "Disallow: /cart/",
    "Disallow: /checkout",
    "Disallow: /checkout/",
    "Disallow: /reset-password",
    "Disallow: /verify-email",
    "Disallow: /unsubscribe",
    `Sitemap: ${sitemap}`,
    "",
  ].join("\n");
}

export function assertProductJsonLd(data) {
  const issues = [];
  if (!data || data["@type"] !== "Product") issues.push("missing Product @type");
  if (data && data["@context"] !== "https://schema.org") issues.push("missing schema.org context");
  if (!data || !data.name) issues.push("missing name");
  const offer = data && data.offers;
  if (!offer || offer["@type"] !== "Offer") issues.push("missing Offer");
  if (offer) {
    if (offer.price == null || offer.price === "") issues.push("missing price");
    if (offer.priceCurrency !== "USD") issues.push("missing or non-USD currency");
    if (!offer.availability) issues.push("missing availability");
    if (!offer.itemCondition) issues.push("missing offer itemCondition");
  }
  if (data && !data.itemCondition) issues.push("missing product itemCondition");
  return issues;
}

export function assertBreadcrumbJsonLd(data) {
  const issues = [];
  if (!data || data["@type"] !== "BreadcrumbList") issues.push("missing BreadcrumbList @type");
  const el = (data && data.itemListElement) || [];
  if (el.length < 2) issues.push("need at least Home and the page");
  el.forEach((item, i) => {
    if (item["@type"] !== "ListItem") issues.push(`item ${i} missing ListItem`);
    if (item.position !== i + 1) issues.push(`item ${i} has position ${item.position}`);
    if (!item.name) issues.push(`item ${i} missing name`);
    if (!item.item) issues.push(`item ${i} missing item url`);
  });
  return issues;
}
