import test from "node:test";
import assert from "node:assert/strict";
import { classify, guardApi, boundedBody, isProbePath, isBadUserAgent, rateAllowed, UPLOAD_BODY_CAP, DEFAULT_BODY_CAP } from "../src/guard.js";

const req = (path, { method = "GET", headers = {}, body } = {}) =>
  new Request("https://lot-ly.com" + path, { method, headers: { "user-agent": "Mozilla/5.0", ...headers }, body });
const limiter = (max) => { let n = 0; return { limit: async () => ({ success: ++n <= max }) }; };

test("probe paths are blocked, real routes are not", () => {
  for (const p of ["/wp-login.php", "/.env", "/.git/config", "/xmlrpc.php", "/phpmyadmin/index.php", "/a/b/c.php", "/cgi-bin/x", "/backup.sql", "/wp-admin/"]) assert.equal(isProbePath(p), true, p);
  for (const p of ["/", "/help", "/help/account-safety/prohibited-items", "/item/seed-yoga-mat", "/shop/priya", "/c/women", "/search", "/account/notifications", "/.well-known/security.txt", "/sitemap.xml", "/robots.txt", "/assets/index-abc.js", "/api/lots", "/terms"]) assert.equal(isProbePath(p), false, p);
});

test("scanner user agents", () => {
  assert.equal(isBadUserAgent("sqlmap/1.7.2#stable"), true);
  assert.equal(isBadUserAgent("Mozilla/5.0 (X11; Linux x86_64) Chrome/131"), false);
  assert.equal(isBadUserAgent("node"), false);
  assert.equal(isBadUserAgent("curl/8.5.0"), false);
});

test("classify maps endpoints to limiters and caps", () => {
  assert.equal(classify("POST", "/api/register").cls, "RL_SIGNUP");
  assert.equal(classify("POST", "/api/login").cls, "RL_AUTH");
  assert.equal(classify("POST", "/api/auth/forgot").cls, "RL_AUTH");
  assert.equal(classify("POST", "/api/auth/change-password").cls, "RL_AUTH");
  assert.equal(classify("POST", "/api/upload").cap, UPLOAD_BODY_CAP);
  assert.equal(classify("POST", "/api/upload").cls, "RL_UPLOAD");
  assert.equal(classify("POST", "/api/lots/abc/refresh").cls, "RL_REFRESH");
  assert.equal(classify("POST", "/api/lots/abc/refresh").cap, DEFAULT_BODY_CAP);
  assert.equal(classify("GET", "/api/lots/abc/refresh").cls, "RL_READ");
  assert.equal(classify("POST", "/api/lots/abc/questions").cls, "RL_QUESTION");
  assert.equal(classify("POST", "/api/lots/abc/questions").cap, DEFAULT_BODY_CAP);
  assert.equal(classify("GET", "/api/lots/abc/questions").cls, "RL_READ");
  assert.equal(classify("POST", "/api/lots/abc/questions/qid/answer").cls, "RL_WRITE");
  for (const p of ["/api/lots", "/api/messages", "/api/offers", "/api/bids", "/api/reports", "/api/support/tickets", "/api/claims"]) {
    const c = classify("POST", p);
    assert.equal(c.cls, "RL_WRITE", p);
    assert.equal(c.cap, DEFAULT_BODY_CAP, p);
  }
  assert.equal(classify("GET", "/api/lots").cls, "RL_READ");
  assert.equal(classify("GET", "/api/lots", true).cls, "RL_SEARCH");
  assert.equal(classify("GET", "/api/search/suggest").cls, "RL_SEARCH");
  assert.equal(classify("GET", "/api/image/abc.jpg").cls, "RL_IMG");
  assert.deepEqual(classify("POST", "/api/stripe/webhook"), { cls: null, cap: 512 * 1024, webhook: true });
});

test("guardApi: method, UA, body size, URL length", async () => {
  const env = {};
  assert.equal((await guardApi(req("/api/config", { method: "PROPFIND" }), env, new URL("https://lot-ly.com/api/config"))).status, 405);
  const noUa = new Request("https://lot-ly.com/api/config", { headers: { "user-agent": "" } });
  assert.equal((await guardApi(noUa, env, new URL(noUa.url))).status, 403);
  const big = req("/api/messages", { method: "POST", headers: { "content-length": String(DEFAULT_BODY_CAP + 1) }, body: "x" });
  assert.equal((await guardApi(big, env, new URL(big.url))).status, 413);
  const long = req("/api/lots?q=" + "a".repeat(5000));
  assert.equal((await guardApi(long, env, new URL(long.url))).status, 414);
  const fine = req("/api/lots?limit=24");
  assert.equal(await guardApi(fine, env, new URL(fine.url)), null);
});

test("guardApi: webhooks skip the UA check and the IP limit", async () => {
  const env = { RL_WRITE: limiter(0) };
  const w = new Request("https://lot-ly.com/api/stripe/webhook", { method: "POST", headers: { "user-agent": "" }, body: "{}" });
  assert.equal(await guardApi(w, env, new URL(w.url)), null);
});

test("guardApi: per-IP limiter answers 429 with Retry-After, per class", async () => {
  const env = { RL_SIGNUP: limiter(2), RL_READ: limiter(1000) };
  const r = () => req("/api/register", { method: "POST", headers: { "cf-connecting-ip": "1.2.3.4", "content-length": "2" }, body: "{}" });
  assert.equal(await guardApi(r(), env, new URL("https://lot-ly.com/api/register")), null);
  assert.equal(await guardApi(r(), env, new URL("https://lot-ly.com/api/register")), null);
  const third = await guardApi(r(), env, new URL("https://lot-ly.com/api/register"));
  assert.equal(third.status, 429);
  assert.equal(third.headers.get("retry-after"), "30");
  assert.equal(await guardApi(req("/api/lots"), env, new URL("https://lot-ly.com/api/lots")), null);
});

test("limiter fails open when the binding is missing or throws", async () => {
  assert.equal(await rateAllowed({}, "RL_WRITE", "1.1.1.1"), true);
  assert.equal(await rateAllowed({ RL_WRITE: { limit: async () => { throw new Error("boom"); } } }, "RL_WRITE", "1.1.1.1"), true);
});

test("boundedBody reads at most the cap when there is no Content-Length", async () => {
  const mk = (n) => new Request("https://lot-ly.com/api/x", { method: "POST", body: new ReadableStream({ start(c) { c.enqueue(new Uint8Array(n)); c.close(); } }), duplex: "half" });
  const ok = await boundedBody(mk(100), 1000);
  assert.ok(ok.body && !ok.tooLarge);
  const bad = await boundedBody(mk(5000), 1000);
  assert.equal(bad.tooLarge, true);
});

test("unsubscribe is limited but never UA-blocked; QA key skips only the IP limit", async () => {
  const u = new Request("https://lot-ly.com/api/email/unsubscribe", { method: "POST", headers: { "user-agent": "" }, body: "x=1" });
  assert.equal(await guardApi(u, { RL_AUTH: limiter(5) }, new URL(u.url)), null);
  const env = { RL_WRITE: limiter(0), QA_KEY: "k" };
  const q = () => req("/api/messages", { method: "POST", headers: { "x-lotly-qa": "k", "content-length": "2" }, body: "{}" });
  assert.equal(await guardApi(q(), env, new URL("https://lot-ly.com/api/messages")), null);
  const wrong = req("/api/messages", { method: "POST", headers: { "x-lotly-qa": "nope", "content-length": "2" }, body: "{}" });
  assert.equal((await guardApi(wrong, env, new URL("https://lot-ly.com/api/messages"))).status, 429);
  const big = req("/api/messages", { method: "POST", headers: { "x-lotly-qa": "k", "content-length": "999999" }, body: "x" });
  assert.equal((await guardApi(big, env, new URL("https://lot-ly.com/api/messages"))).status, 413);
});
