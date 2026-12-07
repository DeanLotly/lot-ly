import test from "node:test";
import assert from "node:assert/strict";
import { isAllowedOrigin, corsHeaders } from "../src/auth.js";

test("the website and the store apps may call the API from the browser; other sites may not", () => {
  for (const o of ["https://lot-ly.com", "https://www.lot-ly.com", "capacitor://localhost", "https://localhost", "http://localhost:5173"]) {
    assert.equal(isAllowedOrigin(o), true, o);
    assert.equal(corsHeaders(o)["Access-Control-Allow-Origin"], o, o);
  }
  for (const o of ["https://evil.example", "https://lot-ly.com.evil.example", "capacitor://evil.example", "ionic://localhost", "http://lot-ly.com", "", null, "null"]) {
    assert.equal(isAllowedOrigin(o), false, String(o));
    assert.equal(corsHeaders(o)["Access-Control-Allow-Origin"], undefined, String(o));
  }
});

test("CORS allows the Authorization header the apps sign in with (no cookies are used)", () => {
  const h = corsHeaders("capacitor://localhost");
  assert.match(h["Access-Control-Allow-Headers"], /Authorization/);
  assert.match(h["Access-Control-Allow-Methods"], /DELETE/);
  assert.equal(h["Access-Control-Allow-Credentials"], undefined);
});

import { verifyTurnstile, turnstileHostAllowed, isAppOriginRequest } from "../src/abuse.js";

const tsEnv = { TURNSTILE_SECRET_KEY: "s", TURNSTILE_SITE_KEY: "k" };
const reply = (hostname, success = true) => async () => ({ ok: true, json: async () => ({ success, hostname }) });

test("turnstile: web tokens must be solved on lot-ly.com; localhost tokens only count for the app", async () => {
  assert.equal((await verifyTurnstile(tsEnv, "t", "1.1.1.1", reply("lot-ly.com"))).ok, true);
  assert.equal((await verifyTurnstile(tsEnv, "t", "1.1.1.1", reply("www.lot-ly.com"))).ok, true);
  // a localhost token on a web request is refused...
  const web = await verifyTurnstile(tsEnv, "t", "1.1.1.1", reply("localhost"), { appOrigin: false });
  assert.deepEqual(web, { ok: false, reason: "hostname" });
  // ...but accepted from the app's origin
  assert.equal((await verifyTurnstile(tsEnv, "t", "1.1.1.1", reply("localhost"), { appOrigin: true })).ok, true);
  // other hostnames never pass, even from the app
  assert.equal((await verifyTurnstile(tsEnv, "t", "1.1.1.1", reply("evil.example"), { appOrigin: true })).ok, false);
  assert.equal((await verifyTurnstile(tsEnv, "t", "1.1.1.1", reply("lot-ly.com.evil.example"))).ok, false);
  // Cloudflare rejecting the token is still a rejection
  assert.equal((await verifyTurnstile(tsEnv, "t", "1.1.1.1", reply("lot-ly.com", false))).ok, false);
  assert.equal(turnstileHostAllowed(undefined, false), true);
});

test("app origin detection reads the Origin header exactly", () => {
  const req = (o) => ({ headers: new Headers(o ? { origin: o } : {}) });
  assert.equal(isAppOriginRequest(req("capacitor://localhost")), true);
  assert.equal(isAppOriginRequest(req("https://localhost")), true);
  assert.equal(isAppOriginRequest(req("https://lot-ly.com")), false);
  assert.equal(isAppOriginRequest(req("http://localhost:5173")), false);
  assert.equal(isAppOriginRequest(req(null)), false);
});
