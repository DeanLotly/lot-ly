const API = "https://lot-ly-api.dean-holdings-fcc.workers.dev";

const esc = (s) => String(s ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");

const firstImage = (keys) => {
  const k = (keys || "").split(",").map((x) => x.trim()).filter(Boolean)[0];
  if (!k) return "https://images.unsplash.com/photo-1618220179428-22790b461013?auto=format&fit=crop&w=1200&q=80";
  if (/^https?:\/\//i.test(k)) return k;
  return `${API}/api/image/${encodeURIComponent(k)}`;
};

const money = (cents) => `$${(Number(cents || 0) / 100).toFixed(2)}`;

const injectMeta = (html, tags) => {
  const title = esc(tags.title);
  html = html.replace(/<title>[^<]*<\/title>/i, `<title>${title}</title>`);
  html = html.replace(/\s*<meta\s+(?:name|property)="(?:description|og:[^"]+|twitter:[^"]+)"[^>]*>/gi, "");
  html = html.replace(/\s*<link\s+rel="canonical"[^>]*>/gi, "");
  const block = [
    `<meta name="description" content="${esc(tags.description)}" />`,
    `<link rel="canonical" href="${esc(tags.url)}" />`,
    `<meta property="og:site_name" content="Lot-ly" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${esc(tags.description)}" />`,
    `<meta property="og:url" content="${esc(tags.url)}" />`,
    `<meta property="og:image" content="${esc(tags.image)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${esc(tags.description)}" />`,
    `<meta name="twitter:image" content="${esc(tags.image)}" />`,
  ].join("\n    ");
  if (/<\/head>/i.test(html)) return html.replace(/<\/head>/i, `    ${block}\n  </head>`);
  return `    ${block}\n` + html;
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const m = url.pathname.match(/^\/item\/([^/]+)\/?$/);
    if (m && request.method === "GET") {
      const indexRes = await env.ASSETS.fetch(new Request(new URL("/index.html", url.origin), { method: "GET" }));
      let html = await indexRes.text();
      const id = decodeURIComponent(m[1]);
      const shareUrl = `${url.origin}/item/${encodeURIComponent(id)}`;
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
          html = injectMeta(html, { title, description, url: shareUrl, image: firstImage(lot.image_keys) });
        } else {
          status = 404;
          html = injectMeta(html, { title: "Listing not found | Lot-ly", description: "This listing is no longer available on Lot-ly.", url: shareUrl, image: firstImage("") });
        }
      } catch {
        html = injectMeta(html, { title: "Lot-ly", description: "Buy and sell secondhand on Lot-ly.", url: shareUrl, image: firstImage("") });
      }
      return new Response(html, {
        status,
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=60" },
      });
    }
    return env.ASSETS.fetch(request);
  },
};
