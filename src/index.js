import {
  itemPath, shopPath, categoryPath, categoryFromSlug, CATEGORY_PAGES, lotImageUrls,
  productJsonLd, itemBreadcrumbs, shopBreadcrumbs, categoryBreadcrumbs,
  robotsTxt, parseSeoPath, escapeHtml, shareItemTags,
  SITEMAP_CACHE_CONTROL, SEO_HTML_CACHE_CONTROL, SEO_LOOKUP_TTL_SECONDS,
  parseSitemapRequest, buildUrlsetXml, buildSitemapIndexXml, sitemapIndexLocs, offerAvailability,
} from "../shared/seo.js";
import { helpSitemapPaths, helpStaticMeta } from "../shared/help.js";
import { appLinksResponse } from "./app-links.js";
import { srcSetFor, isStoredKey } from "../shared/image-src.js";
import { guardApi, boundedBody, classify, isProbePath, tooLargeResponse } from "./guard.js";

const API = "https://lot-ly-api.dean-holdings-fcc.workers.dev";
const PROD = "https://lot-ly.com";
const IMG_ORIGIN = "https://img.lot-ly.com"; // uploaded photos: R2 public domain, served without running a Worker

// The API Worker is reached through the API service binding (no extra billed request, and it works when the public
// workers.dev URL of the API is switched off). Without the binding (local dev) fall back to the public URL.
const apiFetch = (env, pathAndQuery, init = {}) => (env && env.API && typeof env.API.fetch === "function"
  ? env.API.fetch(new Request(PROD + pathAndQuery, init))
  : fetch(API + pathAndQuery, init));
// Branded 1200x630 share card (Hearth Market awning and tagline). Used for every page that has no listing photo.
const DEFAULT_IMAGE = `${PROD}/og-hearth.jpg`;
const DEFAULT_IMAGE_SIZE = { width: 1200, height: 630 };
const DEFAULT_DESC = "Buy and sell secondhand clothes, home goods, electronics and more on Lot-ly.";

const esc = escapeHtml;

const originOf = (url) => (url.hostname === "lot-ly.com" || url.hostname.endsWith(".lot-ly.com") ? url.origin : PROD);

const firstImage = (keys, width = 1200) => {
  const k = (keys || "").split(",").map((x) => x.trim()).filter(Boolean)[0];
  if (!k) return DEFAULT_IMAGE;
  if (/^https?:\/\//i.test(k)) {
    return k;
  }
  return `${IMG_ORIGIN}/${encodeURIComponent(k)}`;
};

const HERO_WIDTH = 800;

// The early item photo (mobile only) uses the same pre-made AVIF/WebP sizes as the app, and only on phones.
// Desktop hides it, so its <img> is a tiny inline placeholder there and nothing large is downloaded twice.
const BOOT_BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
const bootHero = (lot, heroUrl) => {
  const key = String((lot && lot.image_keys) || "").split(",").map((x) => x.trim()).filter(Boolean)[0] || "";
  const natW = Number(lot && lot.image_width) || 0;
  const natH = Number(lot && lot.image_height) || 0;
  const webp = isStoredKey(key) ? srcSetFor(IMG_ORIGIN, key, "webp", natW) : "";
  const mobile = "(max-width:899px)";
  const preload = webp
    ? `<link rel="preload" as="image" type="image/webp" imagesrcset="${esc(webp)}" imagesizes="100vw" media="${mobile}" fetchpriority="high" />\n`
    : (heroUrl ? `<link rel="preload" as="image" href="${esc(heroUrl)}" media="${mobile}" fetchpriority="high" />\n` : "");
  const dims = natW > 0 && natH > 0 ? ` width="${natW}" height="${natH}"` : ` width="800" height="800"`;
  const img = `<img src="${webp ? BOOT_BLANK : esc(heroUrl)}" alt=""${dims} fetchpriority="high" decoding="async" />`;
  const markup = webp
    ? `<picture>${webp ? `<source media="${mobile}" type="image/webp" srcset="${esc(webp)}" sizes="100vw" />` : ""}<source media="${mobile}" srcset="${esc(heroUrl)}" />${img}</picture>`
    : img;
  return { preload, markup };
};

const injectLotBoot = (html, payload, heroUrl, heroParts) => {
  if (!html || !payload) return html;
  const json = JSON.stringify(payload).replace(/</g, "\\u003c");
  const title = esc((payload.lot && payload.lot.title) || "");
  const parts = heroParts || { preload: heroUrl ? `<link rel="preload" as="image" href="${esc(heroUrl)}" fetchpriority="high" />\n` : "", markup: "" };
  const preload = parts.preload;
  if (preload) html = html.replace("</head>", `${preload}</head>`);
  const boot = `<script type="application/json" id="lot-boot">${json}</script>\n` + (heroUrl ? `<script src="/item-boot.js" defer></script>\n` : "");
  const shell = heroUrl
    ? `<style id="item-boot-photo-css">@media (max-width:899px){html.item-boot-open,body.item-boot-open{overflow:hidden}body.item-boot-open #main-content,body.item-boot-open .site-footer{visibility:hidden}#item-boot-photo{position:fixed;top:0;left:0;right:0;height:320px;z-index:301;overflow:hidden;background:#f5f5f5;pointer-events:none}#item-boot-photo picture{display:block;width:100%;height:100%}#item-boot-photo img{width:100%;height:100%;object-fit:cover;display:block}#item-boot-rest{position:fixed;top:320px;left:0;right:0;bottom:0;z-index:300;background:#fff;pointer-events:none}}@media (min-width:900px){#item-boot-photo,#item-boot-rest{display:none!important}}</style>\n<div id="item-boot-photo" aria-hidden="true">${parts.markup || `<img src="${esc(heroUrl)}" alt="" width="800" height="800" fetchpriority="high" decoding="async" />`}</div>\n<div id="item-boot-rest" aria-hidden="true"></div>\n`
    : "";
  if (shell) {
    html = html.replace("<body>", '<body class="item-boot-open">');
    html = html.replace("<html lang=\"en\"", '<html lang="en" class="item-boot-open"');
    html = html.replace("<body class=\"item-boot-open\">", "<body class=\"item-boot-open\">" + shell);
  }
  html = html.replace("</body>", `${boot}</body>`);
  return html;
};

const STATIC_META = {
  "/": { title: "Lot-ly — Your neighborhood market, online.", description: "Your neighborhood market, online. Buy and sell secondhand clothes, home goods, electronics and more on Lot-ly." },
  "/help": { title: "Help — How Lot-ly works", description: "How buying, selling, offers, bundles, shipping and payouts work on Lot-ly." },
  "/buyer-protection": { title: "Buyer Protection — Lot-ly", description: "How Lot-ly Buyer Protection works: the 5% + $0.70 fee, the 2-day claim window, refunds and when sellers are paid." },
  "/terms": { title: "Terms of use — Lot-ly", description: "Terms of use for Lot-ly, a peer-to-peer marketplace. Fees, Buyer Protection, claims, and how disputes are handled." },
  "/copyright": { title: "Copyright — Lot-ly", description: "How to send a copyright takedown notice or a counter-notice to Lot-ly, and how Lot-ly handles repeat infringers." },
  "/privacy": { title: "Privacy — Lot-ly", description: "How Lot-ly collects, uses, and stores your information, and how to ask for a copy or deletion of your data." },
  "/watchlist": { title: "Watchlist — Lot-ly", description: DEFAULT_DESC },
  "/following": { title: "Following — Lot-ly", description: DEFAULT_DESC },
  "/account": { title: "Account — Lot-ly", description: DEFAULT_DESC },
};

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Strict-Transport-Security": "max-age=31536000",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'self'; script-src 'self' https://challenges.cloudflare.com https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://img.lot-ly.com https://lot-ly-api.dean-holdings-fcc.workers.dev; connect-src 'self' https://challenges.cloudflare.com https://static.cloudflareinsights.com https://cloudflareinsights.com; frame-src https://challenges.cloudflare.com; font-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; upgrade-insecure-requests",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "Cross-Origin-Opener-Policy": "same-origin",
};

const withSecurity = (res, extra) => {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(k)) headers.set(k, v);
  }
  if (extra) for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
};

// Pinterest product Rich Pins read og:availability: instock, preorder, backorder, pending, "out of stock", discontinued.
const ogAvailabilityFor = (lot) => {
  const a = offerAvailability(lot);
  if (/InStock$/.test(a)) return "instock";
  if (/SoldOut$/.test(a)) return "discontinued"; // a sold one-of-a-kind item never comes back
  return "out of stock";
};

const ldScript = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, "\\u003c")}</script>`;

const imageSizeTags = (image, w, h) => {
  const size = image === DEFAULT_IMAGE ? DEFAULT_IMAGE_SIZE : (Number(w) > 0 && Number(h) > 0 ? { width: Number(w), height: Number(h) } : null);
  if (!size) return [];
  return [
    `<meta property="og:image:width" content="${size.width}" />`,
    `<meta property="og:image:height" content="${size.height}" />`,
  ];
};

const siteJsonLd = (origin) => [
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: "Lot-ly",
    url: origin + "/",
    description: "Your neighborhood market, online. Buy and sell secondhand clothes, home goods, electronics and more on Lot-ly.",
    potentialAction: {
      "@type": "SearchAction",
      target: { "@type": "EntryPoint", urlTemplate: origin + "/search?q={search_term_string}" },
      "query-input": "required name=search_term_string",
    },
  },
  {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Lot-ly",
    url: origin + "/",
    logo: origin + "/icon-512.png",
  },
];

const injectMeta = (html, tags) => {
  const title = esc(tags.title);
  html = html.replace(/<title>[^<]*<\/title>/i, `<title>${title}</title>`);
  html = html.replace(/\s*<meta\s+(?:name|property)="(?:description|robots|og:[^"]+|twitter:[^"]+|product:[^"]+)"[^>]*>/gi, "");
  html = html.replace(/\s*<link\s+rel="canonical"[^>]*>/gi, "");
  html = html.replace(/\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/gi, "");
  const block = [
    `<meta name="description" content="${esc(tags.description)}" />`,
    `<link rel="canonical" href="${esc(tags.url)}" />`,
    tags.robots ? `<meta name="robots" content="${esc(tags.robots)}" />` : "",
    `<meta property="og:site_name" content="Lot-ly" />`,
    `<meta property="og:type" content="${esc(tags.type || "website")}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${esc(tags.description)}" />`,
    `<meta property="og:url" content="${esc(tags.url)}" />`,
    `<meta property="og:image" content="${esc(tags.image || DEFAULT_IMAGE)}" />`,
    ...imageSizeTags(tags.image || DEFAULT_IMAGE, tags.imageWidth, tags.imageHeight),
    tags.imageAlt ? `<meta property="og:image:alt" content="${esc(tags.imageAlt)}" />` : "",
    tags.priceAmount != null ? `<meta property="og:price" content="${esc(tags.price)}" />` : "",
    tags.priceAmount != null ? `<meta property="og:price:amount" content="${esc(tags.priceAmount)}" />` : "",
    tags.priceAmount != null ? `<meta property="og:price:currency" content="USD" />` : "",
    tags.priceAmount != null ? `<meta property="product:price:amount" content="${esc(tags.priceAmount)}" />` : "",
    tags.priceAmount != null ? `<meta property="product:price:currency" content="USD" />` : "",
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${esc(tags.description)}" />`,
    `<meta name="twitter:image" content="${esc(tags.image || DEFAULT_IMAGE)}" />`,
    tags.imageAlt ? `<meta name="twitter:image:alt" content="${esc(tags.imageAlt)}" />` : "",
    tags.ogAvailability ? `<meta property="og:availability" content="${esc(tags.ogAvailability)}" />` : "",
    tags.ogBrand ? `<meta property="og:brand" content="${esc(tags.ogBrand)}" />` : "",
    tags.ogAvailability ? `<meta property="product:availability" content="${esc(tags.ogAvailability === "instock" ? "in stock" : "out of stock")}" />` : "",
    tags.productCondition ? `<meta property="product:condition" content="${esc(tags.productCondition)}" />` : "",
    tags.condition ? `<meta name="twitter:label1" content="Condition" />` : "",
    tags.condition ? `<meta name="twitter:data1" content="${esc(tags.condition)}" />` : "",
    tags.priceAmount != null ? `<meta name="twitter:label2" content="Price" />` : "",
    tags.priceAmount != null ? `<meta name="twitter:data2" content="${esc(tags.price)}" />` : "",
    ...(Array.isArray(tags.jsonLd) ? tags.jsonLd.map(ldScript) : tags.jsonLd ? [ldScript(tags.jsonLd)] : []),
  ].filter(Boolean).join("\n    ");
  if (/<\/head>/i.test(html)) return html.replace(/<\/head>/i, `    ${block}\n  </head>`);
  return `    ${block}\n` + html;
};

const isAsset = (pathname) =>
  /^\/assets\//.test(pathname) ||
  (/\.(js|css|map|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|txt|json|xml|html|webmanifest)$/i.test(pathname) && pathname !== "/robots.txt" && !/^\/sitemap(?:-\d+)?\.xml$/.test(pathname)) ||
  pathname === "/sw.js" || pathname === "/manifest.json" || pathname === "/offline.html";

const htmlIndex = async (env, url) => {
  // Fetch the uploaded asset shell directly. Using the request origin here can
  // recurse through the CDN cache and keep serving a stale index.html forever.
  const res = await env.ASSETS.fetch(new Request("https://assets.internal/index.html", { method: "GET" }));
  return res.text();
};

const htmlHeaders = (extra = {}) => ({
  "content-type": "text/html; charset=utf-8",
  "cache-control": SEO_HTML_CACHE_CONTROL,
  "X-Lotly-Cache": "html-s-maxage",
  ...extra,
});

const fetchApiCached = async (env, apiPath, ctx, origin) => {
  const keyUrl = `${origin}/.ogcache?u=${encodeURIComponent(apiPath)}`;
  const key = new Request(keyUrl, { method: "GET" });
  try {
    const hit = await caches.default.match(key);
    if (hit) return hit;
  } catch { /* cache optional */ }
  const r = await apiFetch(env, apiPath, { headers: { "User-Agent": "Lot-ly-OG/1" } });
  if (r.ok && ctx && ctx.waitUntil) {
    try {
      const copy = r.clone();
      const headers = new Headers(copy.headers);
      headers.set("Cache-Control", `public, max-age=${SEO_LOOKUP_TTL_SECONDS}`);
      ctx.waitUntil(caches.default.put(key, new Response(copy.body, { status: copy.status, headers })));
    } catch { /* ignore */ }
  }
  return r;
};

const redirectTo = (location) =>
  withSecurity(new Response(null, { status: 301, headers: { Location: location, "cache-control": "public, max-age=60", "X-Lotly-Cache": "canonical-redirect" } }));

const staticSitemapUrls = (origin, categories) => [
  { loc: `${origin}/`, changefreq: "hourly", priority: "1.0" },
  ...helpSitemapPaths().map((path) => ({
    loc: `${origin}${path}`,
    changefreq: "monthly",
    priority: path === "/help" || path === "/buyer-protection" ? "0.6" : "0.5",
  })),
  { loc: `${origin}/terms`, changefreq: "yearly", priority: "0.3" },
  { loc: `${origin}/privacy`, changefreq: "yearly", priority: "0.3" },
  { loc: `${origin}/copyright`, changefreq: "yearly", priority: "0.2" },
  ...(categories || CATEGORY_PAGES).map((c) => ({ loc: `${origin}${c.path || categoryPath(c.slug)}`, changefreq: "daily", priority: "0.7" })),
];

const FEED_FILES = { "google.xml": "application/xml; charset=utf-8", "pinterest.csv": "text/csv; charset=utf-8", "meta.csv": "text/csv; charset=utf-8", "facebook.csv": "text/csv; charset=utf-8" };
const FEED_TTL_MS = 60 * 60 * 1000;
export const parseFeedRequest = (pathname) => {
  const m = String(pathname || "").match(/^\/feeds\/([a-z]+\.(?:xml|csv))$/);
  if (!m || !FEED_FILES[m[1]]) return null;
  return { file: m[1], type: FEED_FILES[m[1]] };
};

// JPEG copies of photos for the Meta feed (Meta rejects WebP). Made by the API Worker's Images binding, kept at the edge for good.
export const parseFeedImageRequest = (pathname) => {
  const m = String(pathname || "").match(/^\/feeds\/img\/([A-Za-z0-9][A-Za-z0-9._-]{0,120})\.jpg$/);
  if (!m || m[1].includes("..") || m[1].includes("__w") || /\.(jpe?g|png)$/i.test(m[1])) return null;
  return { key: m[1] };
};

const feedImageResponse = async (env, ctx, self, imgReq) => {
  const headers = { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000, immutable", "x-robots-tag": "noindex" };
  const cacheKey = new Request(`${self}/.feedimgcache/${imgReq.key}`, { method: "GET" });
  const missKey = new Request(`${self}/.feedimgmiss/${imgReq.key}`, { method: "GET" });
  const notFound = () => new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300" } });
  try {
    const hit = await caches.default.match(cacheKey);
    if (hit) return new Response(hit.body, { headers: { ...headers, "X-Lotly-Cache": "img-hit" } });
    // Unknown names are remembered for 5 minutes, so guessing names cannot turn into a storage lookup each time.
    if (await caches.default.match(missKey)) return notFound();
  } catch { /* cache optional */ }
  let apiRes = null;
  try { apiRes = await apiFetch(env, `/api/feeds/img/${encodeURIComponent(imgReq.key)}.jpg`, { headers: { "User-Agent": "Lot-ly-Feed/1" } }); } catch { apiRes = null; }
  if (apiRes && apiRes.ok && /^image\/jpeg/i.test(apiRes.headers.get("content-type") || "")) {
    const bytes = await apiRes.arrayBuffer();
    try { ctx.waitUntil(caches.default.put(cacheKey, new Response(bytes, { headers }))); } catch { /* ignore */ }
    return new Response(bytes, { headers: { ...headers, "X-Lotly-Cache": "img-miss" } });
  }
  if (apiRes && apiRes.status === 404) {
    try { ctx.waitUntil(caches.default.put(missKey, new Response("", { headers: { "cache-control": "public, max-age=300" } }))); } catch { /* ignore */ }
    return notFound();
  }
  return new Response("Photo temporarily unavailable", { status: 503, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "retry-after": "600" } });
};

const feedResponse = async (env, ctx, self, feedReq, searchParams) => {
  const page = Math.max(1, Math.min(1000, Math.floor(Number(searchParams.get("page") || 1) || 1)));
  const qs = page > 1 ? `?page=${page}` : "";
  const headers = {
    "content-type": feedReq.type,
    "cache-control": `public, max-age=${Math.round(FEED_TTL_MS / 1000)}`,
    "x-robots-tag": "noindex",
  };
  const key = new Request(`${self}/.feedcache/${feedReq.file}${qs}`, { method: "GET" });
  let cached = null;
  try { cached = await caches.default.match(key); } catch { /* cache optional */ }
  if (cached) {
    const age = Date.now() - Number(cached.headers.get("x-built-at") || 0);
    if (age < FEED_TTL_MS) return new Response(await cached.text(), { headers: { ...headers, "X-Lotly-Cache": "feed-hit", "x-lotly-feed-items": cached.headers.get("x-lotly-feed-items") || "" } });
  }
  let apiRes = null;
  try {
    apiRes = await apiFetch(env, `/api/feeds/${feedReq.file}${qs}`, { headers: { "User-Agent": "Lot-ly-Feed/1" } });
  } catch { apiRes = null; }
  if (apiRes && apiRes.ok) {
    const body = await apiRes.text();
    const items = apiRes.headers.get("x-lotly-feed-items") || "";
    const pages = apiRes.headers.get("x-lotly-feed-pages") || "";
    try {
      ctx.waitUntil(caches.default.put(key, new Response(body, { headers: { ...headers, "x-built-at": String(Date.now()), "x-lotly-feed-items": items, "cache-control": "public, max-age=86400" } })));
    } catch { /* ignore */ }
    return new Response(body, { headers: { ...headers, "X-Lotly-Cache": "feed-miss", "x-lotly-feed-items": items, "x-lotly-feed-pages": pages } });
  }
  if (apiRes && apiRes.status === 404) {
    return new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300" } });
  }
  // The API failed: serve the last good copy if there is one, so a scheduled fetch never reads an error page as the catalog.
  if (cached) return new Response(await cached.text(), { headers: { ...headers, "X-Lotly-Cache": "feed-stale" } });
  return new Response("Feed temporarily unavailable", { status: 503, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "retry-after": "600" } });
};

const sitemapXml = async (env, origin, page = 1) => {
  let lots = [];
  let sellers = [];
  let categories = CATEGORY_PAGES.map((c) => ({ path: `/c/${c.slug}` }));
  let fromApi = false;
  let pages = 1;
  let totalLots = 0;
  try {
    const qs = page > 1 ? `?page=${page}` : "";
    const r = await apiFetch(env, "/api/sitemap" + qs, { headers: { "User-Agent": "Lot-ly-Sitemap/1" } });
    if (r.ok) {
      fromApi = true;
      const data = await r.json();
      lots = data.lots || [];
      sellers = data.shops || data.sellers || [];
      if (Array.isArray(data.categories) && data.categories.length) categories = data.categories;
      pages = Math.max(1, Number(data.pages) || 1);
      totalLots = Number(data.total_lots) || lots.length;
    }
  } catch { /* still publish the static URLs */ }
  const includeStatic = page <= 1;
  const urls = [
    ...(includeStatic ? staticSitemapUrls(origin, categories) : []),
    ...(includeStatic ? sellers.map((s) => ({ loc: `${origin}${s.path || shopPath(s)}`, lastmod: s.updated_at, changefreq: "daily", priority: "0.6" })) : []),
    ...lots.map((l) => ({ loc: `${origin}${l.path || itemPath(l)}`, lastmod: l.updated_at, changefreq: "hourly", priority: "0.8" })),
  ];
  return { fromApi, pages, totalLots, xml: buildUrlsetXml(urls, esc) };
};


const handle = async (request, env, ctx) => {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const origin = originOf(url);
  const self = origin;

  // Universal Links / App Links: the store apps ask for these two files before they will open lot-ly.com links.
  const appLinks = appLinksResponse(url.pathname, request.method, env);
  if (appLinks) return withSecurity(appLinks);

  // www.lot-ly.com serves the same pages as lot-ly.com. Send page visits to the main address so search engines
  // and shared links all point at one site. /api/* is left alone so a POST from www is never turned into a GET.
  if (url.hostname === "www.lot-ly.com" && (request.method === "GET" || request.method === "HEAD")
      && !(url.pathname === "/api" || url.pathname.startsWith("/api/"))) {
    return withSecurity(new Response(null, { status: 301, headers: { Location: PROD + url.pathname + url.search, "cache-control": "public, max-age=3600", "X-Lotly-Cache": "www-redirect" } }));
  }

  // Browsers and Google ask for /favicon.ico even when the page links an SVG icon.
  if (url.pathname === "/favicon.ico" && (request.method === "GET" || request.method === "HEAD")) {
    const icon = await env.ASSETS.fetch(new Request("https://assets.internal/favicon-32.png", { method: "GET" }));
    if (icon.ok) return withSecurity(new Response(icon.body, { status: 200, headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" } }));
  }

  // Scanner probes (/.env, /wp-login.php, *.php ...) get a tiny 404: no asset lookup, no API, no database.
  if (isProbePath(path)) return withSecurity(new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } }));

  // The API lives behind this Worker (same origin, so the zone's WAF and rate-limit rules see it). The guard checks
  // method, URL length, user agent, body size and per-IP rate before anything reaches the API Worker or D1.
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
    const blocked = await guardApi(request, env, url);
    if (blocked) return blocked;
    const { cap } = classify(request.method, url.pathname);
    let forward = request;
    if (cap && request.body && request.headers.get("content-length") === null) {
      const b = await boundedBody(request, cap);
      if (b.tooLarge) return tooLargeResponse();
      forward = new Request(request, { body: b.body });
    }
    if (env.API && typeof env.API.fetch === "function") return env.API.fetch(forward);
    return fetch(new Request(API + url.pathname + url.search, forward));
  }

  if ((path === "/robots.txt") && (request.method === "GET" || request.method === "HEAD")) {
    return withSecurity(new Response(robotsTxt(self), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": SITEMAP_CACHE_CONTROL } }));
  }
  // Product feeds for Google Merchant Center, Pinterest and Meta catalogs: https://lot-ly.com/feeds/google.xml etc.
  // Built by the API Worker and kept at the edge for about an hour, like the sitemap.
  const feedReq = parseFeedRequest(path);
  if (feedReq && (request.method === "GET" || request.method === "HEAD")) {
    return withSecurity(await feedResponse(env, ctx, self, feedReq, url.searchParams));
  }

  const feedImgReq = parseFeedImageRequest(path);
  if (feedImgReq && (request.method === "GET" || request.method === "HEAD")) {
    return withSecurity(await feedImageResponse(env, ctx, self, feedImgReq));
  }

  const sitemapReq = parseSitemapRequest(path, url.searchParams);
  if (sitemapReq && (request.method === "GET" || request.method === "HEAD")) {
    // Cached at the edge for about an hour so crawlers never turn into database reads.
    const wantPage = sitemapReq.page;
    const cacheKeyUrl = `${self}/.sitemapcache?p=${sitemapReq.isIndex ? "index" : wantPage}`;
    const key = new Request(cacheKeyUrl, { method: "GET" });
    const headers = { "content-type": "application/xml; charset=utf-8", "cache-control": SITEMAP_CACHE_CONTROL };
    const SITEMAP_TTL_MS = 60 * 60 * 1000;
    try {
      const hit = await caches.default.match(key);
      if (hit) {
        const age = Date.now() - Number(hit.headers.get("x-built-at") || 0);
        if (age < SITEMAP_TTL_MS) return withSecurity(new Response(await hit.text(), { headers: { ...headers, "X-Lotly-Cache": "sitemap-hit" } }));
      }
    } catch { /* cache optional */ }
    const built = await sitemapXml(env, self, sitemapReq.isIndex ? 1 : wantPage);
    let xml = built.xml;
    // A large catalog is split across /sitemap-1.xml, /sitemap-2.xml, ... and /sitemap.xml becomes the index.
    if (sitemapReq.isIndex && built.pages > 1) {
      xml = buildSitemapIndexXml(sitemapIndexLocs(self, built.pages), esc);
    }
    if (!sitemapReq.isIndex && wantPage > built.pages && built.fromApi) {
      return withSecurity(new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300" } }));
    }
    if (built.fromApi) {
      try { ctx.waitUntil(caches.default.put(key, new Response(xml, { headers: { ...headers, "x-built-at": String(Date.now()), "cache-control": "public, max-age=86400" } }))); } catch { /* ignore */ }
      return withSecurity(new Response(xml, { headers }));
    }
    try {
      const old = await caches.default.match(key);
      if (old) return withSecurity(new Response(await old.text(), { headers: { ...headers, "X-Lotly-Cache": "sitemap-stale" } }));
    } catch { /* cache optional */ }
    return withSecurity(new Response(xml, { headers }));
  }

  if ((request.method === "GET" || request.method === "HEAD") && !isAsset(path)) {
    const seo = parseSeoPath(path);

    if (seo && seo.name === "item") {
      let html = await htmlIndex(env, url);
      const param = seo.param;
      let status = 200;
      try {
        const r = await fetchApiCached(env, `/api/lots/${encodeURIComponent(param)}`, ctx, self);
        if (r.ok) {
          const data = await r.json();
          const lot = data.lot || data;
          const canonicalPath = itemPath(lot);
          if (path !== canonicalPath) return redirectTo(self + canonicalPath);
          const shareUrl = self + canonicalPath;
          const image = firstImage(lot.image_keys);
          const tags = shareItemTags(lot, { url: shareUrl, image, removed: data.removed, qaHidden: data.qa_hidden });
          html = injectMeta(html, {
            ...tags,
            imageWidth: lot.image_width,
            imageHeight: lot.image_height,
            imageAlt: lot.title ? String(lot.title) : undefined,
            ogAvailability: tags.hidden ? undefined : ogAvailabilityFor(lot),
            ogBrand: lot.brand ? String(lot.brand) : undefined,
            jsonLd: tags.hidden ? undefined : [productJsonLd(lot, { url: shareUrl, image, images: lotImageUrls(lot.image_keys), origin: self }), itemBreadcrumbs(lot, self)],
          });
          const hero = firstImage(lot.image_keys, HERO_WIDTH);
          html = injectLotBoot(html, {
            lot,
            similar: data.similar || [],
            more_from_seller: data.more_from_seller || [],
            bid_history: Array.isArray(data.bid_history) ? data.bid_history.slice(0, 20) : [],
          }, hero, bootHero(lot, hero));
        } else {
          status = 404;
          const shareUrl = `${self}/item/${encodeURIComponent(param)}`;
          html = injectMeta(html, { title: "Listing not found | Lot-ly", description: "This listing is no longer available on Lot-ly.", url: shareUrl, image: DEFAULT_IMAGE, robots: "noindex, follow" });
        }
      } catch {
        const shareUrl = `${self}/item/${encodeURIComponent(param)}`;
        html = injectMeta(html, { title: "Lot-ly", description: DEFAULT_DESC, url: shareUrl, image: DEFAULT_IMAGE });
      }
      return withSecurity(new Response(html, { status, headers: htmlHeaders() }));
    }

    if (seo && (seo.name === "shop" || seo.name === "seller")) {
      let html = await htmlIndex(env, url);
      const id = seo.id;
      let status = 200;
      try {
        const r = await fetchApiCached(env, `/api/sellers/${encodeURIComponent(id)}`, ctx, self);
        if (r.ok) {
          const data = await r.json();
          const s = data.seller || data;
          const canonicalPath = shopPath(s);
          if (path !== canonicalPath) return redirectTo(self + canonicalPath);
          const shareUrl = self + canonicalPath;
          const name = s.name || s.username || "Seller";
          const n = data.total || (data.lots || []).length || 0;
          const rating = s.rating_count > 0 ? ` · ${Number(s.rating_avg).toFixed(1)} stars from ${s.rating_count} review${s.rating_count === 1 ? "" : "s"}` : "";
          const title = `${name} on Lot-ly`;
          const description = `${n} active listing${n === 1 ? "" : "s"} from ${name} on Lot-ly${rating}.`.slice(0, 240);
          const img = firstImage((data.lots && data.lots[0] && data.lots[0].image_keys) || "");
          html = injectMeta(html, {
            title,
            description,
            url: shareUrl,
            image: img,
            jsonLd: [shopBreadcrumbs(s, self)],
          });
        } else {
          status = 404;
          const shareUrl = `${self}${path}`;
          html = injectMeta(html, { title: "Shop not found | Lot-ly", description: "This shop is not available on Lot-ly.", url: shareUrl, image: DEFAULT_IMAGE, robots: "noindex, follow" });
        }
      } catch {
        html = injectMeta(html, { title: "Lot-ly", description: DEFAULT_DESC, url: `${self}${path}`, image: DEFAULT_IMAGE });
      }
      return withSecurity(new Response(html, { status, headers: htmlHeaders() }));
    }

    if (seo && seo.name === "category") {
      const cat = categoryFromSlug(seo.category);
      if (cat && path !== categoryPath(cat.slug)) return redirectTo(self + categoryPath(cat.slug) + (url.search || ""));
      let html = await htmlIndex(env, url);
      const label = (cat && cat.label) || seo.category;
      const shareUrl = self + (cat ? categoryPath(cat.slug) : path) + (url.search || "");
      const title = `${label} — Lot-ly`;
      const description = `Shop secondhand ${label} on Lot-ly, a secondhand marketplace.`;
      html = injectMeta(html, {
        title,
        description,
        url: shareUrl,
        image: DEFAULT_IMAGE,
        jsonLd: cat ? [categoryBreadcrumbs(cat.slug, self)] : undefined,
        robots: cat ? undefined : "noindex, follow",
      });
      return withSecurity(new Response(html, { status: cat ? 200 : 404, headers: htmlHeaders() }));
    }

    if (path === "/search") {
      const rawCat = (url.searchParams.get("category") || "").trim();
      const cat = categoryFromSlug(rawCat);
      if (cat) {
        const qs = new URLSearchParams(url.search);
        qs.delete("category");
        if (qs.get("sort") === "newest") qs.delete("sort");
        const rest = qs.toString();
        return redirectTo(self + categoryPath(cat.slug) + (rest ? "?" + rest : ""));
      }
      let html = await htmlIndex(env, url);
      const q = (url.searchParams.get("q") || "").trim();
      const title = q ? `“${q}” · Search | Lot-ly` : "Search | Lot-ly";
      const description = q ? `Search results for “${q}” on Lot-ly, a secondhand marketplace.` : "Search secondhand listings on Lot-ly.";
      // Search result pages are endless combinations of words and filters: keep them out of the index.
      const shareUrl = `${self}/search`;
      html = injectMeta(html, { title, description, url: shareUrl, image: DEFAULT_IMAGE, robots: "noindex, follow" });
      return withSecurity(new Response(html, { headers: htmlHeaders() }));
    }

    if (path === "/cart" || path === "/checkout") {
      let html = await htmlIndex(env, url);
      const title = path === "/cart" ? "Your cart | Lot-ly" : "Checkout | Lot-ly";
      html = injectMeta(html, { title, description: DEFAULT_DESC, url: self + path, image: DEFAULT_IMAGE, robots: "noindex, nofollow" });
      return withSecurity(new Response(html, { headers: htmlHeaders({ "cache-control": "private, no-store", "X-Lotly-Cache": "private" }) }));
    }

    if (path === "/reset-password" || path === "/verify-email" || path === "/unsubscribe" || path === "/payouts/return" || path === "/payouts/refresh") {
      let html = await htmlIndex(env, url);
      const titles = { "/reset-password": "Reset password — Lot-ly", "/verify-email": "Verify email — Lot-ly", "/unsubscribe": "Unsubscribe — Lot-ly", "/payouts/return": "Payout setup — Lot-ly", "/payouts/refresh": "Payout setup — Lot-ly" };
      html = injectMeta(html, { title: titles[path], description: DEFAULT_DESC, url: self + path, image: DEFAULT_IMAGE, robots: "noindex, nofollow" });
      html = html.replace("</head>", '<meta name="referrer" content="no-referrer" />\n</head>');
      return withSecurity(new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" } }));
    }

    const helpMeta = helpStaticMeta(path);
    if (helpMeta) {
      let html = await htmlIndex(env, url);
      html = injectMeta(html, {
        title: helpMeta.title,
        description: helpMeta.description,
        url: self + helpMeta.path,
        image: DEFAULT_IMAGE,
      });
      return withSecurity(new Response(html, { headers: htmlHeaders() }));
    }
    if (path.startsWith("/help/")) {
      let html = await htmlIndex(env, url);
      html = injectMeta(html, { title: "Help article not found | Lot-ly", description: "That help page is not available.", url: self + path, image: DEFAULT_IMAGE, robots: "noindex, follow" });
      return withSecurity(new Response(html, { status: 404, headers: htmlHeaders() }));
    }

    const page = STATIC_META[path] || (path.startsWith("/account") ? STATIC_META["/account"] : path === "/" ? STATIC_META["/"] : null);
    if (page) {
      let html = await htmlIndex(env, url);
      const shareUrl = self + (path === "/" ? "/" : path);
      const robots = path.startsWith("/account") || path === "/watchlist" || path === "/following" ? "noindex, nofollow" : undefined;
      html = injectMeta(html, {
        title: page.title,
        description: page.description,
        url: shareUrl,
        image: DEFAULT_IMAGE,
        imageAlt: page.title,
        robots,
        jsonLd: path === "/" ? siteJsonLd(self) : undefined,
      });
      return withSecurity(new Response(html, { headers: htmlHeaders(path.startsWith("/account") ? { "cache-control": "private, no-store" } : {}) }));
    }
  }

  const hashedAsset = /^\/assets\//.test(url.pathname);
  const assetRes = await env.ASSETS.fetch(request);
  const type = (assetRes.headers.get("content-type") || "").toLowerCase();
  // Missing hashed bundles must not come back as the HTML shell (that breaks old tabs after a deploy).
  if (hashedAsset && (assetRes.status === 404 || type.includes("text/html"))) {
    return withSecurity(new Response("Not found", { status: 404, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } }));
  }
  if (!assetRes.ok && !isAsset(path) && request.method !== "POST") {
    // Keep 200 so the app can render "We couldn't find that page" (a 404 document
    // trip the browser console and our e2e error monitor). Missing /assets/* still 404 above.
    let html = await htmlIndex(env, url);
    html = injectMeta(html, { title: "Page not found | Lot-ly", description: "That page is not available.", url: self + path, image: DEFAULT_IMAGE, robots: "noindex, follow" });
    return withSecurity(new Response(html, { headers: htmlHeaders() }));
  }
  const isSw = url.pathname === "/sw.js";
  const isManifest = url.pathname === "/manifest.json";
  const cacheControl = isSw || isManifest
    ? "no-cache, no-store, must-revalidate"
    : hashedAsset
      ? "public, max-age=31536000, immutable"
      : type.includes("text/html")
        ? "public, max-age=60, must-revalidate"
        : (assetRes.headers.get("cache-control") || "public, max-age=300");
  const extra = { "Cache-Control": cacheControl, "X-Lotly-Cache": isSw || isManifest ? "sw-revalidate" : (hashedAsset ? "asset-immutable" : (type.includes("text/html") ? "html-short" : "asset")) };
  if (isSw) extra["Service-Worker-Allowed"] = "/";
  return withSecurity(assetRes, extra);
};

export default {
  async fetch(request, env, ctx) {
    const res = await handle(request, env, ctx);
    if (request.method === "HEAD") return new Response(null, { status: res.status, statusText: res.statusText, headers: res.headers });
    return res;
  },
};
