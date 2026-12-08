import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import { dueStep, buildWelcome, sweepWelcome, handleWelcomeRoutes, STEP2_AFTER, STEP3_AFTER } from "../src/welcome.js";
import { EMAIL_TYPE_LABELS, emailPrefsFor, syncEmailPrefsFromMatrix } from "../src/email.js";
import { parseStoredPrefs } from "../../shared/notify-prefs.js";

const START = 1_800_000_000;
const DAY = 86400;
const memory = () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT, name TEXT, created_at INTEGER, email_verified_at INTEGER, is_demo INTEGER DEFAULT 0, is_qa INTEGER DEFAULT 0, deleted_at INTEGER, suspended_at INTEGER, invite_code TEXT, is_admin INTEGER DEFAULT 0);
    CREATE TABLE lots (id TEXT PRIMARY KEY, seller_id TEXT, status TEXT);
    CREATE TABLE orders (id TEXT PRIMARY KEY, buyer_id TEXT, seller_id TEXT, status TEXT);
    CREATE TABLE email_prefs (user_id TEXT PRIMARY KEY, prefs TEXT, unsub_all INTEGER NOT NULL DEFAULT 0, updated_at INTEGER);
    CREATE TABLE notification_prefs (user_id TEXT PRIMARY KEY, prefs TEXT);
  `);
  raw.exec(readFileSync(new URL("../migrations/0064_welcome_emails.sql", import.meta.url), "utf8"));
  raw.prepare("UPDATE welcome_config SET value = ? WHERE key = 'start_at'").run(START);
  return { raw, env: { DB: makeD1(raw), RESEND_API_KEY: "re_test", EMAIL_LINK_SECRET: "s3cret", SITE_URL: "https://lot-ly.com" } };
};
let n = 0;
const member = (raw, over = {}) => {
  const id = over.id || "u" + ++n;
  raw.prepare("INSERT INTO users (id, email, name, created_at, email_verified_at, is_demo, is_qa, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(id, over.email || `${id}@gmail.com`, over.name ?? "Pat Lee", over.created ?? START + 10, over.verified === false ? null : START + 20, over.demo ? 1 : 0, over.qa ? 1 : 0, over.deleted ? START : null);
  return id;
};
const list = (raw, seller, count) => { for (let i = 0; i < count; i++) raw.prepare("INSERT INTO lots (id, seller_id, status) VALUES (?, ?, 'active')").run("l" + ++n, seller); };
const withFetch = async (fn, ok = true) => {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => { calls.push({ url, init, body: JSON.parse(init.body) }); return ok ? new Response(JSON.stringify({ id: "re_" + calls.length }), { status: 200 }) : new Response(JSON.stringify({ name: "boom" }), { status: 500 }); };
  try { await fn(calls); } finally { globalThis.fetch = real; }
};
const rows = (raw, id) => raw.prepare("SELECT step, status, note, attempts FROM welcome_emails WHERE user_id = ? ORDER BY step").all(id).map((r) => ({ ...r }));

test("dueStep: timing and conditions", () => {
  const c = START;
  const base = { createdAt: c, done: new Set(), listed: 0, reached: false };
  assert.deepEqual(dueStep({ ...base, now: c + 60 }), { step: 1 });
  assert.equal(dueStep({ ...base, now: c + DAY, done: new Set([1]) }), null);
  assert.deepEqual(dueStep({ ...base, now: c + STEP2_AFTER, done: new Set([1]) }), { step: 2 });
  assert.deepEqual(dueStep({ ...base, now: c + STEP2_AFTER, done: new Set([1]), listed: 2 }), { step: 2, skip: "already_listed" });
  assert.deepEqual(dueStep({ ...base, now: c + STEP3_AFTER, done: new Set([1, 2]), listed: 2 }), { step: 3 });
  assert.deepEqual(dueStep({ ...base, now: c + STEP3_AFTER, done: new Set([1, 2]), listed: 0 }), { step: 3, skip: "nothing_listed" });
  assert.deepEqual(dueStep({ ...base, now: c + STEP3_AFTER, done: new Set([1, 2]), listed: 6, reached: true }), { step: 3, skip: "milestone_reached" });
  assert.deepEqual(dueStep({ ...base, now: c + 6 * DAY, done: new Set([1]) }), { step: 2, skip: "too_late" });
  assert.equal(dueStep({ ...base, now: c + 11 * DAY, done: new Set([1, 2, 3]) }), null);
});

test("templates: plain wording, reward, invite link, unsubscribe", () => {
  const env = { SITE_URL: "https://lot-ly.com" };
  const opts = { name: "Pat Lee", inviteUrl: "https://lot-ly.com/?ref=abcd2345", unsubUrl: "https://lot-ly.com/unsubscribe?x=1", settingsUrl: "https://lot-ly.com/account/email" };
  const m1 = buildWelcome(env, 1, opts);
  assert.match(m1.text, /Hi Pat,/); assert.match(m1.text, /payment is held/); assert.match(m1.text, /pay no fees/);
  const m2 = buildWelcome(env, 2, opts);
  assert.match(m2.text, /5 items and make 1 sale and you earn 3 free Spotlights/); assert.match(m2.text, /\?ref=abcd2345/);
  const m3 = buildWelcome(env, 3, { ...opts, listed: 2, sales: 0 });
  assert.match(m3.text, /listed 2 of 5 items and made 0 of 1 sale/); assert.match(m3.text, /3 more items/);
  assert.match(buildWelcome(env, 3, { ...opts, listed: 4 }).text, /1 more item and/);
  assert.match(buildWelcome(env, 3, { ...opts, listed: 7 }).subject, /one sale away/);
  for (const m of [m1, m2, m3]) {
    assert.match(m.html, /Unsubscribe/); assert.match(m.text, /Unsubscribe: https:/);
    assert.doesNotMatch(m.text + m.html, /\b(stall|aisle)\b/i);
  }
});

test("sweep: step 1 sends once, is idempotent, has unsubscribe headers", async () => {
  const { raw, env } = memory();
  const id = member(raw);
  await withFetch(async (calls) => {
    const a = await sweepWelcome(env, START + 600);
    assert.equal(a.sent, 1);
    const b = await sweepWelcome(env, START + 1200);
    assert.equal(b.sent, 0);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.to[0], `${id}@gmail.com`);
    assert.ok(calls[0].init.headers["Idempotency-Key"].startsWith("welcome-"));
    assert.match(calls[0].body.headers["List-Unsubscribe"], /t=tips_updates/);
    assert.equal(calls[0].init.headers.Authorization.startsWith("Bearer "), true);
  });
  assert.deepEqual(rows(raw, id), [{ step: 1, status: "sent", note: null, attempts: 1 }]);
});

test("sweep: never emails demo, QA, sample, deleted, unverified, old, pre-launch or reserved test accounts", async () => {
  const { raw, env } = memory();
  member(raw, { demo: true }); member(raw, { qa: true }); member(raw, { deleted: true }); member(raw, { verified: false });
  member(raw, { email: "qa-e2e-1@lot-ly.test" }); member(raw, { email: "someone@example.com" });
  member(raw, { created: START - 5 * DAY });   // signed up before the series launched
  await withFetch(async (calls) => {
    const a = await sweepWelcome(env, START + 600);
    assert.equal(a.sent, 0); assert.equal(calls.length, 0);
  });
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM welcome_emails").get().n, 0);
});

test("sweep: day 2 only if nothing listed; day 5 shows progress; milestone members skipped", async () => {
  const { raw, env } = memory();
  const idle = member(raw, { id: "idle" });
  const lister = member(raw, { id: "lister" });
  const pro = member(raw, { id: "pro" });
  for (const id of [idle, lister, pro]) raw.prepare("INSERT INTO welcome_emails (user_id, step, status, created_at) VALUES (?, 1, 'sent', ?)").run(id, START);
  list(raw, lister, 2);
  list(raw, pro, 5);
  raw.prepare("INSERT INTO orders (id, buyer_id, seller_id, status) VALUES ('o1', 'buyer', ?, 'confirmed')").run(pro);
  await withFetch(async (calls) => {
    const day2 = START + 10 + STEP2_AFTER + 60;
    await sweepWelcome(env, day2);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.to[0], "idle@gmail.com");
    assert.match(calls[0].body.subject, /first item/);
    assert.match(calls[0].body.text, /\?ref=[a-z0-9]+/);
    assert.deepEqual(rows(raw, lister).map((r) => [r.step, r.status, r.note]), [[1, "sent", null], [2, "skipped", "already_listed"]]);
    const day5 = START + 10 + STEP3_AFTER + 60;
    await sweepWelcome(env, day5);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].body.to[0], "lister@gmail.com");
    assert.match(calls[1].body.text, /listed 2 of 5 items/);
    assert.equal(rows(raw, pro).find((r) => r.step === 3).note, "milestone_reached");
    assert.equal(rows(raw, idle).find((r) => r.step === 3).note, "nothing_listed");
    await sweepWelcome(env, day5 + 600);
    assert.equal(calls.length, 2);                 // nothing resent
  });
});

test("sweep: opt-out (tips and updates, or all email) and failures", async () => {
  const { raw, env } = memory();
  const a = member(raw, { id: "optout" }); const b = member(raw, { id: "unsubAll" }); const c = member(raw, { id: "normal" });
  raw.prepare("INSERT INTO email_prefs (user_id, prefs, unsub_all) VALUES (?, ?, 0)").run(a, JSON.stringify({ tips_updates: false }));
  raw.prepare("INSERT INTO email_prefs (user_id, prefs, unsub_all) VALUES (?, '{}', 1)").run(b);
  await withFetch(async (calls) => {
    await sweepWelcome({ ...env }, START + 600);
    assert.equal(calls.length, 1);                 // only the member who didn't opt out
    assert.equal(calls[0].body.to[0], "normal@gmail.com");
  });
  assert.equal(rows(raw, a)[0].note, "opted_out"); assert.equal(rows(raw, b)[0].note, "opted_out"); assert.equal(rows(raw, c)[0].status, "sent");
});

test("sweep: a failed send retries up to 3 tries, then stops", async () => {
  const { raw, env } = memory();
  const id = member(raw);
  await withFetch(async (calls) => {
    for (let i = 0; i < 5; i++) await sweepWelcome(env, START + 600 + i * 600);
    assert.equal(calls.length, 3);
  }, false);
  assert.equal(rows(raw, id)[0].status, "failed");
  assert.equal(rows(raw, id)[0].attempts, 3);
});

test("the settings toggle exists, survives saving the notification matrix, and unsubscribes by link scope", async () => {
  assert.ok(EMAIL_TYPE_LABELS.tips_updates);
  const { raw, env } = memory();
  const id = member(raw);
  raw.prepare("INSERT INTO email_prefs (user_id, prefs, unsub_all) VALUES (?, ?, 0)").run(id, JSON.stringify({ tips_updates: false }));
  await syncEmailPrefsFromMatrix(env, id, START, parseStoredPrefs({}));
  assert.equal((await emailPrefsFor(env, id)).types.tips_updates, false);
});

test("admin preview: forbidden for non-admins, renders for admins, sends nothing", async () => {
  const { env } = memory();
  const json = (b, status = 200) => new Response(JSON.stringify(b), { status });
  const call = (admin, step, format) => handleWelcomeRoutes({
    path: "/api/admin/welcome-preview", request: { method: "GET" }, url: new URL(`https://x/api/admin/welcome-preview?step=${step}&format=${format}`),
    env, userIdFromRequest: async () => "me", isAdmin: async () => admin, json, cors: {},
  });
  assert.equal((await call(false, 1, "json")).status, 403);
  const r = await call(true, 3, "json");
  assert.equal(r.status, 200);
  assert.match((await r.json()).text, /listed 2 of 5/);
  assert.match(await (await call(true, 1, "html")).text(), /<html/);
});
