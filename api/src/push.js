// Phone push notifications for the Lot-ly apps. In-app notifications (index.js `notify`) stay the source of truth;
// this module only mirrors the important ones to a phone. Everything here is best-effort and a clean no-op until the
// provider secrets exist (FCM for Android, APNs for iPhone), so it is safe to deploy before the store accounts are set up.
import { loadNotifyPrefs } from "./email.js";
import { inQuietHours } from "../../shared/notify-prefs.js";

export const PLATFORMS = ["ios", "android"];
export const MAX_TOKENS_PER_USER = 8;

/** The events worth waking a phone for. Everything else stays in the in-app inbox and email. */
export const PUSH_TYPES = new Set([
  "new_message",
  "offer_received", "offer_accepted", "offer_declined", "offer_countered",
  "item_sold",
  "order_shipped", "order_delivered", // order_delivered is also the "confirm you got it" reminder
  "claim_opened", "claim_updated", "claim_resolved",
]);

const b64u = (bytes) => {
  let s = "";
  const a = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const utf8 = (s) => new TextEncoder().encode(s);
const pemToDer = (pem) => {
  const body = String(pem).replace(/\\n/g, "\n").replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
  const bin = atob(body);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

// ---- configuration (all secrets optional) ----
export const parseServiceAccount = (env) => {
  try {
    const sa = JSON.parse(env.FCM_SERVICE_ACCOUNT_JSON || "");
    return sa && sa.client_email && sa.private_key ? sa : null;
  } catch (_e) { return null; }
};
export const fcmConfigured = (env) => !!(env && parseServiceAccount(env) && (env.FCM_PROJECT_ID || parseServiceAccount(env).project_id));
export const apnsConfigured = (env) => !!(env && env.APNS_KEY_ID && env.APNS_TEAM_ID && env.APNS_PRIVATE_KEY);
export const pushConfigured = (env) => fcmConfigured(env) || apnsConfigured(env);

// ---- registering devices ----
const cleanToken = (t) => (typeof t === "string" && /^[A-Za-z0-9:_\-./=+]{20,4096}$/.test(t.trim()) ? t.trim() : null);

export const registerPushToken = async (env, userId, body, now) => {
  const platform = String((body && body.platform) || "").toLowerCase();
  const token = cleanToken(body && body.token);
  if (!PLATFORMS.includes(platform)) return { ok: false, status: 400, error: "Platform must be ios or android." };
  if (!token) return { ok: false, status: 400, error: "That doesn't look like a push token." };
  // A token is unique to one installed app: if the phone changed hands, it follows the newest sign-in.
  await env.DB.prepare(
    `INSERT INTO push_tokens (id, user_id, platform, token, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(token) DO UPDATE SET user_id = excluded.user_id, platform = excluded.platform, updated_at = excluded.updated_at`
  ).bind(crypto.randomUUID(), userId, platform, token, now, now).run();
  // Keep the newest few per member so a reinstall loop can't grow the table.
  await env.DB.prepare(
    `DELETE FROM push_tokens WHERE user_id = ? AND id NOT IN (SELECT id FROM push_tokens WHERE user_id = ? ORDER BY updated_at DESC, id LIMIT ?)`
  ).bind(userId, userId, MAX_TOKENS_PER_USER).run();
  return { ok: true };
};

export const unregisterPushToken = async (env, userId, body) => {
  const token = cleanToken(body && body.token);
  if (!token) return { ok: false, status: 400, error: "That doesn't look like a push token." };
  await env.DB.prepare("DELETE FROM push_tokens WHERE user_id = ? AND token = ?").bind(userId, token).run();
  return { ok: true };
};

// ---- FCM HTTP v1 (Android) ----
let fcmCache = { token: null, exp: 0, key: "" };
const signJwt = async (alg, header, claims, key) => {
  const input = `${b64u(utf8(JSON.stringify(header)))}.${b64u(utf8(JSON.stringify(claims)))}`;
  const params = alg === "RS256" ? { name: "RSASSA-PKCS1-v1_5" } : { name: "ECDSA", hash: "SHA-256" };
  const sig = await crypto.subtle.sign(params, key, utf8(input));
  return `${input}.${b64u(sig)}`;
};
export const fcmAccessToken = async (env, now, fetchImpl = fetch) => {
  const sa = parseServiceAccount(env);
  if (!sa) return null;
  if (fcmCache.token && fcmCache.key === sa.client_email && fcmCache.exp - 60 > now) return fcmCache.token;
  const key = await crypto.subtle.importKey("pkcs8", pemToDer(sa.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const jwt = await signJwt("RS256", { alg: "RS256", typ: "JWT" }, {
    iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  }, key);
  const res = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (!data || !data.access_token) return null;
  fcmCache = { token: data.access_token, exp: now + Math.min(3300, Number(data.expires_in) || 3300), key: sa.client_email };
  return data.access_token;
};

export const buildFcmMessage = (token, payload) => ({
  message: {
    token,
    notification: { title: payload.title, body: payload.body },
    data: { link: payload.link || "", type: payload.type || "" },
    android: { priority: "HIGH", notification: { tag: payload.type || undefined } },
  },
});

/** Returns "sent" | "dead" (token no longer valid: delete it) | "failed". */
export const sendFcm = async (env, now, token, payload, fetchImpl = fetch) => {
  const sa = parseServiceAccount(env);
  const project = env.FCM_PROJECT_ID || (sa && sa.project_id);
  const access = await fcmAccessToken(env, now, fetchImpl);
  if (!access || !project) return "failed";
  const res = await fetchImpl(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(project)}/messages:send`, {
    method: "POST", headers: { authorization: `Bearer ${access}`, "content-type": "application/json" },
    body: JSON.stringify(buildFcmMessage(token, payload)),
  });
  if (res.ok) return "sent";
  if (res.status === 404) return "dead"; // UNREGISTERED
  if (res.status === 400) {
    let txt = "";
    try { txt = await res.text(); } catch (_e) { /* ignore */ }
    if (/UNREGISTERED|not a valid FCM registration token/i.test(txt)) return "dead";
  }
  return "failed";
};

// ---- APNs token auth (iPhone) ----
let apnsCache = { jwt: null, iat: 0, key: "" };
export const apnsJwt = async (env, now) => {
  if (apnsCache.jwt && apnsCache.key === env.APNS_KEY_ID && now - apnsCache.iat < 2700) return apnsCache.jwt;
  const key = await crypto.subtle.importKey("pkcs8", pemToDer(env.APNS_PRIVATE_KEY), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const jwt = await signJwt("ES256", { alg: "ES256", kid: env.APNS_KEY_ID }, { iss: env.APNS_TEAM_ID, iat: now }, key);
  apnsCache = { jwt, iat: now, key: env.APNS_KEY_ID };
  return jwt;
};

export const buildApnsBody = (payload, badge) => ({
  aps: { alert: { title: payload.title, body: payload.body }, sound: "default", ...(Number.isFinite(badge) ? { badge } : {}), "thread-id": payload.type || undefined },
  link: payload.link || "", type: payload.type || "",
});

export const sendApns = async (env, now, token, payload, badge, fetchImpl = fetch) => {
  const host = String(env.APNS_ENV || "production").toLowerCase() === "sandbox" ? "api.sandbox.push.apple.com" : "api.push.apple.com";
  const jwt = await apnsJwt(env, now);
  const res = await fetchImpl(`https://${host}/3/device/${encodeURIComponent(token)}`, {
    method: "POST",
    headers: {
      authorization: `bearer ${jwt}`, "apns-topic": env.APNS_BUNDLE_ID || "com.lotly.app",
      "apns-push-type": "alert", "apns-priority": "10", "content-type": "application/json",
    },
    body: JSON.stringify(buildApnsBody(payload, badge)),
  });
  if (res.ok) return "sent";
  if (res.status === 410) return "dead";
  if (res.status === 400) {
    let txt = "";
    try { txt = await res.text(); } catch (_e) { /* ignore */ }
    if (/BadDeviceToken|DeviceTokenNotForTopic|Unregistered/.test(txt)) return "dead";
  }
  return "failed";
};

// ---- the hook used by notify() ----
const short = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "\u2026" : t; };

/**
 * Send a push for a notification that was just stored. Never throws. Returns { sent, removed } (0/0 when disabled).
 * `fetchImpl` is injectable for tests.
 */
export const sendPushForNotification = async (env, now, rec, fetchImpl = fetch) => {
  const out = { sent: 0, removed: 0 };
  try {
    if (!rec || !rec.userId || !PUSH_TYPES.has(rec.type) || !pushConfigured(env)) return out;
    const tokens = (await env.DB.prepare("SELECT id, platform, token FROM push_tokens WHERE user_id = ?").bind(rec.userId).all()).results || [];
    if (!tokens.length) return out;
    const prefs = await loadNotifyPrefs(env, rec.userId);
    if (inQuietHours(now, prefs.quiet_hours)) return out; // the in-app notice is still waiting for them
    const payload = { title: short(rec.title || "Lot-ly", 80), body: short(rec.body, 140), link: rec.link || "/account/notifications", type: rec.type };
    let badge;
    try {
      const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL").bind(rec.userId).first();
      badge = Math.min(99, Number(c && c.n) || 0);
    } catch (_e) { badge = undefined; }
    for (const t of tokens) {
      let r = "failed";
      try {
        if (t.platform === "android" && fcmConfigured(env)) r = await sendFcm(env, now, t.token, payload, fetchImpl);
        else if (t.platform === "ios" && apnsConfigured(env)) r = await sendApns(env, now, t.token, payload, badge, fetchImpl);
        else continue; // that platform's provider isn't configured yet
      } catch (_e) { r = "failed"; }
      if (r === "sent") out.sent++;
      else if (r === "dead") {
        await env.DB.prepare("DELETE FROM push_tokens WHERE id = ?").bind(t.id).run();
        out.removed++;
      }
    }
  } catch (_e) { /* push must never break notify */ }
  return out;
};
