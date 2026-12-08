// Listing import (Feature 66): fetch ONE public listing page the seller owns, read its metadata, copy the photos into
// our own image store, and save a DRAFT. Never publishes. The draft goes through every normal check when the seller publishes it.
import { sniffImage, imageSize } from "./auth.js";
import { rateAllow } from "./email.js";
import { recordImageMeta, syncLotImageDims } from "./image-dims.js";
import { syncLotEffectivePrice } from "./shop-sale.js";
import { sellerShipFromZip } from "./ship-from.js";
import { scanListing, queueListingIfSoft, prohibitedBlockMessage } from "./trust.js";
import { parseImportUrl, allowedFetchUrl, parseListingHtml, upsizeImage, IMPORT_MAX_LINKS, IMPORT_PER_HOUR } from "./listing-import-parse.js";

export const IMPORT_MAX_PHOTOS = 10; // same as MAX_PHOTOS in index.js
const PAGE_MAX_BYTES = 3 * 1024 * 1024;
const IMAGE_MAX_BYTES = 6 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 9000;
const MAX_REDIRECTS = 3;
export const FALLBACK_MESSAGE = "We couldn't read that page, you can still fill it in yourself.";
const UA = "Mozilla/5.0 (compatible; Lot-lyImport/1.0; +https://lot-ly.com)";

/** Fetch with manual redirects: every hop is re-checked against the allowlist. Returns { res, url } or null. */
const guardedFetch = async (startUrl, kind, headers, fetchImpl) => {
  let u = allowedFetchUrl(startUrl, kind);
  for (let hop = 0; u && hop <= MAX_REDIRECTS; hop++) {
    const res = await fetchImpl(u.toString(), { method: "GET", redirect: "manual", headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      try { await res.body?.cancel(); } catch (_e) { /* ignore */ }
      if (!loc) return null;
      let next;
      try { next = new URL(loc, u).toString(); } catch (_e) { return null; }
      u = allowedFetchUrl(next, kind);
      continue;
    }
    return { res, url: u.toString() };
  }
  return null;
};

/** Read a body up to a byte cap. Returns Uint8Array, or null when it is bigger than the cap. */
const readCapped = async (res, cap) => {
  const declared = Number(res.headers.get("content-length")) || 0;
  if (declared > cap) { try { await res.body?.cancel(); } catch (_e) { /* ignore */ } return null; }
  if (!res.body) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > cap) { try { await reader.cancel(); } catch (_e) { /* ignore */ } return null; }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out;
};

export const fetchListingPage = async (url, fetchImpl = fetch) => {
  const hop = await guardedFetch(url, "page", { "User-Agent": UA, Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", "Accept-Language": "en-US,en;q=0.8" }, fetchImpl);
  if (!hop) return { error: "redirect" };
  const { res } = hop;
  if (res.status !== 200) { try { await res.body?.cancel(); } catch (_e) { /* ignore */ } return { error: "status_" + res.status, status: res.status }; }
  const ct = String(res.headers.get("content-type") || "").toLowerCase();
  if (ct && !/html|xml/.test(ct)) { try { await res.body?.cancel(); } catch (_e) { /* ignore */ } return { error: "not_html" }; }
  const bytes = await readCapped(res, PAGE_MAX_BYTES);
  if (!bytes) return { error: "too_big" };
  return { html: new TextDecoder("utf-8").decode(bytes), finalUrl: hop.url };
};

const downloadImage = async (url, fetchImpl) => {
  const tryOne = async (u) => {
    const hop = await guardedFetch(u, "image", { "User-Agent": UA, Accept: "image/jpeg,image/png,image/webp,image/*;q=0.5" }, fetchImpl);
    if (!hop || hop.res.status !== 200) { try { await hop?.res.body?.cancel(); } catch (_e) { /* ignore */ } return null; }
    const bytes = await readCapped(hop.res, IMAGE_MAX_BYTES);
    if (!bytes || bytes.byteLength < 200) return null;
    const sniffed = sniffImage(bytes.subarray(0, 16));
    if (!sniffed) return null;
    return { bytes, sniffed };
  };
  const big = upsizeImage(url);
  try {
    const got = await tryOne(big);
    if (got) return got;
    if (big !== url) return await tryOne(url);
  } catch (_e) { /* fall through */ }
  return null;
};

/** Copy photos into our bucket, a few at a time. Returns [{ key, width, height }] in the page's order. */
export const copyPhotos = async (env, urls, now, fetchImpl = fetch) => {
  const picked = urls.slice(0, IMPORT_MAX_PHOTOS + 4); // a few spares in case some can't be read
  const results = new Array(picked.length).fill(null);
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= picked.length) return;
      const got = await downloadImage(picked[i], fetchImpl);
      if (!got) continue;
      const dim = imageSize(got.bytes);
      const key = crypto.randomUUID() + "." + got.sniffed.ext;
      await env.IMAGES.put(key, got.bytes, { httpMetadata: { contentType: got.sniffed.type, cacheControl: "public, max-age=31536000, immutable" } });
      if (dim) await recordImageMeta(env, key, dim, now);
      results[i] = { key, width: dim && dim.width, height: dim && dim.height };
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const good = results.filter(Boolean);
  // Spares are only there in case a photo can't be read; drop the extras so nothing is left orphaned in the bucket.
  for (const extra of good.slice(IMPORT_MAX_PHOTOS)) { try { await env.IMAGES.delete(extra.key); } catch (_e) { /* ignore */ } }
  return good.slice(0, IMPORT_MAX_PHOTOS);
};

/** What the seller still has to fill in before this can go live. */
export const importNeeds = (lot) => {
  const need = [];
  if (!String(lot.category || "").trim()) need.push("category");
  if (!String(lot.condition || "").trim()) need.push("condition");
  if (!(Number(lot.starting_bid) > 0)) need.push("price");
  return need;
};

/** Publish-time check for imported drafts (lots.import_source set). Returns an error message or null. */
export const importPublishError = (lot, patch = {}) => {
  if (!lot || !lot.import_source) return null;
  const merged = {
    category: patch.category != null ? patch.category : lot.category,
    condition: patch.condition != null ? patch.condition : lot.condition,
    starting_bid: patch.starting_bid != null ? patch.starting_bid : lot.starting_bid,
  };
  const need = importNeeds(merged);
  if (need.includes("category")) return "Choose a category before publishing.";
  if (need.includes("condition")) return "Choose a condition before publishing.";
  if (need.includes("price")) return "Set a price before publishing.";
  return null;
};

const failure = (url, code, message, extra = {}) => ({ url, ok: false, code, error: message, fallback: true, ...extra });

/** Import one link into a draft. `deps.fetchImpl` is for tests. */
export const importOne = async (env, userId, rawUrl, now, deps = {}) => {
  const fetchImpl = deps.fetchImpl || fetch;
  const parsed = parseImportUrl(rawUrl);
  if (!parsed.ok) return { url: String(rawUrl || "").slice(0, 200), ok: false, code: parsed.code, error: parsed.error, fallback: false };
  const { url, site } = parsed;

  // The same link twice gives the same draft back (unless the seller deleted it).
  try {
    const prior = await env.DB.prepare(
      `SELECT l.* FROM listing_imports i JOIN lots l ON l.id = i.lot_id
       WHERE i.user_id = ? AND i.source_url = ? AND l.status IN ('draft', 'active', 'scheduled', 'sold') ORDER BY i.created_at DESC LIMIT 1`
    ).bind(userId, url).first();
    if (prior) return { url, ok: true, duplicate: true, site: site.id, lot: prior, needs: importNeeds(prior) };
  } catch (_e) { /* table arrives with migration 0066 */ }

  if (!(await rateAllow(env, `import:user:${userId}`, IMPORT_PER_HOUR, 3600, now))) {
    return { url, ok: false, code: "rate_limited", error: "You've imported a lot in the last hour. Try again a little later, or add items by hand.", fallback: true };
  }

  let page;
  try { page = await fetchListingPage(url, fetchImpl); } catch (_e) { page = { error: "fetch_failed" }; }
  if (page.error) return failure(url, page.error, FALLBACK_MESSAGE, { site: site.id });

  let data;
  try { data = parseListingHtml(page.html, { siteId: site.id, url }); } catch (_e) { return failure(url, "parse_failed", FALLBACK_MESSAGE, { site: site.id }); }
  if (!data.title || !data.images.length) return failure(url, "unreadable", FALLBACK_MESSAGE, { site: site.id });

  const scan = scanListing({ title: data.title, description: data.description, brand: data.brand, category: data.category });
  if (scan.hard) return { url, ok: false, code: "prohibited", error: prohibitedBlockMessage(scan.hard), fallback: false, site: site.id };

  const photos = await copyPhotos(env, data.images, now, fetchImpl);
  if (!photos.length) return failure(url, "no_photos", "We couldn't copy the photos from that page, you can still fill it in yourself.", { site: site.id });

  const id = crypto.randomUUID();
  const keys = photos.map((p) => p.key).join(",");
  const first = photos[0];
  const price = data.price_cents || 0;
  const endsAt = now + 90 * 86400;
  await env.DB.prepare(
    `INSERT INTO lots (id, seller_id, title, description, brand, category, condition, size, color, shipping, shipping_type, shipping_cents, listing_type, starting_bid, current_bid, ends_at, original_ends_at, image_keys, image_width, image_height, status, return_policy, import_source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'free', 0, 'fixed', ?, ?, ?, ?, ?, ?, ?, 'draft', 'none', ?)`
  ).bind(id, userId, data.title, data.description, data.brand, data.category, data.condition, data.size, data.color || "", price, price, endsAt, endsAt, keys, first.width || null, first.height || null, site.id).run();
  try {
    await env.DB.prepare("INSERT INTO listing_imports (id, user_id, lot_id, site, source_url, photos, attested_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), userId, id, site.id, url, photos.length, now, now).run();
  } catch (_e) { /* audit row is best effort */ }
  try { await syncLotImageDims(env, id, keys, now, first); } catch (_e) { /* best effort */ }
  try { await syncLotEffectivePrice(env, id, now); } catch (_e) { /* price column arrives with migration 0056 */ }
  try { const z = await sellerShipFromZip(env, userId); if (z) await env.DB.prepare("UPDATE lots SET ship_from_zip = ? WHERE id = ? AND ship_from_zip IS NULL").bind(z, id).run(); } catch (_e) { /* optional */ }
  const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(id).first();
  try { if (lot) await queueListingIfSoft(env, now, lot, scan, userId); } catch (_e) { /* review queue is best effort */ }
  return {
    url, ok: true, site: site.id, lot, needs: importNeeds(lot),
    notes: [
      data.price_other_currency ? `The price on that page is in ${data.price_other_currency}. Please set your price in US dollars.` : "",
      photos.length < data.images.length && photos.length < IMPORT_MAX_PHOTOS ? "Some photos couldn't be copied. You can add them by hand." : "",
    ].filter(Boolean),
  };
};

/** Import up to 10 links. Two at a time so a big batch stays quick without holding many photos in memory. */
export const importMany = async (env, userId, urls, now, deps = {}) => {
  const list = [...new Set((Array.isArray(urls) ? urls : [urls]).map((u) => String(u || "").trim()).filter(Boolean))].slice(0, IMPORT_MAX_LINKS);
  const out = new Array(list.length);
  let next = 0;
  const run = async () => {
    for (;;) {
      const i = next++;
      if (i >= list.length) return;
      try { out[i] = await importOne(env, userId, list[i], now, deps); } catch (_e) { out[i] = failure(list[i].slice(0, 200), "failed", FALLBACK_MESSAGE); }
    }
  };
  await Promise.all([run(), run()]);
  return out;
};
