import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import { buildDigestContent, digestPassDue, sendSavedSearchDigests, DIGEST_HIT_MAX_AGE } from "../src/email.js";

const NOW = 1_800_001_980; // minute 3 of a half hour: the digest pass is due
const DAY = 86400;

const setup = () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT, name TEXT, is_demo INTEGER DEFAULT 0, email_verified_at INTEGER);
    CREATE TABLE notifications (id TEXT PRIMARY KEY, user_id TEXT, type TEXT, title TEXT, body TEXT, link TEXT, entity_type TEXT, entity_id TEXT, event_key TEXT, read_at INTEGER, created_at INTEGER);
    CREATE TABLE notification_prefs (user_id TEXT PRIMARY KEY, prefs TEXT NOT NULL DEFAULT '{}', updated_at INTEGER);
    CREATE TABLE email_prefs (user_id TEXT PRIMARY KEY, prefs TEXT, unsub_all INTEGER NOT NULL DEFAULT 0, updated_at INTEGER);
    CREATE TABLE email_log (id TEXT PRIMARY KEY, user_id TEXT, type TEXT NOT NULL, thread_key TEXT, to_domain TEXT, status TEXT NOT NULL, provider_id TEXT, error TEXT, created_at INTEGER NOT NULL);
    CREATE TABLE saved_searches (id TEXT PRIMARY KEY, user_id TEXT, name TEXT, filters TEXT, created_at INTEGER, updated_at INTEGER);
  `);
  raw.exec(readFileSync(new URL("../migrations/0046_saved_search_alerts_ship_badge.sql", import.meta.url), "utf8").replace(/CREATE INDEX IF NOT EXISTS idx_orders_seller_pending[^;]*;/, ""));
  return { raw, DB: makeD1(raw) };
};
const user = (raw, id, email, verified = NOW - 100 * DAY) => raw.prepare("INSERT INTO users (id, email, name, email_verified_at) VALUES (?, ?, ?, ?)").run(id, email, id, verified);
const hit = (raw, userId, lot, at = NOW - 3600, title = "Brass lamp") => raw.prepare("INSERT INTO saved_search_hits (search_id, lot_id, user_id, search_name, title, price_cents, created_at) VALUES (?, ?, ?, 'Lamps', ?, 2500, ?)").run("s-" + userId, lot, userId, title, at);
const waiting = (raw, userId) => raw.prepare("SELECT COUNT(*) AS n FROM saved_search_hits WHERE user_id = ? AND emailed_at IS NULL").get(userId).n;

// Resend is replaced for every test here: nothing in this file can reach a real mailbox.
const withFakeResend = async (fn) => {
  const sent = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => { sent.push({ url: String(url), body: JSON.parse(init.body) }); return new Response(JSON.stringify({ id: "fake-" + sent.length }), { status: 200 }); };
  try { await fn(sent); } finally { globalThis.fetch = real; }
};
const envFor = (DB) => ({ DB, RESEND_API_KEY: "re_fake", EMAIL_LINK_SECRET: "secret", SITE_URL: "https://lot-ly.com" });

test("the digest pass is due twice an hour, so the cron reads the waiting rows twice an hour at most", () => {
  const due = [];
  for (let m = 0; m < 60; m++) if (digestPassDue(1_800_000_000 - (1_800_000_000 % 3600) + m * 60)) due.push(m);
  assert.equal(due.length, 2);
  assert.ok(due.every((m) => m % 30 === due[0] % 30));
});

test("buildDigestContent: one line per listing, a matching heading, at most ten lines and a 'more' note", () => {
  const one = buildDigestContent([{ lot_id: "a", title: "Brass lamp", price_cents: 2500, search_name: "Lamps" }], [], "https://lot-ly.com");
  assert.equal(one.heading, "A new listing matches your saved search");
  assert.match(one.lines[0], /Brass lamp · \$25\.00 \(matches “Lamps”\)/);
  assert.equal(one.firstLink, "https://lot-ly.com/item/a");
  const many = buildDigestContent(Array.from({ length: 13 }, (_, i) => ({ lot_id: "l" + i, title: "T" + i, search_name: "S" })), [], "https://lot-ly.com");
  assert.equal(many.heading, "13 new listings match your saved searches");
  assert.equal(many.lines.length, 11);
  assert.match(many.lines[10], /and 3 more/);
  const dup = buildDigestContent([{ lot_id: "x", title: "A", search_name: "S1" }, { lot_id: "x", title: "A", search_name: "S2" }], [], "https://lot-ly.com");
  assert.equal(dup.count, 1, "the same listing matching two searches is one line");
  const mixed = buildDigestContent([{ lot_id: "a", title: "A", search_name: "S" }], [{ body: "Shop posted a thing", link: "/item/z", entity_id: "z" }], "https://lot-ly.com");
  assert.equal(mixed.heading, "Today on Lot-ly");
});

test("the digest: skipped outside the half-hour pass, one email per member per day, hits marked done", async () => {
  const { raw, DB } = setup();
  user(raw, "u1", "real.person@pm.me");
  hit(raw, "u1", "lot1"); hit(raw, "u1", "lot2", NOW - 60, "Teak table");
  await withFakeResend(async (sent) => {
    assert.deepEqual(await sendSavedSearchDigests(envFor(DB), NOW + 60), { skipped: true });
    assert.equal(sent.length, 0);
    const stats = await sendSavedSearchDigests(envFor(DB), NOW);
    assert.equal(stats.sent, 1);
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0].body.to, ["real.person@pm.me"]);
    assert.match(sent[0].body.subject, /2 new listings match your saved searches/);
    assert.match(sent[0].body.text, /Brass lamp/);
    assert.equal(waiting(raw, "u1"), 0, "both hits are done");
    // New matches the same day wait for tomorrow's pass: one email per day.
    hit(raw, "u1", "lot3", NOW + 100);
    await sendSavedSearchDigests(envFor(DB), NOW + 1800, { force: true });
    assert.equal(sent.length, 1);
    assert.equal(waiting(raw, "u1"), 1);
    await sendSavedSearchDigests(envFor(DB), NOW + DAY + 120, { force: true });
    assert.equal(sent.length, 2);
  });
});

test("the digest respects the member's settings and never emails unverified, demo or reserved test addresses", async () => {
  const { raw, DB } = setup();
  user(raw, "off", "off@pm.me"); hit(raw, "off", "l1");
  raw.prepare("INSERT INTO notification_prefs (user_id, prefs) VALUES ('off', ?)").run(JSON.stringify({ matrix: { saved_searches: { in_app: true, email_digest: false, email_instant: false } } }));
  user(raw, "unsub", "unsub@pm.me"); hit(raw, "unsub", "l2");
  raw.prepare("INSERT INTO email_prefs (user_id, prefs, unsub_all) VALUES ('unsub', '{}', 1)").run();
  user(raw, "unv", "unverified@pm.me", null); hit(raw, "unv", "l3");
  user(raw, "qa", "qa-e2e@lot-ly.test"); hit(raw, "qa", "l4");
  await withFakeResend(async (sent) => {
    await sendSavedSearchDigests(envFor(DB), NOW);
    assert.equal(sent.length, 0, "nothing was sent");
  });
  // Members who said no (or whose address can never receive) have their rows dropped, so they are not read again every pass.
  assert.equal(waiting(raw, "off"), 0);
  assert.equal(waiting(raw, "unsub"), 0);
  assert.equal(waiting(raw, "qa"), 0);
  // An unverified member might verify tomorrow, so the row waits.
  assert.equal(waiting(raw, "unv"), 1);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM email_log").get().n, 0, "no email_log rows for any of them");
});

test("quiet hours defer the digest; waiting rows older than three days are dropped; a failed send keeps the rows for the next pass", async () => {
  const { raw, DB } = setup();
  user(raw, "q", "quiet@pm.me"); hit(raw, "q", "l1");
  raw.prepare("INSERT INTO notification_prefs (user_id, prefs) VALUES ('q', ?)").run(JSON.stringify({ quiet_hours: { enabled: true, start: "00:00", end: "23:59", tz: "America/Chicago" } }));
  user(raw, "old", "old@pm.me"); hit(raw, "old", "l2", NOW - DIGEST_HIT_MAX_AGE - 10);
  await withFakeResend(async (sent) => {
    await sendSavedSearchDigests(envFor(DB), NOW);
    assert.equal(sent.length, 0);
  });
  assert.equal(waiting(raw, "q"), 1, "deferred, not lost");
  assert.equal(waiting(raw, "old"), 0, "stale rows are pruned");
  // A provider failure leaves the rows waiting.
  user(raw, "f", "fail@pm.me"); hit(raw, "f", "l9");
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response("{}", { status: 500 });
  try { await sendSavedSearchDigests(envFor(DB), NOW); } finally { globalThis.fetch = real; }
  assert.equal(waiting(raw, "f"), 1);
  assert.equal(raw.prepare("SELECT status FROM email_log WHERE user_id = 'f'").get().status, "failed");
});

test("migration 0046: category is copied out of existing filters, and the waiting rows have a partial index", () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec("CREATE TABLE saved_searches (id TEXT PRIMARY KEY, user_id TEXT, name TEXT, filters TEXT, created_at INTEGER, updated_at INTEGER);");
  raw.exec("CREATE TABLE orders (id TEXT PRIMARY KEY, seller_id TEXT, status TEXT);");
  raw.prepare("INSERT INTO saved_searches VALUES ('a','u','n',?,1,1)").run(JSON.stringify({ category: "home", q: "lamp" }));
  raw.prepare("INSERT INTO saved_searches VALUES ('b','u','n',?,1,1)").run(JSON.stringify({ category: "All" }));
  raw.prepare("INSERT INTO saved_searches VALUES ('c','u','n',?,1,1)").run("not json");
  raw.exec(readFileSync(new URL("../migrations/0046_saved_search_alerts_ship_badge.sql", import.meta.url), "utf8"));
  const cat = (id) => raw.prepare("SELECT category, alerts, email_digest FROM saved_searches WHERE id = ?").get(id);
  assert.equal(cat("a").category, "home");
  assert.equal(cat("b").category, "");
  assert.equal(cat("c").category, "");
  assert.equal(cat("a").alerts, 1, "existing searches keep their in-app alerts");
  assert.equal(cat("a").email_digest, 0, "the email digest is opt-in");
  const plan = raw.prepare("EXPLAIN QUERY PLAN SELECT * FROM saved_search_hits WHERE emailed_at IS NULL ORDER BY created_at LIMIT 300").all().map((r) => r.detail).join(" ");
  assert.match(plan, /idx_ss_hits_waiting/);
  const plan2 = raw.prepare("EXPLAIN QUERY PLAN SELECT COUNT(*) FROM orders WHERE seller_id = 'x' AND status = 'pending'").all().map((r) => r.detail).join(" ");
  assert.match(plan2, /idx_orders_seller_pending/);
  const plan3 = raw.prepare("EXPLAIN QUERY PLAN SELECT id FROM saved_searches WHERE alerts = 1 AND category IN ('', 'home') AND user_id != 'z' LIMIT 400").all().map((r) => r.detail).join(" ");
  assert.match(plan3, /idx_saved_searches_match/);
});
