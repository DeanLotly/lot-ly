const API = "https://lot-ly-api.dean-holdings-fcc.workers.dev";
const PROD = "https://lot-ly.com";
const DEFAULT_IMAGE = "https://images.unsplash.com/photo-1618220179428-22790b461013?auto=format&fit=crop&w=1200&q=80";
const DEFAULT_DESC = "Buy and sell secondhand clothes, home goods, electronics and more on Lot-ly.";

const esc = (s) => String(s ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");

const originOf = (url) => (url.hostname === "lot-ly.com" || url.hostname.endsWith(".lot-ly.com") ? url.origin : PROD);

const firstImage = (keys) => {
  const k = (keys || "").split(",").map((x) => x.trim()).filter(Boolean)[0];
  if (!k) return DEFAULT_IMAGE;
  if (/^https?:\/\//i.test(k)) return k;
  return `${API}/api/image/${encodeURIComponent(k)}`;
};

const money = (cents) => `$${(Number(cents || 0) / 100).toFixed(2)}`;

const STATIC_META = {
  "/": { title: "Lot-ly — Buy and sell secondhand", description: DEFAULT_DESC },
  "/help": { title: "Help — How Lot-ly works", description: "How buying, selling, offers, bundles, shipping and payouts work on Lot-ly." },
  "/buyer-protection": { title: "Buyer Protection — Lot-ly", description: "How Lot-ly Buyer Protection works: the 5% + $0.70 fee, the 2-day claim window, refunds and when sellers are paid." },
  "/terms": { title: "Terms of use (draft) — Lot-ly", description: "Draft terms of use for Lot-ly. This is a placeholder for review and is not legal advice." },
  "/privacy": { title: "Privacy (draft) — Lot-ly", description: "Draft privacy policy for Lot-ly. This is a placeholder for review and is not legal advice." },
  "/watchlist": { title: "Watchlist — Lot-ly", description: DEFAULT_DESC },
  "/following": { title: "Following — Lot-ly", description: DEFAULT_DESC },
  "/account": { title: "Account — Lot-ly", description: DEFAULT_DESC },
};


const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://lot-ly-api.dean-holdings-fcc.workers.dev https://images.unsplash.com https://images.pexels.com; connect-src 'self' https://lot-ly-api.dean-holdings-fcc.workers.dev; font-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; upgrade-insecure-requests",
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

const injectMeta = (html, tags) => {
  const title = esc(tags.title);
  html = html.replace(/<title>[^<]*<\/title>/i, `<title>${title}</title>`);
  html = html.replace(/\s*<meta\s+(?:name|property)="(?:description|og:[^"]+|twitter:[^"]+)"[^>]*>/gi, "");
  html = html.replace(/\s*<link\s+rel="canonical"[^>]*>/gi, "");
  const block = [
    `<meta name="description" content="${esc(tags.description)}" />`,
    `<link rel="canonical" href="${esc(tags.url)}" />`,
    `<meta property="og:site_name" content="Lot-ly" />`,
    `<meta property="og:type" content="${esc(tags.type || "website")}" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${esc(tags.description)}" />`,
    `<meta property="og:url" content="${esc(tags.url)}" />`,
    `<meta property="og:image" content="${esc(tags.image || DEFAULT_IMAGE)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${esc(tags.description)}" />`,
    `<meta name="twitter:image" content="${esc(tags.image || DEFAULT_IMAGE)}" />`,
  ].join("\n    ");
  if (/<\/head>/i.test(html)) return html.replace(/<\/head>/i, `    ${block}\n  </head>`);
  return `    ${block}\n` + html;
};

const isAsset = (pathname) =>
  /^\/assets\//.test(pathname) ||
  /\.(js|css|map|png|jpe?g|gif|webp|svg|ico|woff2?|ttf|txt|json|xml|html|webmanifest)$/i.test(pathname) ||
  pathname === "/sw.js" || pathname === "/manifest.json" || pathname === "/offline.html";

const htmlIndex = async (env, url) => {
  const res = await env.ASSETS.fetch(new Request(new URL("/index.html", url.origin), { method: "GET" }));
  return res.text();
};

const sitemapXml = async (origin) => {
  let lots = [];
  let sellers = [];
  try {
    const r = await fetch(`${API}/api/sitemap`, { headers: { "User-Agent": "Lot-ly-Sitemap/1" } });
    if (r.ok) {
      const data = await r.json();
      lots = data.lots || [];
      sellers = data.sellers || [];
    }
  } catch { /* still publish the static URLs */ }
  const urls = [
    { loc: `${origin}/`, changefreq: "hourly", priority: "1.0" },
    { loc: `${origin}/help`, changefreq: "monthly", priority: "0.6" },
    { loc: `${origin}/buyer-protection`, changefreq: "monthly", priority: "0.6" },
    { loc: `${origin}/terms`, changefreq: "yearly", priority: "0.3" },
    { loc: `${origin}/privacy`, changefreq: "yearly", priority: "0.3" },
    ...sellers.map((s) => ({ loc: `${origin}/seller/${encodeURIComponent(s.id)}`, lastmod: s.updated_at, changefreq: "daily", priority: "0.6" })),
    ...lots.map((l) => ({ loc: `${origin}/item/${encodeURIComponent(l.id)}`, lastmod: l.updated_at, changefreq: "hourly", priority: "0.8" })),
  ];
  const iso = (t) => {
    const n = Number(t);
    if (!Number.isFinite(n) || n <= 0) return "";
    const ms = n > 1e12 ? n : n * 1000;
    return new Date(ms).toISOString();
  };
  const body = urls.map((u) => {
    const last = iso(u.lastmod);
    return `  <url>\n    <loc>${esc(u.loc)}</loc>${last ? `\n    <lastmod>${last}</lastmod>` : ""}\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`;
  }).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const origin = originOf(url);
    const self = origin; // canonical host

    if (path === "/robots.txt" && request.method === "GET") {
      const body = [
        "User-agent: *",
        "Allow: /",
        "Disallow: /account",
        "Disallow: /account/",
        "Disallow: /reset-password",
        "Disallow: /verify-email",
        "Disallow: /unsubscribe",
        `Sitemap: ${self}/sitemap.xml`,
        "",
      ].join("\n");
      return withSecurity(new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300" } }));
    }

    if (path === "/sitemap.xml" && request.method === "GET") {
      const xml = await sitemapXml(self);
      return withSecurity(new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=300" } }));
    }

    if (request.method === "GET" && !isAsset(path)) {
      const item = path.match(/^\/item\/([^/]+)$/);
      const seller = path.match(/^\/seller\/([^/]+)$/);
      if (item) {
        let html = await htmlIndex(env, url);
        const id = decodeURIComponent(item[1]);
        const shareUrl = `${self}/item/${encodeURIComponent(id)}`;
        let status = 200;
        try {
          const r = await fetch(`${API}/api/lots/${encodeURIComponent(id)}`, { headers: { "User-Agent": "Lot-ly-OG/1" } });
          if (r.ok) {
            const data = await r.json();
            const lot = data.lot || data;
            const price = money(lot.current_bid);
            const kind = lot.listing_type === "fixed" ? "Buy now" : "Auction";
            const title = `${lot.title} — ${price} | Lot-ly`;
            const bits = [kind + " for " + price, lot.condition && String(lot.condition).replace(/-/g, " "), lot.brand, lot.size && ("Size " + lot.size), lot.seller_name && ("Sold by " + lot.seller_name)].filter(Boolean);
            const rest = String(lot.description || "").trim();
            const description = (bits.join(" · ") + (rest ? ". " + rest : " on Lot-ly, a secondhand marketplace.")).slice(0, 240);
            html = injectMeta(html, { title, description, url: shareUrl, image: firstImage(lot.image_keys), type: "website" });
          } else {
            status = 404;
            html = injectMeta(html, { title: "Listing not found | Lot-ly", description: "This listing is no longer available on Lot-ly.", url: shareUrl, image: DEFAULT_IMAGE });
          }
        } catch {
          html = injectMeta(html, { title: "Lot-ly", description: DEFAULT_DESC, url: shareUrl, image: DEFAULT_IMAGE });
        }
        return withSecurity(new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=60, must-revalidate", "X-Lotly-Cache": "html-short" } }));
      }
      if (seller) {
        let html = await htmlIndex(env, url);
        const id = decodeURIComponent(seller[1]);
        const shareUrl = `${self}/seller/${encodeURIComponent(id)}`;
        let status = 200;
        try {
          const r = await fetch(`${API}/api/sellers/${encodeURIComponent(id)}`, { headers: { "User-Agent": "Lot-ly-OG/1" } });
          if (r.ok) {
            const data = await r.json();
            const s = data.seller || data;
            const name = s.name || "Seller";
            const n = data.total || (data.lots || []).length || 0;
            const rating = s.rating_count > 0 ? ` · ${Number(s.rating_avg).toFixed(1)} stars from ${s.rating_count} review${s.rating_count === 1 ? "" : "s"}` : "";
            const title = `${name} on Lot-ly`;
            const description = `${n} active listing${n === 1 ? "" : "s"} from ${name} on Lot-ly${rating}.`.slice(0, 240);
            const img = firstImage((data.lots && data.lots[0] && data.lots[0].image_keys) || "");
            html = injectMeta(html, { title, description, url: shareUrl, image: img });
          } else {
            status = 404;
            html = injectMeta(html, { title: "Seller not found | Lot-ly", description: "This seller page is not available on Lot-ly.", url: shareUrl, image: DEFAULT_IMAGE });
          }
        } catch {
          html = injectMeta(html, { title: "Lot-ly", description: DEFAULT_DESC, url: shareUrl, image: DEFAULT_IMAGE });
        }
        return withSecurity(new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=60, must-revalidate", "X-Lotly-Cache": "html-short" } }));
      }
      if (path === "/search") {
        let html = await htmlIndex(env, url);
        const q = (url.searchParams.get("q") || "").trim();
        const title = q ? `“${q}” · Search | Lot-ly` : "Search | Lot-ly";
        const description = q ? `Search results for “${q}” on Lot-ly, a secondhand marketplace.` : "Search secondhand listings on Lot-ly.";
        const shareUrl = `${self}/search${url.search || ""}`;
        html = injectMeta(html, { title, description, url: shareUrl, image: DEFAULT_IMAGE });
        return withSecurity(new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=60, must-revalidate", "X-Lotly-Cache": "html-short" } }));
      }
      if (path === "/reset-password" || path === "/verify-email" || path === "/unsubscribe") {
        // Link-with-token pages: never indexed, never cached, never leak the token via Referer.
        let html = await htmlIndex(env, url);
        const titles = { "/reset-password": "Reset password — Lot-ly", "/verify-email": "Verify email — Lot-ly", "/unsubscribe": "Unsubscribe — Lot-ly" };
        html = injectMeta(html, { title: titles[path], description: DEFAULT_DESC, url: self + path, image: DEFAULT_IMAGE });
        html = html.replace("</head>", '<meta name="robots" content="noindex, nofollow" />\n<meta name="referrer" content="no-referrer" />\n</head>');
        return withSecurity(new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer" } }));
      }
      const page = STATIC_META[path] || (path.startsWith("/account") ? STATIC_META["/account"] : path === "/" ? STATIC_META["/"] : null);
      if (page) {
        let html = await htmlIndex(env, url);
        const shareUrl = self + (path === "/" ? "/" : path);
        html = injectMeta(html, { title: page.title, description: page.description, url: shareUrl, image: DEFAULT_IMAGE });
        return withSecurity(new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=60, must-revalidate", "X-Lotly-Cache": "html-short" } }));
      }
    }

    const assetRes = await env.ASSETS.fetch(request);
    const type = (assetRes.headers.get("content-type") || "").toLowerCase();
    const hashedAsset = /^\/assets\//.test(url.pathname);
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
  },
};
