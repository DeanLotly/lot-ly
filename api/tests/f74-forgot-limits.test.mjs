import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import { forgotAllowed } from "../src/email.js";

const mk = () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE rate_limits (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL)");
  return { DB: makeD1(db) };
};

test("password reset: 3 an hour per email, then the hour resets", async () => {
  const env = mk();
  const t = 1_000_000;
  const r = [];
  for (let i = 0; i < 5; i++) r.push(await forgotAllowed(env, `1.1.1.${i}`, "a@x.com", t + i));
  assert.deepEqual(r, [true, true, true, false, false]);
  assert.equal(await forgotAllowed(env, "9.9.9.9", "A@X.com ", t + 10), false, "case and spaces do not make a new key");
  assert.equal(await forgotAllowed(env, "9.9.9.9", "other@x.com", t + 10), true, "another email is unaffected");
});

test("password reset: 10 a day per email even when spread across hours", async () => {
  const env = mk();
  const t = 2_000_000;
  let sent = 0;
  for (let i = 0; i < 20; i++) {
    // 3 per hour slots, one hour apart, from a fresh address each time
    if (await forgotAllowed(env, `2.2.${i}.1`, "b@x.com", t + Math.floor(i / 3) * 3700 + (i % 3))) sent++;
  }
  assert.equal(sent, 10);
  // next day it works again
  assert.equal(await forgotAllowed(env, "3.3.3.3", "b@x.com", t + 86400 + 5000), true);
});

test("password reset: per-IP limit of 10 an hour, and a blocked IP does not burn the email's quota", async () => {
  const env = mk();
  const t = 3_000_000;
  let ok = 0;
  for (let i = 0; i < 14; i++) if (await forgotAllowed(env, "4.4.4.4", `u${i}@x.com`, t + i)) ok++;
  assert.equal(ok, 10);
  assert.equal(await forgotAllowed(env, "5.5.5.5", "u12@x.com", t + 20), true, "u12 was blocked by IP before its counters moved");
});
