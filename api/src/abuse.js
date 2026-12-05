// Abuse and cost protection helpers for the API Worker (see docs/SECURITY.md).
// The site Worker (src/guard.js) is the front door; these checks are the second layer and also cover the
// public workers.dev address, which bypasses the zone's WAF.

/** Hosts that bypass the zone WAF. Only the few requests below are served there. */
export const isLegacyHost = (hostname) => /\.workers\.dev$/i.test(String(hostname || ""));

/**
 * What stays reachable on the workers.dev address: image URLs and one-click unsubscribe links that were already
 * sent in emails, and the Stripe webhook (it is signature-checked). Everything else must come through lot-ly.com.
 */
export const legacyHostAllows = (method, path) => {
  const m = String(method || "GET").toUpperCase();
  if (path.startsWith("/api/image/")) return m === "GET" || m === "HEAD" || m === "OPTIONS";
  if (path === "/api/email/unsubscribe") return true;
  if (path === "/api/stripe/webhook") return m === "POST";
  return false;
};

export const BODY_CAP = 128 * 1024;
export const UPLOAD_CAP = 9 * 1024 * 1024;
export const WEBHOOK_CAP = 512 * 1024;

/** True when a declared Content-Length is over the cap for this path (the site Worker enforces the same numbers). */
export const bodyTooLarge = (request, path) => {
  const m = request.method.toUpperCase();
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") return false;
  const len = request.headers.get("content-length");
  if (len === null) return false;
  const cap = path === "/api/upload" ? UPLOAD_CAP : path === "/api/stripe/webhook" ? WEBHOOK_CAP : BODY_CAP;
  return Number(len) > cap;
};

/** Uploaded keys are `<uuid>.<ext>` (or seeded names, plus `__w<N>` variants). Anything else never reaches R2. */
export const validImageKey = (key) => typeof key === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/.test(key) && !key.includes("..");

/** Session tokens are base64url (new) or UUIDs (legacy). Reject anything else without a database lookup. */
export const plausibleSessionToken = (raw) => typeof raw === "string" && /^[A-Za-z0-9_-]{16,200}$/.test(raw);

export const turnstileEnabled = (env) => !!(env && env.TURNSTILE_SECRET_KEY && env.TURNSTILE_SITE_KEY);

/**
 * Verify a Turnstile token. Returns { ok, reason }. A missing/invalid token is a failure; if Cloudflare's verify
 * endpoint itself is unreachable we fail OPEN, because spammers cannot cause that and signups should not stop.
 */
export const verifyTurnstile = async (env, token, ip, fetchImpl = fetch) => {
  if (!turnstileEnabled(env)) return { ok: true, reason: "disabled" };
  const t = typeof token === "string" ? token.trim() : "";
  if (!t || t.length > 2048) return { ok: false, reason: "missing" };
  try {
    const form = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: t });
    if (ip && ip !== "unknown") form.set("remoteip", ip);
    const res = await fetchImpl("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
    if (!res.ok) return { ok: true, reason: "verify-unavailable" };
    const data = await res.json();
    return data && data.success ? { ok: true, reason: "ok" } : { ok: false, reason: "rejected" };
  } catch (_e) {
    return { ok: true, reason: "verify-unavailable" };
  }
};

/** Our own QA scripts send X-Lotly-QA: <QA_KEY secret>; it skips the Turnstile check and the front-door IP limits only. */
export const isQaRequest = (env, request) => !!(env && env.QA_KEY && request.headers.get("x-lotly-qa") === env.QA_KEY);

export const TURNSTILE_ERROR = "Please complete the security check and try again.";
