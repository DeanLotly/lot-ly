// Read-cost and resilience layer for hot public GETs (Feature 36 follow-up, D1 read budget).
//  1. A short in-isolate cache so repeated anonymous reads never touch D1.
//  2. A last-good snapshot in R2 (refreshed on success, at most every SNAP_WRITE_EVERY seconds per key
//     per isolate). When D1 errors on a public GET, the snapshot is served with a stale marker so the
//     SPA can show listings plus a small note instead of an error page.
// The Workers Cache API is a no-op on *.workers.dev hosts, which is where the SPA reaches this Worker,
// so it is deliberately not relied on here.

// Snapshots live in their own private bucket (the images bucket is public on img.lot-ly.com). Falls back to the images
// bucket where the SNAPSHOTS binding is not configured (tests, local dev).
const snapStore = (env) => (env && (env.SNAPSHOTS || env.IMAGES)) || null;
export const SNAP_PREFIX = "_snap/";
export const SNAP_WRITE_EVERY = 90;
export const STALE_HEADER = "X-Lotly-Stale";
const MEM_MAX = 300;

const mem = new Map(); // key -> { at, status, body }
const lastWrite = new Map(); // key -> { at, sig }

const fnv = (s) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
};

/** Stable key for a public GET: path plus sorted query, with cache-busters dropped. */
export const snapshotKey = (url) => {
  const u = url instanceof URL ? url : new URL(url);
  const pairs = [...u.searchParams.entries()].filter(([k]) => k !== "_" && k !== "t" && k !== "cb" && k !== "fresh").sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const qs = pairs.map(([k, v]) => `${k}=${v}`).join("&");
  const base = u.pathname.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 70) || "root";
  return `${SNAP_PREFIX}${base}-${fnv(u.pathname + "?" + qs)}.json`;
};

/** Errors that mean "the database is unavailable", as opposed to bad input. */
export const isD1Failure = (e) => {
  const m = String((e && e.message) || e || "");
  return /D1_ERROR|D1 DB|D1_|exceeded D1|row read limit|SQLITE_|Network connection lost|storage operation|Internal error|database is locked|too many requests/i.test(m);
};

const memGet = (key, ttl, now) => {
  const hit = mem.get(key);
  if (!hit) return null;
  if (now - hit.at > ttl * 1000) return null;
  return hit;
};
const memSet = (key, entry) => {
  if (mem.size >= MEM_MAX) mem.delete(mem.keys().next().value);
  mem.set(key, entry);
};
export const _resetSnapshotMemory = () => { mem.clear(); lastWrite.clear(); versionState.known = null; versionState.checkedAt = 0; versionState.pending = null; };
/** Drop the in-isolate public-read cache (called after any successful write so reads on this isolate are current). */
export const clearPublicMemory = () => { mem.clear(); versionState.checkedAt = 0; };

// Cross-isolate invalidation (Feature 46). Each isolate keeps its own copy of hot public reads, so a write handled by one
// isolate used to leave the others serving the old copy for up to the TTL. Now every public write bumps one tiny row
// (`cache_version`) and an isolate compares it before reusing its copies. The comparison is one primary-key read, made at
// most once per VERSION_CHECK_MS per isolate and only when a cacheable anonymous read arrives, so an idle isolate costs
// nothing and a busy one costs at most ~1 row read per few seconds (a miss it saves is a multi-row query).
export const VERSION_CHECK_MS = 4000;
const versionState = { known: null, checkedAt: 0, pending: null };

/** Compare this isolate's cache with the shared version; drops the cache when it moved. Never throws. */
export const syncCacheVersion = async (env, now = Date.now()) => {
  if (!env || !env.DB) return false;
  if (versionState.pending) return versionState.pending;
  if (versionState.checkedAt && now - versionState.checkedAt < VERSION_CHECK_MS) return false;
  versionState.checkedAt = now;
  versionState.pending = (async () => {
    try {
      const row = await env.DB.prepare("SELECT v FROM cache_version WHERE id = 1").first();
      if (!row) return false;
      const v = Number(row.v);
      const moved = versionState.known !== null && v !== versionState.known;
      versionState.known = v;
      if (moved) mem.clear();
      return moved;
    } catch (_e) {
      return false; // the version row is a refinement: if it can't be read, the TTL still bounds staleness
    } finally { versionState.pending = null; }
  })();
  return versionState.pending;
};

/** Tell every isolate that public data changed. One one-row write; drops this isolate's copies right away. */
export const bumpCacheVersion = async (env) => {
  mem.clear();
  versionState.checkedAt = 0;
  if (!env || !env.DB) return false;
  try {
    const r = await env.DB.prepare("UPDATE cache_version SET v = v + 1 WHERE id = 1 RETURNING v").all();
    const row = r && r.results && r.results[0];
    if (row && row.v != null) versionState.known = Number(row.v); // our own bump is not news to this isolate
    return true;
  } catch (_e) { return false; }
};

/** Writes that only change one person's private data and never what an anonymous visitor sees. */
export const PRIVATE_WRITE_RE = /^\/api\/(login|logout|logout-all|register|auth\/|messages|recent-|notifications|push|events|track|upload|reports|blocks|favorites|saved-|alerts|addresses|cart(?!\/checkout)|admin\/email-test|stripe\/connect)/;
export const isPublicWrite = (method, path) => method !== "GET" && method !== "HEAD" && method !== "OPTIONS" && !PRIVATE_WRITE_RE.test(path || "");

const jsonResponse = (text, status, headers) => new Response(text, { status, headers: { "Content-Type": "application/json", ...headers } });

const markStale = (text, savedAt) => {
  try {
    const obj = JSON.parse(text);
    if (obj && typeof obj === "object" && !Array.isArray(obj)) return JSON.stringify({ ...obj, stale: true, stale_at: savedAt || null });
  } catch (_e) { /* serve as-is */ }
  return text;
};

/**
 * Serve a public GET.
 *  produce():   builds the normal Response (may throw on D1 failure).
 *  ttl:         seconds an anonymous response may be reused from memory.
 *  cacheable:   false for private variants (for example `following=1`).
 *  anon:        true when the request carries no Authorization header.
 *  bypass:      skip the in-isolate reuse (still refreshes it); used by `?fresh=1` refetches after a live-poll change.
 */
export const servePublic = async ({ env, ctx, url, cors = {}, ttl, produce, cacheable = true, anon = true, bypass = false, now = Date.now() }) => {
  const key = snapshotKey(url);
  if (cacheable && anon && ttl > 0 && !bypass) {
    await syncCacheVersion(env, now);
    const hit = memGet(key, ttl, now);
    if (hit) return jsonResponse(hit.body, hit.status, { ...cors, "Cache-Control": "public, max-age=15", "X-Lotly-Cache": "mem" });
  }
  let res;
  try {
    res = await produce();
  } catch (e) {
    if (!isD1Failure(e)) throw e;
    return (await staleResponse(env, key, cors, now)) || jsonResponse(JSON.stringify({ error: "Lot-ly is busy right now. Please try again in a minute.", unavailable: true }), 503, { ...cors, "Retry-After": "60", "Cache-Control": "no-store" });
  }
  if (res.status >= 500) {
    const stale = await staleResponse(env, key, cors, now);
    if (stale) return stale;
    return res;
  }
  if (res.status === 200 && cacheable) {
    let text = null;
    try { text = await res.clone().text(); } catch (_e) { text = null; }
    if (text != null && text.length < 1_500_000) {
      if (anon && ttl > 0) memSet(key, { at: now, status: 200, body: text });
      if (anon) persistSnapshot(env, ctx, key, text, now);
    }
  }
  return res;
};

const persistSnapshot = (env, ctx, key, text, now) => {
  const store = snapStore(env);
  if (!store) return;
  const prev = lastWrite.get(key);
  const sig = fnv(text);
  if (prev && now - prev.at < SNAP_WRITE_EVERY * 1000) return;
  if (prev && prev.sig === sig && now - prev.at < 15 * 60 * 1000) return; // unchanged: refresh at most every 15 min
  lastWrite.set(key, { at: now, sig });
  const task = store.put(key, text, { httpMetadata: { contentType: "application/json" }, customMetadata: { saved_at: String(Math.floor(now / 1000)) } }).catch(() => {});
  if (ctx && ctx.waitUntil) ctx.waitUntil(task);
};

const staleResponse = async (env, key, cors, now) => {
  const headers = { ...cors, "Cache-Control": "no-store", [STALE_HEADER]: "1", "X-Lotly-Cache": "stale" };
  const hit = mem.get(key);
  if (hit) return jsonResponse(markStale(hit.body, Math.floor(hit.at / 1000)), 200, headers);
  const store = snapStore(env);
  if (!store) return null;
  try {
    const obj = await store.get(key);
    if (!obj) return null;
    const text = await obj.text();
    const saved = Number(obj.customMetadata && obj.customMetadata.saved_at) || null;
    return jsonResponse(markStale(text, saved), 200, headers);
  } catch (_e) {
    return null;
  }
};
