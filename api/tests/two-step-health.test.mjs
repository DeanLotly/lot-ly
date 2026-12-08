import test from "node:test";
import assert from "node:assert/strict";
import { base32Encode, base32Decode, hotp, totpAt, verifyTotp, sealSecret, openSecret, makeBackupCodes, hashBackupCodes } from "../src/two-step.js";
import { routeOf } from "../src/health.js";

const env = { TOTP_ENC_KEY: Buffer.from(new Uint8Array(32).fill(7)).toString("base64") };

test("RFC 6238 SHA-1 vectors", async () => {
  const secret = base32Encode(new TextEncoder().encode("12345678901234567890"));
  assert.equal((await totpAt(secret, 59)).slice(-6), "287082");
  assert.equal(await totpAt(secret, 1111111109), "081804");
  assert.equal(await totpAt(secret, 1234567890), "005924");
  assert.deepEqual([...base32Decode(secret)], [...new TextEncoder().encode("12345678901234567890")]);
  assert.equal(await hotp(new TextEncoder().encode("12345678901234567890"), 0), "755224");
});

test("verifyTotp window and replay", async () => {
  const secret = base32Encode(crypto.getRandomValues(new Uint8Array(20)));
  const now = 1_800_000_000;
  const code = await totpAt(secret, now);
  const step = await verifyTotp(secret, code, now, 0);
  assert.equal(step, Math.floor(now / 30));
  assert.equal(await verifyTotp(secret, code, now, step), null, "same step cannot be reused");
  assert.equal(await verifyTotp(secret, await totpAt(secret, now - 30), now, 0), step - 1);
  assert.equal(await verifyTotp(secret, await totpAt(secret, now - 90), now, 0), null);
  assert.equal(await verifyTotp(secret, "12345", now, 0), null);
});

test("secrets are sealed with AES-GCM and bound to the user", async () => {
  const sealed = await sealSecret(env, "JBSWY3DPEHPK3PXP", "u1");
  assert.match(sealed, /^v1:/);
  assert.ok(!sealed.includes("JBSWY3DPEHPK3PXP"));
  assert.equal(await openSecret(env, sealed, "u1"), "JBSWY3DPEHPK3PXP");
  assert.equal(await openSecret(env, sealed, "u2"), null);
  assert.equal(await openSecret({}, sealed, "u1"), null);
});

test("backup codes are unique and hashed", async () => {
  const codes = makeBackupCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  codes.forEach((c) => assert.match(c, /^[a-z0-9]{5}-[a-z0-9]{5}$/));
  const h = await hashBackupCodes(codes);
  assert.ok(h.every((x) => /^[0-9a-f]{64}$/.test(x)));
});

test("routeOf collapses ids", () => {
  assert.equal(routeOf("/api/orders/5f2c1d3e-1111-2222-3333-444455556666/pay"), "/api/orders/:id/pay");
  assert.equal(routeOf("/api/lots/123"), "/api/lots/:n");
  assert.equal(routeOf("/api/lots?q=x"), "/api/lots");
});

test("sendAlert 'test' kind goes to the alert address with a plain 'nothing is wrong' message (mocked, nothing is sent)", async () => {
  const { sendAlert, DEFAULT_ALERT_TO } = await import("../src/health.js");
  const real = globalThis.fetch;
  let sent = null;
  globalThis.fetch = async (url, init) => { sent = { url, body: JSON.parse(init.body) }; return new Response(JSON.stringify({ id: "em_test" }), { status: 200 }); };
  try {
    const r = await sendAlert({ RESEND_API_KEY: "re_fake" }, 1_800_000_000, "test", "test", "checking delivery");
    assert.equal(r.ok, true);
    assert.equal(sent.url, "https://api.resend.com/emails");
    assert.deepEqual(sent.body.to, [DEFAULT_ALERT_TO]);
    assert.equal(sent.body.subject, "[Lot-ly] Test alert (nothing is wrong)");
    assert.match(sent.body.text, /Nothing is wrong/);
    assert.match(sent.body.text, /checking delivery/);
  } finally { globalThis.fetch = real; }
});
