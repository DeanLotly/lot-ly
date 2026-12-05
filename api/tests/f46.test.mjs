import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import { servePublic, bumpCacheVersion, syncCacheVersion, isPublicWrite, _resetSnapshotMemory, VERSION_CHECK_MS } from "../src/snapshot.js";
import { statesForZip, checkZipState } from "../../shared/zip-state.js";
import { validateAddress } from "../../shared/address.js";
import { parseShipFrom } from "../src/ship-from.js";
import { combineShipping, parseCombinedShip, rulesOf, describeCombinedShip } from "../../shared/combined-shipping.js";
import { renderAutoReply, DEFAULT_AUTO_REPLY, templateOf } from "../../shared/auto-reply.js";
import { cleanReplyTemplate, autoReplyOnce, accrueAwayPause, accrueShipPause, endDueVacations } from "../src/away.js";
import { unverifiedOfferRule, offerTrust, UNVERIFIED_MAX_CENTS, UNVERIFIED_MAX_OPEN } from "../src/offer-trust.js";

const NOW = 1_800_000_000;
const DAY = 86400;

const db = () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, email_verified_at INTEGER, vacation_mode INTEGER NOT NULL DEFAULT 0, vacation_until INTEGER, vacation_message TEXT, vacation_started_at INTEGER, vacation_back_for INTEGER, vacation_back_cursor TEXT);
    CREATE TABLE messages (id TEXT PRIMARY KEY, lot_id TEXT, from_user TEXT, to_user TEXT, body TEXT, created_at INTEGER, kind TEXT NOT NULL DEFAULT 'user');
    CREATE TABLE orders (id TEXT PRIMARY KEY, seller_id TEXT, status TEXT, cancelled_at INTEGER, shipped_at INTEGER, checkout_completed_at INTEGER, shipping_type TEXT);
    CREATE TABLE offers (id TEXT PRIMARY KEY, buyer_id TEXT, status TEXT, from_role TEXT);
  `);
  raw.exec(readFileSync(new URL("../migrations/0044_autoreply_combined_shipping_cache_version.sql", import.meta.url), "utf8"));
  return { raw, DB: makeD1(raw) };
};

// ---------- (c) cross-isolate cache version ----------
test("cache version: a bump elsewhere drops this isolate's copy within VERSION_CHECK_MS, and idle isolates cost no reads", async () => {
  _resetSnapshotMemory();
  const { raw, DB } = db();
  let reads = 0;
  const env = { DB: { prepare: (sql) => { if (/cache_version WHERE/.test(sql)) reads += 1; return DB.prepare(sql); } } };
  let status = "active"; let produced = 0;
  const url = new URL("https://x.test/api/lots/abc");
  const t0 = NOW * 1000;
  const read = (at) => servePublic({ env, ctx: null, url, ttl: 600, produce: async () => { produced += 1; return Response.json({ status }); }, now: at }).then((r) => r.json());
  assert.equal((await read(t0)).status, "active");
  assert.equal(reads, 1, "the first read learns the version");
  status = "sold";
  raw.prepare("UPDATE cache_version SET v = v + 1 WHERE id = 1").run(); // another isolate handled the purchase
  assert.equal((await read(t0 + 1000)).status, "active", "inside the check interval the copy is reused with no extra read");
  assert.equal(reads, 1);
  assert.equal((await read(t0 + VERSION_CHECK_MS + 1)).status, "sold", "after the interval one primary-key read notices the bump");
  assert.equal(reads, 2);
  assert.equal(produced, 2);
  assert.equal((await read(t0 + VERSION_CHECK_MS + 2)).status, "sold");
  assert.equal(produced, 2, "and the fresh copy is cached again");
  assert.equal(reads, 2);
});

test("cache version: bumpCacheVersion writes one row, keeps this isolate current, and a missing or broken version row never breaks reads", async () => {
  _resetSnapshotMemory();
  const { raw, DB } = db();
  const env = { DB };
  assert.equal(await bumpCacheVersion(env), true);
  assert.equal(raw.prepare("SELECT v FROM cache_version WHERE id = 1").get().v, 1);
  assert.equal(await syncCacheVersion(env, NOW * 1000), false, "our own bump is not news");
  raw.exec("DROP TABLE cache_version");
  _resetSnapshotMemory();
  assert.equal(await syncCacheVersion(env, NOW * 1000), false);
  assert.equal(await bumpCacheVersion(env), false);
  const r = await servePublic({ env, ctx: null, url: new URL("https://x.test/api/a"), ttl: 15, produce: async () => Response.json({ ok: 1 }), now: NOW * 1000 });
  assert.equal(r.status, 200);
});

test("cache version: which writes bump it, and the Worker wires it into fetch and the cron", () => {
  assert.equal(isPublicWrite("POST", "/api/bids"), true);
  assert.equal(isPublicWrite("PUT", "/api/lots/abc"), true);
  assert.equal(isPublicWrite("POST", "/api/stripe/webhook"), true);
  assert.equal(isPublicWrite("POST", "/api/messages"), false);
  assert.equal(isPublicWrite("POST", "/api/notifications/read"), false);
  assert.equal(isPublicWrite("POST", "/api/login"), false);
  assert.equal(isPublicWrite("GET", "/api/bids"), false);
  const src = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  assert.match(src, /if \(changed\) await bumpCacheVersion\(env\)/);
});

// ---------- (d) ZIP to state ----------
test("ZIP to state: typos are caught, border ZIP3s allow both states, unknown ZIP3s and territories are not blocked", () => {
  assert.deepEqual(statesForZip("97201"), ["OR"]);
  assert.deepEqual(statesForZip("97201-1234"), ["OR"]);
  assert.equal(statesForZip("abc"), null);
  assert.equal(checkZipState("97201", "OR").ok, true);
  const bad = checkZipState("97201", "CA");
  assert.equal(bad.ok, false); assert.deepEqual(bad.expected, ["OR"]); assert.match(bad.message, /ZIP 97201 is in OR, not CA/);
  assert.equal(checkZipState("97635", "CA").ok, true, "976 straddles OR and CA");
  assert.equal(checkZipState("97635", "OR").ok, true);
  assert.equal(checkZipState("14201", "NJ").ok, false);
  assert.equal(checkZipState("00601", "PR").ok, true);
  assert.equal(checkZipState("96799", "AS").ok, true);
  assert.equal(checkZipState("09001", "AE").ok, true);
  assert.equal(checkZipState("12345", "").ok, true, "no state, nothing to compare");
});

test("saving an address: a mismatched ZIP is refused with a code, and goes through once confirmed", () => {
  const a = { name: "Sam", line1: "1 Main St", city: "Portland", state: "CA", zip: "97201" };
  const r = validateAddress(a);
  assert.equal(r.code, "zip_state_mismatch"); assert.equal(r.field, "zip"); assert.equal(r.can_override, true); assert.deepEqual(r.expected, ["OR"]);
  const ok = validateAddress({ ...a, confirm_zip_state: true });
  assert.equal(ok.address.state, "CA"); assert.equal(ok.address.zip, "97201");
  assert.ok(validateAddress({ ...a, state: "Oregon" }).address, "a matching address needs nothing");
  assert.ok(validateAddress({ ...a, country: "CA", state: "ON", zip: "M5V 2T6" }).address, "other countries keep the loose rules");
});

test("ship-from: the same check, with the same confirmation", () => {
  const input = { line1: "1 Dock St", city: "Portland", state: "CA", zip: "97201" };
  const r = parseShipFrom(input, null, "Shop");
  assert.equal(r.code, "zip_state_mismatch"); assert.equal(r.field, "zip");
  const ok = parseShipFrom({ ...input, confirm_zip_state: true }, null, "Shop");
  assert.ok(ok.shipFrom); assert.equal(ok.shipFrom.state, "CA");
  assert.ok(parseShipFrom({ zip: "97201" }, null, "Shop").shipFrom, "ZIP alone has no state to compare");
});

// ---------- (b) combined shipping ----------
test("combined shipping: additional-item flat price and percent, free over $X, the seller's flat bundle rate, pickup", () => {
  const S = [{ type: "flat", cents: 500 }, { type: "flat", cents: 400 }, { type: "free", cents: 0 }];
  const base = combineShipping(S, null, { itemPrice: 3000 });
  assert.equal(base.cents, 500); assert.equal(base.source, "max_item"); assert.equal(base.label, "Combined shipping $5.00");
  const flat = combineShipping(S, { addl_type: "flat", addl_cents: 100 }, { itemPrice: 3000 });
  assert.equal(flat.cents, 600, "$5 + $1 for the $4 item (never more than its own) + $0 for the free one"); assert.equal(flat.saved, 300);
  const capped = combineShipping(S, { addl_type: "flat", addl_cents: 900 }, { itemPrice: 3000 });
  assert.equal(capped.cents, 900, "an additional item never costs more than its own shipping: 500 + min(400, 900)");
  const pct = combineShipping(S, { addl_type: "percent", addl_percent: 50 }, { itemPrice: 3000 });
  assert.equal(pct.cents, 700);
  const under = combineShipping(S, { free_over_cents: 5000 }, { itemPrice: 4999 });
  assert.equal(under.cents, 500);
  const free = combineShipping(S, { free_over_cents: 5000 }, { itemPrice: 5000 });
  assert.equal(free.cents, 0); assert.equal(free.type, "free"); assert.equal(free.source, "free_over"); assert.match(free.label, /Free shipping on orders of \$50\.00/);
  const rate = combineShipping(S, { addl_type: "flat", addl_cents: 100 }, { flatCents: 750, itemPrice: 3000 });
  assert.equal(rate.cents, 750, "the seller's single bundle rate wins over the additional-item rule"); assert.equal(rate.source, "seller_bundle_rate");
  assert.equal(combineShipping(S, { free_over_cents: 2000 }, { flatCents: 750, itemPrice: 3000 }).cents, 0, "free shipping still applies on top");
  assert.equal(combineShipping([{ type: "pickup", cents: 0 }, { type: "pickup", cents: 0 }], { free_over_cents: 100 }).type, "pickup");
  assert.equal(combineShipping([{ type: "pickup", cents: 0 }, { type: "flat", cents: 500 }], null, {}).cents, 500, "pickup items add nothing");
});

test("combined shipping rules: parsed strictly, stored as JSON, described in plain words", () => {
  assert.deepEqual(parseCombinedShip(null), { rules: null });
  assert.deepEqual(parseCombinedShip({}), { rules: null });
  assert.deepEqual(parseCombinedShip({ addl_type: "flat", addl_cents: 150, free_over_cents: 7500 }).rules, { addl_type: "flat", addl_cents: 150, free_over_cents: 7500 });
  assert.equal(parseCombinedShip({ addl_type: "flat", addl_cents: -1 }).field, "addl_cents");
  assert.equal(parseCombinedShip({ addl_type: "percent", addl_percent: 0 }).field, "addl_percent");
  assert.equal(parseCombinedShip({ addl_type: "percent", addl_percent: 101 }).field, "addl_percent");
  assert.equal(parseCombinedShip({ addl_type: "bogus" }).field, "addl_type");
  assert.equal(parseCombinedShip({ free_over_cents: 50 }).field, "free_over_cents");
  assert.equal(parseCombinedShip("{nope").field, "combined_ship");
  assert.equal(rulesOf("{nope"), null);
  assert.deepEqual(rulesOf(JSON.stringify({ free_over_cents: 5000 })), { free_over_cents: 5000 });
  assert.deepEqual(describeCombinedShip({ addl_type: "flat", addl_cents: 100, free_over_cents: 5000 }), ["Extra items ship for $1 each", "Free shipping on orders of $50+"]);
  assert.deepEqual(describeCombinedShip(null, 600), ["Combined shipping $6 for the whole bundle"]);
  assert.deepEqual(describeCombinedShip(null, null), []);
  const src = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  assert.match(src, /bundleShippingFor\(lots, seller, amount\)/, "bundle checkout prices shipping from the discounted item total");
  assert.match(src, /seller_combined_ship/, "the item page can show the rules");
});

// ---------- (a) auto-reply and pause ----------
test("auto-reply text: default, placeholders, return date, and the contact-info rule", () => {
  assert.match(renderAutoReply("", { buyer: "Sam Lee", shop: "Wren", until: NOW }), /^Hi Sam, thanks for your message!.*I'm back on /);
  assert.equal(renderAutoReply("Hello {buyer}, {shop} is closed. {back}", { buyer: "", shop: "Wren", until: null }), "Hello there, Wren is closed. I'll be back soon.");
  assert.match(renderAutoReply("Closed for the holidays.", { until: NOW }), /Closed for the holidays\. I'm back on /, "a template without {back} still gets the date");
  assert.equal(renderAutoReply("Closed.", { until: null }), "Closed.");
  assert.equal(templateOf({ vacation_reply: " mine ", vacation_message: "note" }), "mine");
  assert.equal(templateOf({ vacation_message: "note" }), "note");
  assert.ok(DEFAULT_AUTO_REPLY.includes("{back}"));
  assert.deepEqual(cleanReplyTemplate("  "), { value: null });
  assert.equal(cleanReplyTemplate("x".repeat(601)).code, "too_long");
  assert.equal(cleanReplyTemplate("Text me on 555-123-4567").code, "contact_info");
  assert.equal(cleanReplyTemplate("Find me at venmo @wren").code, "contact_info");
  assert.equal(cleanReplyTemplate("Back soon, {buyer}!").value, "Back soon, {buyer}!");
});

test("autoReplyOnce: once per conversation per stint, per listing, honours the switch, silent when not away", async () => {
  const { raw, DB } = db();
  const env = { DB };
  raw.prepare("INSERT INTO users (id, name) VALUES ('s','Wren Shop'), ('b1','Sam Lee'), ('b2','Kim Ray')").run();
  const go = (buyer, lot, at = NOW) => autoReplyOnce(env, at, { senderId: buyer, recipientId: "s", lotId: lot });
  assert.equal(await go("b1", "L1"), null, "not away: nothing sent");
  raw.prepare("UPDATE users SET vacation_mode = 1, vacation_until = ?, vacation_started_at = ?, vacation_reply = ? WHERE id = 's'").run(NOW + 10 * DAY, NOW - DAY, "Hi {buyer}! {shop} is away. {back}");
  const first = await go("b1", "L1");
  assert.match(first, /^Hi Sam! Wren Shop is away\. I'm back on /);
  assert.equal(await go("b1", "L1", NOW + 3 * DAY), null, "the same conversation never gets a second one, even days later");
  assert.ok(await go("b1", "L2"), "another listing is another conversation");
  assert.ok(await go("b2", "L1"), "another buyer too");
  const row = raw.prepare("SELECT from_user, to_user, kind FROM messages WHERE lot_id = 'L1' AND to_user = 'b1'").get();
  assert.deepEqual({ ...row }, { from_user: "s", to_user: "b1", kind: "auto" });
  // The next vacation starts afresh.
  raw.prepare("UPDATE users SET vacation_started_at = ?, vacation_until = ? WHERE id = 's'").run(NOW + 30 * DAY, NOW + 50 * DAY);
  assert.ok(await go("b1", "L1", NOW + 31 * DAY), "a new stint sends again");
  raw.prepare("UPDATE users SET vacation_reply_off = 1 WHERE id = 's'").run();
  assert.equal(await go("b2", "L9", NOW + 31 * DAY), null, "switched off");
  raw.prepare("UPDATE users SET vacation_reply_off = 0, vacation_reply = NULL, vacation_message = 'My note' WHERE id = 's'").run();
  assert.match(await go("b2", "L8", NOW + 31 * DAY), /^My note I'm back on /, "no template: the older note is used");
});

test("the away pause: banked time on open orders only, ship while away banks it, the cron end banks it for every seller", async () => {
  const { raw, DB } = db();
  const env = { DB };
  raw.prepare("INSERT INTO users (id, name, vacation_mode, vacation_started_at, vacation_until) VALUES ('s','Wren',1,?,?), ('t','Other',0,NULL,NULL)").run(NOW - 10 * DAY, NOW + 10 * DAY);
  const add = (id, o = {}) => raw.prepare("INSERT INTO orders (id, seller_id, status, shipped_at, cancelled_at, checkout_completed_at, shipping_type) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(id, o.seller || "s", o.status || "pending", o.shipped ?? null, o.cancelled ?? null, o.at ?? NOW - 20 * DAY, o.type || "ship");
  add("before", { at: NOW - 20 * DAY });          // placed before the trip: pauses from the trip's start
  add("during", { at: NOW - 4 * DAY });           // placed mid-trip: pauses from checkout
  add("done", { shipped: NOW - 5 * DAY });        // already shipped
  add("pickup", { type: "pickup" });
  add("gone", { cancelled: NOW - DAY });
  add("theirs", { seller: "t" });
  assert.equal(await accrueAwayPause(env, "s", NOW - 10 * DAY, NOW), 2);
  const p = Object.fromEntries(raw.prepare("SELECT id, handling_paused_seconds AS p FROM orders").all().map((r) => [r.id, r.p]));
  assert.deepEqual(p, { before: 10 * DAY, during: 4 * DAY, done: 0, pickup: 0, gone: 0, theirs: 0 });
  assert.equal(await accrueAwayPause(env, "s", null, NOW), 0, "no start on record, nothing to bank");
  // Shipping during the trip banks the time the order spent waiting.
  add("late-ship", { at: NOW - 6 * DAY });
  raw.prepare("UPDATE orders SET shipped_at = ? WHERE id = 'late-ship'").run(NOW);
  assert.equal(await accrueShipPause(env, "late-ship", NOW), 1);
  assert.equal(raw.prepare("SELECT handling_paused_seconds AS p FROM orders WHERE id = 'late-ship'").get().p, 6 * DAY);
  assert.equal(await accrueShipPause(env, "theirs", NOW), 0, "a seller who is not away banks nothing");
  // The cron ends due vacations and banks each stint.
  const { raw: r2, DB: DB2 } = db();
  r2.prepare("INSERT INTO users (id, name, vacation_mode, vacation_started_at, vacation_until) VALUES ('s','Wren',1,?,?)").run(NOW - 3 * DAY, NOW - 60);
  r2.prepare("INSERT INTO orders (id, seller_id, status, checkout_completed_at, shipping_type) VALUES ('o','s','pending',?, 'ship')").run(NOW - 9 * DAY);
  assert.equal(await endDueVacations({ DB: DB2 }, NOW), 1);
  assert.equal(r2.prepare("SELECT handling_paused_seconds AS p FROM orders WHERE id = 'o'").get().p, 3 * DAY);
  assert.equal(r2.prepare("SELECT vacation_mode AS m FROM users WHERE id = 's'").get().m, 0);
});

test("handling pause is wired: late reminders, auto-cancel and the shipping-speed badge all respect it", () => {
  const src = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  assert.match(src, /late_ship_reminded_at IS NULL[\s\S]*handling_paused_seconds[\s\S]*vacation_mode = 1/);
  assert.match(src, /secs[^\n]*handling_paused_seconds|handling_paused_seconds[^\n]*AS secs/);
  assert.match(src, /accrueShipPause\(env, order\.id, now\)/);
  assert.match(src, /accrueAwayPause\(env, userId, cur\.vacation_started_at, now\)/);
  const cancel = readFileSync(new URL("../src/cancel.js", import.meta.url), "utf8");
  assert.match(cancel, /su\.vacation_mode = 1/);
});

// ---------- (e) offers from unverified buyers ----------
test("unverified offer rule: capped amount, capped open offers, clear message", () => {
  assert.equal(unverifiedOfferRule({ amount: UNVERIFIED_MAX_CENTS, openCount: 0 }), null);
  const big = unverifiedOfferRule({ amount: UNVERIFIED_MAX_CENTS + 1, openCount: 0 });
  assert.equal(big.code, "verify_email_offers"); assert.equal(big.reason, "amount"); assert.match(big.error, /over \$100/);
  const many = unverifiedOfferRule({ amount: 500, openCount: UNVERIFIED_MAX_OPEN });
  assert.equal(many.reason, "open"); assert.match(many.error, /2 offers open/);
  assert.equal(unverifiedOfferRule({ amount: 500, openCount: UNVERIFIED_MAX_OPEN - 1 }), null);
});

test("offerTrust: verified buyers are untouched; unverified ones hit the caps and are never auto-accepted", async () => {
  const { raw, DB } = db();
  const env = { DB };
  raw.prepare("INSERT INTO users (id, name, email_verified_at) VALUES ('v','Verified',?), ('u','New',NULL)").run(NOW);
  assert.deepEqual(await offerTrust(env, "v", 99999999), { verified: true, blocked: null });
  assert.deepEqual(await offerTrust(env, "ghost", 100), { verified: true, blocked: null });
  const ok = await offerTrust(env, "u", 5000);
  assert.equal(ok.verified, false); assert.equal(ok.blocked, null);
  const big = await offerTrust(env, "u", 10001);
  assert.equal(big.blocked.status, 403); assert.equal(big.blocked.body.code, "verify_email_offers"); assert.equal(big.blocked.body.can_resend, true);
  raw.prepare("INSERT INTO offers (id, buyer_id, status, from_role) VALUES ('1','u','pending','buyer'), ('2','u','pending','buyer'), ('3','u','declined','buyer'), ('4','u','pending','seller')").run();
  assert.equal((await offerTrust(env, "u", 500)).blocked.body.reason, "open", "two pending buyer offers fill the allowance; declined and seller counters don't count");
  assert.equal((await offerTrust(env, "u", 500, { checkOpen: false })).blocked, null, "a counter replaces an offer, so it only checks the amount");
  const src = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  assert.match(src, /bundleDecision === "accept" && ot\.verified/);
  assert.match(src, /decision === "accept" && ot\.verified/);
  assert.match(src, /!ot\.verified && counterDecision === "accept"/);
  assert.match(readFileSync(new URL("../src/buyer-record.js", import.meta.url), "utf8"), /email_unverified/);
});

// ---------- admin: test searches stay out of "Searches with no results" ----------
import { isTestQuery } from "../src/analytics.js";
test("isTestQuery: robot searches are recognised, real searches and model numbers are not", () => {
  for (const q of ["frshxauu46d0", "FRSHab12cd", "zqe1a2b3c4d", "zpr9x8y7z", "zaxe12ab34", "qa-widget", "e2e search", "qa", "k3j4h5g6f7", "schzxauuaid0live", "stkzxattwsd0", "vaczxayukmd0", "stkzxazcsgm0"]) assert.equal(isTestQuery(q), true, q);
  for (const q of ["", "purple widget", "zzzz-nope", "iphone15", "rtx4090", "gt710", "ps5 controller", "vintage lamp", "levis501", "nike air max 90", "abcdefghijkl"]) assert.equal(isTestQuery(q), false, q);
});

test("admin attention: admin-only, counts only the queues, leaves out qa/demo people and away sellers", () => {
  const src = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  const i = src.indexOf('path === "/api/admin/attention"');
  assert.ok(i > 0);
  const body = src.slice(i, i + 6000);
  assert.match(body, /isAdmin\(userId\)\)\) return json\(\{ error: "Admin only" \}, 403\)/);
  assert.match(body, /excludedUserSql\("bu", false\)/);
  assert.match(body, /sv\.vacation_mode = 1/);
  for (const k of ["claims", "reports", "moderation", "returns", "tickets", "stuck_orders", "flagged_users"]) assert.match(body, new RegExp(k + ":"));
});
