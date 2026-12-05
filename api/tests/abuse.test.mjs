import test from "node:test";
import assert from "node:assert/strict";
import { isLegacyHost, legacyHostAllows, bodyTooLarge, validImageKey, plausibleSessionToken, verifyTurnstile, turnstileEnabled, BODY_CAP } from "../src/abuse.js";
import { assertAccountCap, NEW_ACCOUNT_MESSAGES_PER_DAY, NEW_ACCOUNT_LISTINGS_PER_DAY } from "../src/trust.js";

test("workers.dev only serves images, unsubscribe links and the webhook", () => {
  assert.equal(isLegacyHost("lot-ly-api.dean-holdings-fcc.workers.dev"), true);
  assert.equal(isLegacyHost("lot-ly.com"), false);
  assert.equal(legacyHostAllows("GET", "/api/image/abc.jpg"), true);
  assert.equal(legacyHostAllows("POST", "/api/image/abc.jpg"), false);
  assert.equal(legacyHostAllows("POST", "/api/email/unsubscribe"), true);
  assert.equal(legacyHostAllows("GET", "/api/email/unsubscribe"), true);
  assert.equal(legacyHostAllows("POST", "/api/stripe/webhook"), true);
  for (const p of ["/api/lots", "/api/login", "/api/register", "/api/config", "/api/me", "/api/upload"]) assert.equal(legacyHostAllows("GET", p) || legacyHostAllows("POST", p), false, p);
});

test("body cap uses the declared Content-Length", () => {
  const mk = (path, len, method = "POST") => new Request("https://lot-ly.com" + path, { method, headers: len == null ? {} : { "content-length": String(len) }, body: method === "GET" ? undefined : "x" });
  assert.equal(bodyTooLarge(mk("/api/messages", BODY_CAP + 1), "/api/messages"), true);
  assert.equal(bodyTooLarge(mk("/api/messages", 500), "/api/messages"), false);
  assert.equal(bodyTooLarge(mk("/api/upload", 8 * 1024 * 1024), "/api/upload"), false);
  assert.equal(bodyTooLarge(mk("/api/upload", 10 * 1024 * 1024), "/api/upload"), true);
  assert.equal(bodyTooLarge(new Request("https://lot-ly.com/api/lots"), "/api/lots"), false);
});

test("image keys and session tokens are shape-checked before any lookup", () => {
  assert.equal(validImageKey("3f2b1c9a-1111-4222-8333-444455556666.jpg"), true);
  assert.equal(validImageKey("seed-photo_1.webp"), true);
  for (const k of ["", "../secret", "a/b.jpg", "_snap/x", ".hidden", "a..b", "x".repeat(200), "a b.jpg"]) assert.equal(validImageKey(k), false, k);
  assert.equal(plausibleSessionToken("3f2b1c9a-1111-4222-8333-444455556666"), true);
  assert.equal(plausibleSessionToken("abcDEF0123456789_-abcDEF0123456789_-abcDEF"), true);
  for (const t of ["", "Bearer", "short", "has space in it 123456", "x".repeat(300), "a'; DROP TABLE--"]) assert.equal(plausibleSessionToken(t), false, t);
});

test("Turnstile: disabled without keys, strict with them, fails open only when Cloudflare is down", async () => {
  assert.equal(turnstileEnabled({}), false);
  assert.deepEqual(await verifyTurnstile({}, "", "1.1.1.1"), { ok: true, reason: "disabled" });
  const env = { TURNSTILE_SECRET_KEY: "s", TURNSTILE_SITE_KEY: "k" };
  assert.equal(turnstileEnabled(env), true);
  assert.equal((await verifyTurnstile(env, "", "1.1.1.1")).ok, false);
  const yes = async () => ({ ok: true, json: async () => ({ success: true }) });
  const no = async () => ({ ok: true, json: async () => ({ success: false }) });
  const down = async () => { throw new Error("network"); };
  assert.equal((await verifyTurnstile(env, "tok", "1.1.1.1", yes)).ok, true);
  assert.equal((await verifyTurnstile(env, "tok", "1.1.1.1", no)).ok, false);
  assert.equal((await verifyTurnstile(env, "tok", "1.1.1.1", down)).ok, true);
  let body = "";
  await verifyTurnstile(env, "tok", "9.9.9.9", async (_u, init) => { body = String(init.body); return yes(); });
  assert.match(body, /secret=s/);
  assert.match(body, /response=tok/);
  assert.match(body, /remoteip=9.9.9.9/);
});

// Minimal D1 stand-in: routes by SQL text.
const fakeDb = ({ createdAt, messagesToday = 0, listingsToday = 0, activeListings = 0, completedSales = 0 }) => ({
  prepare(sql) {
    return {
      bind() {
        return {
          first: async () => {
            if (sql.includes("FROM users")) return { id: "u", created_at: createdAt, email_verified_at: null };
            if (sql.includes("FROM orders")) return { n: completedSales };
            if (sql.includes("status = 'active'")) return { n: activeListings };
            if (sql.includes("FROM messages m")) return { n: 0 };
            if (sql.includes("FROM offers")) return { n: 0 };
            if (sql.includes("FROM messages WHERE from_user = ? AND created_at >= ?")) return { n: messagesToday };
            if (sql.includes("FROM lots WHERE seller_id = ? AND created_at >= ?")) return { n: listingsToday };
            return { n: 0 };
          },
        };
      },
    };
  },
});

test("new accounts: daily message cap", async () => {
  const now = 1_800_000_000;
  const young = (n) => ({ DB: fakeDb({ createdAt: now - 86400, messagesToday: n }) });
  assert.equal((await assertAccountCap(young(NEW_ACCOUNT_MESSAGES_PER_DAY - 1), "u", now, "chat", { startingNewChat: false })).error, undefined);
  const hit = await assertAccountCap(young(NEW_ACCOUNT_MESSAGES_PER_DAY), "u", now, "chat", { startingNewChat: false });
  assert.equal(hit.status, 429);
  assert.match(hit.error, /60 messages a day/);
  const old = { DB: fakeDb({ createdAt: now - 30 * 86400, messagesToday: 500, completedSales: 3 }) };
  assert.equal((await assertAccountCap(old, "u", now, "chat", { startingNewChat: false })).error, undefined);
});

test("new accounts: daily listing creation cap", async () => {
  const now = 1_800_000_000;
  const env = (n) => ({ DB: fakeDb({ createdAt: now - 3600, listingsToday: n, activeListings: 2 }) });
  assert.equal((await assertAccountCap(env(NEW_ACCOUNT_LISTINGS_PER_DAY - 1), "u", now, "listing", { extraActive: 1 })).error, undefined);
  const hit = await assertAccountCap(env(NEW_ACCOUNT_LISTINGS_PER_DAY), "u", now, "listing", { extraActive: 1 });
  assert.equal(hit.status, 429);
  assert.match(hit.error, /15 listings a day/);
});
