import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { generateKeyPairSync } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import {
  PUSH_TYPES, registerPushToken, unregisterPushToken, sendPushForNotification, pushConfigured, fcmConfigured, apnsConfigured,
  buildFcmMessage, buildApnsBody, MAX_TOKENS_PER_USER,
} from "../src/push.js";

const now = 1_800_000_000;
const db0 = () => {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../migrations/0060_push_tokens.sql", import.meta.url), "utf8"));
  db.exec("CREATE TABLE notification_prefs (user_id TEXT PRIMARY KEY, prefs TEXT, updated_at INTEGER)");
  db.exec("CREATE TABLE notifications (id TEXT PRIMARY KEY, user_id TEXT, read_at INTEGER)");
  return { db, env: { DB: makeD1(db) } };
};
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ type: "pkcs8", format: "pem" });
const ec = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" });
const FCM = { FCM_SERVICE_ACCOUNT_JSON: JSON.stringify({ client_email: "svc@lotly.iam.gserviceaccount.com", private_key: rsa, project_id: "lotly-test" }) };
const APNS = { APNS_KEY_ID: "ABC123DEFG", APNS_TEAM_ID: "TEAM123456", APNS_PRIVATE_KEY: ec };
const TOK_A = "a".repeat(40);
const TOK_I = "b".repeat(64);

const recorder = (statusFor = () => 200) => {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).includes("oauth2.googleapis.com")) return new Response(JSON.stringify({ access_token: "ya29.test", expires_in: 3600 }), { status: 200 });
    const st = statusFor(String(url));
    return new Response(st === 200 ? "{}" : JSON.stringify({ reason: "BadDeviceToken", error: { status: "UNREGISTERED" } }), { status: st });
  };
  return { calls, fn };
};

test("register: validates platform and token, is idempotent, moves a token to the newest member, keeps only the newest few", async () => {
  const { env, db } = db0();
  assert.equal((await registerPushToken(env, "u1", { platform: "windows", token: TOK_A }, now)).ok, false);
  assert.equal((await registerPushToken(env, "u1", { platform: "ios", token: "short" }, now)).ok, false);
  assert.equal((await registerPushToken(env, "u1", { platform: "ios", token: "has spaces and <script> in it, no" }, now)).ok, false);
  assert.equal((await registerPushToken(env, "u1", { platform: "android", token: TOK_A }, now)).ok, true);
  assert.equal((await registerPushToken(env, "u1", { platform: "android", token: TOK_A }, now + 5)).ok, true);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM push_tokens").get().n, 1);
  await registerPushToken(env, "u2", { platform: "android", token: TOK_A }, now + 10); // phone changed hands
  assert.equal(db.prepare("SELECT user_id FROM push_tokens WHERE token = ?").get(TOK_A).user_id, "u2");
  for (let i = 0; i < MAX_TOKENS_PER_USER + 4; i++) await registerPushToken(env, "u3", { platform: "ios", token: String(i).padStart(2, "0") + "x".repeat(30) }, now + 100 + i);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM push_tokens WHERE user_id = 'u3'").get().n, MAX_TOKENS_PER_USER);
});

test("unregister removes only that member's token", async () => {
  const { env, db } = db0();
  await registerPushToken(env, "u1", { platform: "ios", token: TOK_I }, now);
  await unregisterPushToken(env, "someone-else", { token: TOK_I });
  assert.equal(db.prepare("SELECT COUNT(*) n FROM push_tokens").get().n, 1);
  assert.equal((await unregisterPushToken(env, "u1", { token: TOK_I })).ok, true);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM push_tokens").get().n, 0);
  assert.equal((await unregisterPushToken(env, "u1", {})).ok, false);
});

test("no secrets means a clean no-op: nothing is fetched and nothing throws", async () => {
  const { env } = db0();
  await registerPushToken(env, "u1", { platform: "ios", token: TOK_I }, now);
  assert.equal(pushConfigured(env), false);
  const r = recorder();
  const out = await sendPushForNotification(env, now, { userId: "u1", type: "new_message", title: "t", body: "b" }, r.fn);
  assert.deepEqual(out, { sent: 0, removed: 0 });
  assert.equal(r.calls.length, 0);
  assert.equal(fcmConfigured({ FCM_SERVICE_ACCOUNT_JSON: "not json" }), false);
});

test("only the important events push; the rest stay in the inbox", async () => {
  for (const t of ["new_message", "offer_received", "offer_accepted", "offer_declined", "offer_countered", "item_sold", "order_shipped", "order_delivered", "claim_opened", "claim_updated", "claim_resolved"]) assert.ok(PUSH_TYPES.has(t), t);
  for (const t of ["price_drop", "new_follower", "saved_search_match", "review_received"]) assert.ok(!PUSH_TYPES.has(t), t);
  const { env } = db0();
  Object.assign(env, FCM, APNS);
  await registerPushToken(env, "u1", { platform: "android", token: TOK_A }, now);
  const r = recorder();
  const out = await sendPushForNotification(env, now, { userId: "u1", type: "price_drop", title: "t", body: "b" }, r.fn);
  assert.equal(out.sent, 0);
  assert.equal(r.calls.length, 0);
});

test("Android goes through FCM HTTP v1 with an OAuth token minted from the service account", async () => {
  const { env } = db0();
  Object.assign(env, FCM);
  assert.equal(fcmConfigured(env), true);
  await registerPushToken(env, "u1", { platform: "android", token: TOK_A }, now);
  await registerPushToken(env, "u1", { platform: "ios", token: TOK_I }, now); // iOS not configured: skipped
  const r = recorder();
  const out = await sendPushForNotification(env, now, { userId: "u1", type: "item_sold", title: "You sold it", body: "Brass lamp", link: "/account/sales" }, r.fn);
  assert.equal(out.sent, 1);
  const tokenCall = r.calls.find((c) => c.url.includes("oauth2.googleapis.com"));
  assert.match(String(tokenCall.init.body), /grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer/);
  const jwt = new URLSearchParams(String(tokenCall.init.body)).get("assertion").split(".");
  assert.equal(JSON.parse(Buffer.from(jwt[0], "base64url")).alg, "RS256");
  assert.equal(JSON.parse(Buffer.from(jwt[1], "base64url")).iss, "svc@lotly.iam.gserviceaccount.com");
  const send = r.calls.find((c) => c.url.includes("fcm.googleapis.com"));
  assert.equal(send.url, "https://fcm.googleapis.com/v1/projects/lotly-test/messages:send");
  assert.equal(send.init.headers.authorization, "Bearer ya29.test");
  const body = JSON.parse(send.init.body);
  assert.equal(body.message.token, TOK_A);
  assert.equal(body.message.notification.title, "You sold it");
  assert.equal(body.message.data.link, "/account/sales");
  assert.equal(r.calls.filter((c) => c.url.includes("apple.com")).length, 0);
  assert.deepEqual(buildFcmMessage("t", { title: "a", body: "b", link: "/x", type: "new_message" }).message.data, { link: "/x", type: "new_message" });
});

test("iPhone goes through APNs with an ES256 provider token, the app's topic and an unread badge", async () => {
  const { env, db } = db0();
  Object.assign(env, APNS);
  assert.equal(apnsConfigured(env), true);
  db.exec("INSERT INTO notifications VALUES ('n1','u1',NULL),('n2','u1',NULL),('n3','u1',5)");
  await registerPushToken(env, "u1", { platform: "ios", token: TOK_I }, now);
  const r = recorder();
  const out = await sendPushForNotification(env, now, { userId: "u1", type: "new_message", title: "New message", body: "Is this still available?", link: "/account/messages" }, r.fn);
  assert.equal(out.sent, 1);
  const c = r.calls[0];
  assert.equal(c.url, `https://api.push.apple.com/3/device/${TOK_I}`);
  assert.equal(c.init.headers["apns-topic"], "com.lotly.app");
  assert.equal(c.init.headers["apns-push-type"], "alert");
  const [h, p, sig] = c.init.headers.authorization.replace(/^bearer /, "").split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url")), { alg: "ES256", kid: "ABC123DEFG" });
  assert.equal(JSON.parse(Buffer.from(p, "base64url")).iss, "TEAM123456");
  assert.equal(Buffer.from(sig, "base64url").length, 64); // raw r||s, as APNs requires
  const body = JSON.parse(c.init.body);
  assert.equal(body.aps.alert.body, "Is this still available?");
  assert.equal(body.aps.badge, 2);
  assert.equal(body.link, "/account/messages");
  assert.equal(buildApnsBody({ title: "a", body: "b" }).aps.badge, undefined);
  // sandbox builds (TestFlight dev) use the sandbox host
  const r2 = recorder();
  await sendPushForNotification({ ...env, APNS_ENV: "sandbox", APNS_BUNDLE_ID: "com.example.x" }, now + 1, { userId: "u1", type: "new_message", title: "t", body: "b" }, r2.fn);
  assert.match(r2.calls[0].url, /api\.sandbox\.push\.apple\.com/);
  assert.equal(r2.calls[0].init.headers["apns-topic"], "com.example.x");
});

test("tokens the providers say are dead are deleted; other failures keep the token", async () => {
  const { env, db } = db0();
  Object.assign(env, APNS);
  await registerPushToken(env, "u1", { platform: "ios", token: TOK_I }, now);
  const dead = await sendPushForNotification(env, now, { userId: "u1", type: "offer_received", title: "t", body: "b" }, recorder(() => 410).fn);
  assert.deepEqual(dead, { sent: 0, removed: 1 });
  assert.equal(db.prepare("SELECT COUNT(*) n FROM push_tokens").get().n, 0);
  await registerPushToken(env, "u1", { platform: "ios", token: TOK_I }, now);
  const flaky = await sendPushForNotification(env, now, { userId: "u1", type: "offer_received", title: "t", body: "b" }, recorder(() => 500).fn);
  assert.deepEqual(flaky, { sent: 0, removed: 0 });
  assert.equal(db.prepare("SELECT COUNT(*) n FROM push_tokens").get().n, 1);
  const boom = await sendPushForNotification(env, now, { userId: "u1", type: "offer_received", title: "t", body: "b" }, async () => { throw new Error("network"); });
  assert.deepEqual(boom, { sent: 0, removed: 0 });
});

test("quiet hours hold the push back (the in-app notice is still there)", async () => {
  const { env, db } = db0();
  Object.assign(env, APNS);
  await registerPushToken(env, "u1", { platform: "ios", token: TOK_I }, now);
  db.prepare("INSERT INTO notification_prefs VALUES ('u1', ?, 0)").run(JSON.stringify({ quiet_hours: { enabled: true, start: "00:00", end: "23:59", tz: "UTC" } }));
  const r = recorder();
  const out = await sendPushForNotification(env, now, { userId: "u1", type: "new_message", title: "t", body: "b" }, r.fn);
  assert.equal(out.sent, 0);
  assert.equal(r.calls.length, 0);
});
