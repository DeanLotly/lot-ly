// Front-door abuse guard for the site Worker (every /api/* request passes through it).
// Pure helpers plus a rate-limit wrapper; no D1, no network. See docs/SECURITY.md "Abuse and cost protection".
//
// A request that this guard rejects is still a Worker invocation (it counts toward the 10M/month included requests).
// What it saves is D1 reads/writes, API CPU and R2 operations. Dropping abusive traffic BEFORE it reaches any Worker needs
// the zone WAF / rate-limiting rules in docs/SECURITY.md (dashboard steps).

// Probe paths that no real visitor or crawler of a marketplace requests. 404 them without touching assets or the API.
const BAD_PATH = new RegExp(
  "^/(\\.(env|git|svn|hg|aws|ssh|ds_store|htaccess|htpasswd)|wp-(admin|login|content|includes|json)|wordpress|xmlrpc\\.php|phpmyadmin|pma|myadmin|cgi-bin|server-status|actuator|boaform|owa|ecp|autodiscover|solr|jenkins|vendor/phpunit|config\\.(json|php|yml)|backup|admin\\.php)(/|$)"
  + "|\\.(php\\d?|asp|aspx|jsp|cgi|bak|sql|swp|ini|env)$",
  "i",
);
const BAD_UA = /(sqlmap|nikto|masscan|nmap|zgrab|acunetix|nessus|wpscan|dirbuster|gobuster|nuclei|havij|openvas|burp)/i;

export const isProbePath = (path) => BAD_PATH.test(path);
export const isBadUserAgent = (ua) => BAD_UA.test(ua || "");

export const ALLOWED_METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);
export const MAX_PATH = 600;
export const MAX_URL = 4000;

export const DEFAULT_BODY_CAP = 128 * 1024; // JSON bodies are a few KB; this is generous
export const UPLOAD_BODY_CAP = 9 * 1024 * 1024; // 8 MB image + multipart framing (the API also enforces 8 MB)
export const WEBHOOK_BODY_CAP = 512 * 1024;
// Photo size variants (WebP/AVIF, up to 5 widths x 2 formats) posted by the browser after an upload. The largest single
// variant is capped at 600 KB in the API; this is the cap for the whole multipart request.
export const VARIANTS_BODY_CAP = 6 * 1024 * 1024;

const WEBHOOK = /^\/api\/(stripe|email|resend|easypost)\/webhook$/;
const AUTH_PATHS = new Set(["/api/login", "/api/unsubscribe"]);

/**
 * Which limiter and body cap applies. `cls` names a rate-limit binding (see RL_BINDINGS) or null for "no IP limit".
 * Webhooks are exempt (they are verified by signature and come from a few shared IPs).
 */
export const classify = (method, path, hasSearchQuery = false) => {
  const m = String(method || "GET").toUpperCase();
  if (WEBHOOK.test(path)) return { cls: null, cap: WEBHOOK_BODY_CAP, webhook: true };
  // One-click unsubscribe is called by mail providers (shared IPs, unpredictable user agents): limit it, never UA-block it.
  if (path === "/api/email/unsubscribe") return { cls: "RL_AUTH", cap: m === "GET" || m === "HEAD" ? 0 : DEFAULT_BODY_CAP, webhook: true };
  if (path.startsWith("/api/image/")) return { cls: "RL_IMG", cap: 0 };
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") {
    if (path === "/api/search/suggest" || (path === "/api/lots" && hasSearchQuery)) return { cls: "RL_SEARCH", cap: 0 };
    return { cls: "RL_READ", cap: 0 };
  }
  if (path === "/api/register") return { cls: "RL_SIGNUP", cap: DEFAULT_BODY_CAP };
  if (AUTH_PATHS.has(path) || path.startsWith("/api/auth/")) return { cls: "RL_AUTH", cap: DEFAULT_BODY_CAP };
  if (path === "/api/upload") return { cls: "RL_UPLOAD", cap: UPLOAD_BODY_CAP };
  if (path === "/api/image-variants") return { cls: "RL_UPLOAD", cap: VARIANTS_BODY_CAP };
  if (m !== "GET" && m !== "HEAD" && m !== "OPTIONS" && /^\/api\/lots\/[^/]+\/refresh$/.test(path)) return { cls: "RL_REFRESH", cap: DEFAULT_BODY_CAP };
  if (m !== "GET" && m !== "HEAD" && m !== "OPTIONS" && /^\/api\/lots\/[^/]+\/questions$/.test(path)) return { cls: "RL_QUESTION", cap: DEFAULT_BODY_CAP };
  return { cls: "RL_WRITE", cap: DEFAULT_BODY_CAP };
};

// Binding name -> what to document. The actual numbers live in wrangler.toml (limit per 60 seconds, per IP, per Cloudflare location).
export const RL_BINDINGS = {
  RL_READ: "all other GET /api/* (300/min/IP)",
  RL_SEARCH: "search and suggest (45/min/IP)",
  RL_IMG: "image fetches (900/min/IP)",
  RL_SIGNUP: "POST /api/register (4/min/IP)",
  RL_AUTH: "login, password reset, verify, unsubscribe (10/min/IP)",
  RL_UPLOAD: "POST /api/upload (30/min/IP)",
  RL_REFRESH: "POST /api/lots/:id/refresh (10/min/IP)",
  RL_QUESTION: "POST /api/lots/:id/questions (10/min/IP)",
  RL_WRITE: "every other write: listings, messages, offers, bids, reports, support, claims... (45/min/IP)",
};

const json = (obj, status, extra = {}) => new Response(JSON.stringify(obj), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
});

export const tooManyResponse = () => json({ error: "Too many requests. Please slow down and try again in a minute." }, 429, { "retry-after": "30" });
export const tooLargeResponse = () => json({ error: "That request is too large." }, 413);

/** True when the request is allowed. Fails OPEN if the binding is not configured or errors (never take the site down for it). */
export const rateAllowed = async (env, cls, ip) => {
  const b = cls && env && env[cls];
  if (!b || typeof b.limit !== "function") return true;
  try {
    const r = await b.limit({ key: String(ip || "unknown") });
    return !r || r.success !== false;
  } catch (_e) {
    return true;
  }
};

/** Returns a Response to send instead of forwarding, or null to continue. Pure apart from the rate-limit binding. */
export const guardApi = async (request, env, url) => {
  const method = request.method.toUpperCase();
  if (!ALLOWED_METHODS.has(method)) return json({ error: "Method not allowed" }, 405, { allow: "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS" });
  if (url.pathname.length > MAX_PATH || url.href.length > MAX_URL) return json({ error: "URL too long" }, 414);
  const { cls, cap, webhook } = classify(method, url.pathname, (url.searchParams.get("q") || "").trim() !== "");
  if (!webhook) {
    const ua = request.headers.get("user-agent") || "";
    if (!ua.trim() || isBadUserAgent(ua)) return json({ error: "Forbidden" }, 403);
  }
  if (cap) {
    const len = request.headers.get("content-length");
    if (len !== null && Number(len) > cap) return tooLargeResponse();
  }
  // Our own QA scripts (e2e, smoke) send X-Lotly-QA: <QA_KEY secret> from one IP and would trip the per-IP limits.
  // The key skips ONLY the per-IP rate limit; size caps and every other check still apply.
  const qa = env && env.QA_KEY && request.headers.get("x-lotly-qa") === env.QA_KEY;
  if (cls && method !== "OPTIONS" && !qa) {
    const ip = request.headers.get("cf-connecting-ip") || "unknown";
    if (!(await rateAllowed(env, cls, ip))) return tooManyResponse();
  }
  return null;
};

/**
 * Body to forward. Browsers send Content-Length; if a client streams without one, read at most `cap` bytes
 * (so an unbounded upload cannot be pushed through). Returns { body } or { tooLarge: true }.
 */
export const boundedBody = async (request, cap) => {
  if (!cap || !request.body) return { body: request.body };
  if (request.headers.get("content-length") !== null) return { body: request.body };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > cap) { try { await reader.cancel(); } catch (_e) { /* ignore */ } return { tooLarge: true }; }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { buf.set(c, off); off += c.byteLength; }
  return { body: buf };
};
