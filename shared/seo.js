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
  if (!status || status === "active") return "https://schema.org/InStock";
  if (status === "sold") return "https://schema.org/SoldOut";
  return "https://schema.org/OutOfStock";
}

export function priceAmount(cents) {
  return (Number(cents || 0) / 100).toFixed(2);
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

export function productJsonLd(lot, { url, image } = {}) {
  const name = String((lot && lot.title) || "Listing");
  const description = String((lot && lot.description) || name).slice(0, 500);
  const offerUrl = url || "";
  const img = image || undefined;
  const brand = lot && lot.brand ? { "@type": "Brand", "name": String(lot.brand) } : undefined;
  const category = lot && lot.category ? String(lot.category) : undefined;
  const condition = conditionSchemaUrl(lot && lot.condition);
  const offer = {
    "@type": "Offer",
    url: offerUrl,
    price: priceAmount(lot && lot.current_bid),
    priceCurrency: "USD",
    availability: offerAvailability(lot),
    itemCondition: condition,
  };
  const product = {
    "@context": "https://schema.org",
    "@type": "Product",
    name,
    description,
    sku: lot && lot.id ? String(lot.id) : undefined,
    url: offerUrl || undefined,
    image: img,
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
