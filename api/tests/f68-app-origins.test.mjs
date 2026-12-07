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
