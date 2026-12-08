// Feature 15: password hashing, sessions, CORS, upload sniffing, rate-limit helpers.
// PBKDF2 iteration count is capped at 100_000 by Cloudflare Workers' WebCrypto
// ("iteration counts above 100000 are not supported"). That is the highest we can
// ask for; it is below the current OWASP recommendation (600_000) — see docs/SECURITY.md.

export const PBKDF2_ITERS = 100000;
export const SESSION_TTL = 30 * 86400;
export const SLIDE_EVERY = 600; // refresh last_seen / expiry at most every 10 minutes
export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 200;

const enc = new TextEncoder();
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = (s) => {
  const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
};
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export const sha256hex = async (s) => hex(await crypto.subtle.digest("SHA-256", enc.encode(s)));
export const randomToken = (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));

export const safeEq = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

const pbkdf2 = async (password, salt, iters) => {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: iters }, key, 256));
};

const V1_RE = /^v1\$pbkdf2-sha256\$(\d+)\$([A-Za-z0-9_-]+)\$([A-Za-z0-9_-]+)$/;
const LEGACY_RE = /^[0-9a-f]{64}$/i;
const LEGACY_SALT = "lotly-salt";

// Precomputed v1 hash of an unguessable value, used only to spend similar CPU when no account exists.
const DUMMY_V1 = "v1$pbkdf2-sha256$100000$bCE6GQXv93xTQVVvstfZIw$SGngxqbjfGbgb5wmuyN3lBpkjREowgnckkXISbnzMO4";

export const hashPassword = async (password, iters = PBKDF2_ITERS) => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const dk = await pbkdf2(password, salt, iters);
  return `v1$pbkdf2-sha256$${iters}$${b64url(salt)}$${b64url(dk)}`;
};

const verifyV1 = async (password, stored) => {
  const m = V1_RE.exec(stored);
  if (!m) return { ok: false, needsRehash: false };
  const iters = parseInt(m[1], 10);
  if (!Number.isFinite(iters) || iters < 1 || iters > PBKDF2_ITERS) return { ok: false, needsRehash: false };
  const salt = unb64url(m[2]);
  const expected = unb64url(m[3]);
  const dk = await pbkdf2(password, salt, iters);
  if (dk.length !== expected.length) return { ok: false, needsRehash: false };
  let d = 0;
  for (let i = 0; i < dk.length; i++) d |= dk[i] ^ expected[i];
  return { ok: d === 0, needsRehash: iters < PBKDF2_ITERS };
};

const verifyLegacy = async (password, stored) => {
  const got = await sha256hex(password + LEGACY_SALT);
  return { ok: safeEq(got.toLowerCase(), stored.toLowerCase()), needsRehash: true };
};

export const verifyPassword = async (password, stored) => {
  if (typeof stored !== "string" || !stored || stored === "!") return { ok: false, needsRehash: false };
  if (V1_RE.test(stored)) return verifyV1(password, stored);
  if (LEGACY_RE.test(stored)) return verifyLegacy(password, stored);
  return { ok: false, needsRehash: false };
};

// Always spend a PBKDF2-100k when we don't have a user, so missing emails don't reply faster than v1 accounts.
export const dummyVerify = async (password) => { try { await verifyV1(password, DUMMY_V1); } catch (_e) { /* ignore */ } };

export const passwordError = (password) => {
  const p = typeof password === "string" ? password : "";
  if (p.length < MIN_PASSWORD) return "Password must be at least 8 characters.";
  if (p.length > MAX_PASSWORD) return "Password is too long.";
  return null;
};

export const normalizeEmail = (email) => String(email || "").trim().toLowerCase();
export const validEmail = (email) => /^[^@\s]{1,64}@[^@\s]{1,253}\.[^@\s]{2,}$/.test(email) && email.length <= 254;

// ---- sessions ----
export const bearerToken = (request) => {
  const h = request.headers.get("Authorization") || "";
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : "";
};

export const createSession = async (env, now, userId, request) => {
  const raw = randomToken(32);
  const hash = await sha256hex(raw);
  const id = crypto.randomUUID();
  const ua = (request && request.headers.get("User-Agent") || "").slice(0, 180);
  const ip = (request && (request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "")).split(",")[0].trim().slice(0, 64);
  await env.DB.prepare(
    "INSERT INTO sessions (token, user_id, expires_at, id, token_hash, created_at, last_seen_at, user_agent, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(hash, userId, now + SESSION_TTL, id, hash, now, now, ua || null, ip || null).run();
  return { token: raw, id };
};

export const loadSession = async (env, raw, now, request) => {
  if (!raw || raw.length > 200 || !/^[A-Za-z0-9_-]{16,200}$/.test(raw)) return null; // junk tokens never reach D1
  const hash = await sha256hex(raw);
  // token_hash for new sessions; token = raw UUID for sessions created before Feature 15.
  const s = await env.DB.prepare(
    "SELECT token, user_id, expires_at, id, token_hash, created_at, last_seen_at, user_agent, ip, mfa_at FROM sessions WHERE expires_at > ? AND (token_hash = ? OR token = ?) LIMIT 1"
  ).bind(now, hash, raw).first();
  if (!s) return null;
  const ua = (request && request.headers.get("User-Agent") || "").slice(0, 180);
  const ip = (request && (request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "")).split(",")[0].trim().slice(0, 64);
  const needsId = !s.id;
  const needsHash = !s.token_hash;
  const stale = !s.last_seen_at || (now - s.last_seen_at) >= SLIDE_EVERY;
  if (needsId || needsHash || stale) {
    const id = s.id || crypto.randomUUID();
    await env.DB.prepare(
      "UPDATE sessions SET id = COALESCE(id, ?), token_hash = COALESCE(token_hash, ?), token = COALESCE(token_hash, ?), created_at = COALESCE(created_at, ?), last_seen_at = ?, expires_at = ?, user_agent = COALESCE(?, user_agent), ip = COALESCE(?, ip) WHERE token = ? OR token_hash = ?"
    ).bind(id, hash, hash, s.created_at || now, now, now + SESSION_TTL, ua || null, ip || null, s.token, s.token_hash || hash).run();
    s.id = id;
    s.token_hash = s.token_hash || hash;
    s.last_seen_at = now;
    s.expires_at = now + SESSION_TTL;
  }
  return s;
};

export const revokeSession = async (env, raw) => {
  if (!raw) return;
  const hash = await sha256hex(raw);
  await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ? OR token = ?").bind(hash, raw).run();
};

export const revokeAllSessions = async (env, userId, exceptHash = null) => {
  if (exceptHash) await env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash IS NOT ? AND token IS NOT ?").bind(userId, exceptHash, exceptHash).run();
  else await env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId).run();
};

export const listSessions = async (env, userId, now, currentHash) => {
  const { results } = await env.DB.prepare(
    "SELECT id, created_at, last_seen_at, expires_at, user_agent, ip, token_hash, token FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY last_seen_at DESC, created_at DESC LIMIT 50"
  ).bind(userId, now).all();
  return (results || []).map((s) => ({
    id: s.id || s.token_hash || "unknown",
    created_at: s.created_at || null,
    last_seen_at: s.last_seen_at || null,
    expires_at: s.expires_at,
    user_agent: s.user_agent || "",
    ip: s.ip || "",
    current: !!(currentHash && (s.token_hash === currentHash || s.token === currentHash)),
  }));
};

// ---- CORS (lot-ly.com, www, and localhost for dev) ----
export const isAllowedOrigin = (origin) => {
  if (!origin) return false;
  // The iPhone app (Capacitor) loads its bundled pages from capacitor://localhost; the Android app uses https://localhost.
  // Compared as a plain string: URL parsing of non-http schemes differs between runtimes.
  if (origin === "capacitor://localhost") return true;
  try {
    const u = new URL(origin);
    if (u.protocol === "https:" && (u.hostname === "lot-ly.com" || u.hostname === "www.lot-ly.com")) return true;
    if ((u.protocol === "http:" || u.protocol === "https:") && (u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]")) return true;
    return false;
  } catch (_e) {
    return false;
  }
};

export const corsHeaders = (origin) => {
  const h = {
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Access-Control-Expose-Headers": "X-Lotly-Stale",
    "X-Content-Type-Options": "nosniff",
    // Security sweep 2026-12-08: API answers can never be framed, always need HTTPS, and leak no referrer.
    "Strict-Transport-Security": "max-age=31536000",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    Vary: "Origin",
  };
  if (origin && isAllowedOrigin(origin)) h["Access-Control-Allow-Origin"] = origin;
  return h;
};

// ---- Upload sniffing: trust magic bytes, never the client Content-Type or filename ----
const MAGIC = [
  { type: "image/jpeg", ext: "jpg", test: (b) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: "image/png", ext: "png", test: (b) => b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a },
  { type: "image/gif", ext: "gif", test: (b) => b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 && (b[4] === 0x37 || b[4] === 0x39) && b[5] === 0x61 },
  { type: "image/webp", ext: "webp", test: (b) => b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 },
];

export const sniffImage = (bytes) => {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return MAGIC.find((m) => m.test(b)) || null;
};

const u16be = (b, i) => (b[i] << 8) | b[i + 1];
const u32be = (b, i) => (b[i] * 0x1000000) + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
const u16le = (b, i) => b[i] | (b[i + 1] << 8);
const u24le = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const validSize = (w, h) => (w > 0 && h > 0 && w <= 20000 && h <= 20000 ? { width: w, height: h } : null);

const jpegSize = (b) => {
  let i = 2;
  while (i + 8 < b.length) {
    if (b[i] !== 0xff) return null;
    while (i < b.length && b[i] === 0xff) i++;
    if (i >= b.length) return null;
    const marker = b[i++];
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01) continue;
    if (marker >= 0xd0 && marker <= 0xd7) continue;
    if (i + 1 >= b.length) return null;
    const len = u16be(b, i);
    if (len < 2) return null;
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) return validSize(u16be(b, i + 5), u16be(b, i + 3));
    i += len;
  }
  return null;
};

const webpSize = (b) => {
  if (b.length < 30) return null;
  const tag = String.fromCharCode(b[12], b[13], b[14], b[15]);
  if (tag === "VP8X") return validSize(u24le(b, 24) + 1, u24le(b, 27) + 1);
  if (tag === "VP8L") {
    if (b.length < 25 || b[20] !== 0x2f) return null;
    const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
    return validSize((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1);
  }
  if (tag === "VP8 ") {
    for (let i = 20; i + 10 < Math.min(b.length, 40); i++) {
      if (b[i] === 0x9d && b[i + 1] === 0x01 && b[i + 2] === 0x2a) {
        return validSize(u16le(b, i + 3) & 0x3fff, u16le(b, i + 5) & 0x3fff);
      }
    }
  }
  return null;
};

/** Read natural width/height from JPEG, PNG, GIF, or WebP header bytes. */
export const imageSize = (bytes) => {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 10) return null;
  if (b.length >= 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return validSize(u32be(b, 16), u32be(b, 20));
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return validSize(u16le(b, 6), u16le(b, 8));
  if (b.length >= 30 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return webpSize(b);
  if (b[0] === 0xff && b[1] === 0xd8) return jpegSize(b);
  return null;
};
