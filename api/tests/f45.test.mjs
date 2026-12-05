import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import { adminEmailSet, isAdminEmail, promoteIfAdminEmail } from "../src/admin-emails.js";
import { vacationTransition, endDueVacations, announceBack, awayHideSql, isAwayNow, BACK_BATCH, MANUAL_BACK_MIN_SECONDS } from "../src/away.js";
import { parseShipFrom, shipFromOf, presetWithDefaultZip } from "../src/ship-from.js";
import { shippingProfileOf } from "../src/shipping-presets.js";
import { checkReplyText, canEditReply, replyPublic, replyEditUntil, REPLY_EDIT_SECONDS } from "../src/review-replies.js";
import { servePublic, clearPublicMemory, _resetSnapshotMemory } from "../src/snapshot.js";

const NOW = 1_800_000_000;
const DAY = 86400;

const setup = () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT, name TEXT, username TEXT, email_verified_at INTEGER, is_admin INTEGER NOT NULL DEFAULT 0, is_demo INTEGER DEFAULT 0);
    CREATE TABLE follows (follower_id TEXT NOT NULL, seller_id TEXT NOT NULL, created_at INTEGER, PRIMARY KEY (follower_id, seller_id));
    CREATE TABLE reviews (id TEXT PRIMARY KEY, reply TEXT, reply_at INTEGER);
  `);
  // The real migration 0043 on top (the vacation columns exist on a users table from 0013, so add them first).
  raw.exec("ALTER TABLE users ADD COLUMN vacation_mode INTEGER NOT NULL DEFAULT 0; ALTER TABLE users ADD COLUMN vacation_until INTEGER; ALTER TABLE users ADD COLUMN vacation_message TEXT;");
  raw.exec(readFileSync(new URL("../migrations/0043_vacation_replies_shipfrom.sql", import.meta.url), "utf8"));
  return { raw, DB: makeD1(raw) };
};

// ---------- ADMIN_EMAILS ----------
test("ADMIN_EMAILS: parsed case-insensitively, blanks ignored, and wrangler.toml lists admin@lot-ly.com", () => {
  assert.deepEqual([...adminEmailSet({ ADMIN_EMAILS: " Admin@Lot-ly.com , ,ops@lot-ly.com " })].sort(), ["admin@lot-ly.com", "ops@lot-ly.com"]);
  assert.equal(adminEmailSet({}).size, 0);
  assert.ok(isAdminEmail({ ADMIN_EMAILS: "admin@lot-ly.com" }, " ADMIN@lot-ly.com "));
  assert.ok(!isAdminEmail({ ADMIN_EMAILS: "admin@lot-ly.com" }, "someone@else.com"));
  assert.ok(!isAdminEmail({ ADMIN_EMAILS: "admin@lot-ly.com" }, ""));
  assert.match(readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8"), /^ADMIN_EMAILS = "admin@lot-ly\.com"$/m);
});

test("ADMIN_EMAILS: only a VERIFIED listed address becomes admin, and nobody is ever demoted", async () => {
  const { raw, DB } = setup();
  const env = { DB, ADMIN_EMAILS: "admin@lot-ly.com" };
  raw.prepare("INSERT INTO users (id, email, email_verified_at) VALUES ('squatter', 'admin@lot-ly.com', NULL), ('owner', 'ADMIN@lot-ly.com', ?), ('other', 'x@y.com', ?)").run(NOW, NOW);
  // An unverified account that registered the address first gets nothing.
  assert.equal(await promoteIfAdminEmail(env, "squatter"), false);
  assert.equal(raw.prepare("SELECT is_admin FROM users WHERE id='squatter'").get().is_admin, 0);
  // Verified + listed = admin (also when the stored case differs), and it is idempotent.
  assert.equal(await promoteIfAdminEmail(env, "owner"), true);
  assert.equal(await promoteIfAdminEmail(env, "owner"), true);
  assert.equal(raw.prepare("SELECT is_admin FROM users WHERE id='owner'").get().is_admin, 1);
  // Verified but not listed = untouched.
  assert.equal(await promoteIfAdminEmail(env, "other"), false);
  assert.equal(raw.prepare("SELECT is_admin FROM users WHERE id='other'").get().is_admin, 0);
  // The squatter verifying later is the moment promotion runs: that needs the inbox, which is the point.
  raw.prepare("UPDATE users SET email_verified_at = ? WHERE id = 'squatter'").run(NOW);
  assert.equal(await promoteIfAdminEmail(env, "squatter"), true);
  // No ADMIN_EMAILS set: nothing happens. Unknown user: nothing happens. Removing an address never demotes.
  assert.equal(await promoteIfAdminEmail({ DB }, "other"), false);
  assert.equal(await promoteIfAdminEmail(env, "ghost"), false);
  assert.equal(await promoteIfAdminEmail(env, ""), false);
  assert.equal(await promoteIfAdminEmail({ DB, ADMIN_EMAILS: "someone-else@lot-ly.com" }, "owner"), false);
  assert.equal(raw.prepare("SELECT is_admin FROM users WHERE id='owner'").get().is_admin, 1);
});

test("ADMIN_EMAILS is wired into verify, reset and login in index.js", () => {
  const src = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  assert.equal((src.match(/promoteIfAdminEmail\(env,/g) || []).length, 3);
  // Login only tries when the account is already verified.
  assert.match(src, /user\.email_verified_at && !user\.is_admin && await promoteIfAdminEmail\(env, user\.id\)/);
});

// ---------- (a) vacation ----------
test("vacation transitions: on stamps the start, off after a long break owes a back notice, a quick toggle stays quiet", () => {
  const on = Object.fromEntries(vacationTransition({ vacation_mode: 0 }, { vacation_mode: true, vacation_hide: true }, NOW));
  assert.equal(on.vacation_started_at, NOW); assert.equal(on.vacation_hide, 1); assert.equal(on.vacation_back_for, null);
  // Editing the date while already away changes nothing about the stint.
  assert.deepEqual(vacationTransition({ vacation_mode: 1, vacation_started_at: NOW - 100 }, { vacation_mode: true }, NOW), []);
  const longOff = Object.fromEntries(vacationTransition({ vacation_mode: 1, vacation_started_at: NOW - 3 * DAY }, { vacation_mode: false }, NOW));
  assert.equal(longOff.vacation_back_for, NOW - 3 * DAY); assert.equal(longOff.vacation_started_at, null);
  const shortOff = Object.fromEntries(vacationTransition({ vacation_mode: 1, vacation_started_at: NOW - 3600 }, { vacation_mode: false }, NOW));
  assert.ok(!("vacation_back_for" in shortOff)); assert.equal(shortOff.vacation_started_at, null);
  assert.equal(Object.fromEntries(vacationTransition({ vacation_mode: 1, vacation_started_at: NOW - MANUAL_BACK_MIN_SECONDS }, { vacation_mode: false }, NOW)).vacation_back_for, NOW - MANUAL_BACK_MIN_SECONDS);
  assert.deepEqual(vacationTransition({}, { vacation_hide: false }, NOW), [["vacation_hide", 0]]);
  assert.deepEqual(vacationTransition({}, {}, NOW), []);
});

test("isAwayNow and awayHideSql: hidden from search only when the seller chose that", () => {
  assert.ok(isAwayNow({ vacation_mode: 1, vacation_until: NOW + 5 }, NOW));
  assert.ok(isAwayNow({ vacation_mode: 1, vacation_until: null }, NOW));
  assert.ok(!isAwayNow({ vacation_mode: 1, vacation_until: NOW - 1 }, NOW));
  assert.ok(!isAwayNow({ vacation_mode: 0 }, NOW));
  const { raw } = setup();
  raw.prepare("INSERT INTO users (id, vacation_mode, vacation_hide, vacation_until) VALUES ('a',1,0,NULL),('b',1,1,NULL),('c',1,1,?),('d',1,1,?),('e',0,1,NULL)").run(NOW + 1000, NOW - 1000);
  const hidden = raw.prepare(`SELECT u.id FROM users u WHERE ${awayHideSql("u", String(NOW))} ORDER BY id`).all().map((r) => r.id);
  assert.deepEqual(hidden, ["b", "c"]);
});

test("the cron ends due vacations, then tells followers in batches, once each, and drops the notice if the seller is away again", async () => {
  const { raw, DB } = setup();
  const env = { DB };
  raw.prepare("INSERT INTO users (id, name, username, vacation_mode, vacation_until, vacation_started_at, vacation_hide) VALUES ('s1','Shop','shop1',1,?,?,1), ('s2','Later','later',1,?,?,0), ('s3','NoDate','nodate',1,NULL,?,0)").run(NOW - 10, NOW - 5 * DAY, NOW + DAY, NOW - DAY, NOW - DAY);
  const total = BACK_BATCH + 20;
  for (let i = 0; i < total; i++) raw.prepare("INSERT INTO follows (follower_id, seller_id, created_at) VALUES (?, 's1', ?)").run("f" + String(i).padStart(4, "0"), NOW);
  raw.prepare("INSERT INTO follows (follower_id, seller_id, created_at) VALUES ('f0000', 's2', ?)").run(NOW);
  assert.equal(await endDueVacations(env, NOW), 1);
  const s1 = raw.prepare("SELECT * FROM users WHERE id='s1'").get();
  assert.equal(s1.vacation_mode, 0); assert.equal(s1.vacation_until, null); assert.equal(s1.vacation_back_for, NOW - 5 * DAY); assert.equal(s1.vacation_started_at, null);
  // Not due: untouched.
  assert.equal(raw.prepare("SELECT vacation_mode FROM users WHERE id='s2'").get().vacation_mode, 1);
  assert.equal(raw.prepare("SELECT vacation_mode FROM users WHERE id='s3'").get().vacation_mode, 1);
  assert.equal(await endDueVacations(env, NOW), 0);

  const seen = new Set(); const sent = [];
  const notify = async (_e, _n, rec) => { if (seen.has(rec.userId + rec.eventKey)) return false; seen.add(rec.userId + rec.eventKey); sent.push(rec); return true; };
  assert.equal(await announceBack(env, NOW, { notify }), BACK_BATCH);
  assert.equal(raw.prepare("SELECT vacation_back_cursor FROM users WHERE id='s1'").get().vacation_back_cursor, "f" + String(BACK_BATCH - 1).padStart(4, "0"));
  assert.equal(await announceBack(env, NOW, { notify }), 20);
  const done = raw.prepare("SELECT vacation_back_for, vacation_back_cursor FROM users WHERE id='s1'").get();
  assert.equal(done.vacation_back_for, null); assert.equal(done.vacation_back_cursor, null);
  assert.equal(await announceBack(env, NOW, { notify }), 0);
  assert.equal(sent.length, total);
  assert.equal(new Set(sent.map((r) => r.userId)).size, total);
  const one = sent[0];
  assert.equal(one.type, "seller_back"); assert.match(one.title, /@shop1 is back/); assert.equal(one.actorId, "s1");
  assert.match(one.eventKey, /^seller_back:f0000:s1:\d+$/);
  assert.match(one.link, /shop1|s1/);

  // Away again before the notice finished: it is dropped, not sent.
  raw.prepare("UPDATE users SET vacation_back_for = ?, vacation_mode = 1 WHERE id = 's2'").run(NOW - DAY);
  assert.equal(await announceBack(env, NOW, { notify }), 0);
  assert.equal(raw.prepare("SELECT vacation_back_for FROM users WHERE id='s2'").get().vacation_back_for, null);
});

// ---------- (c) ship-from ----------
test("ship-from: ZIP alone is fine, an address needs street+city+state, errors name the field, empty clears", () => {
  const cur = {};
  const zipOnly = parseShipFrom({ zip: "97201-1234" }, cur, "Ada");
  assert.deepEqual(Object.fromEntries(zipOnly.sets), { ship_from_name: null, ship_from_line1: null, ship_from_line2: null, ship_from_city: null, ship_from_state: null, ship_from_zip: "97201" });
  const full = parseShipFrom({ name: "", line1: "12 Market St", city: "Portland", state: "oregon", zip: "97201" }, cur, "Ada");
  assert.deepEqual(full.shipFrom, { name: "", line1: "12 Market St", line2: "", city: "Portland", state: "OR", zip: "97201" });
  const bad = (input, field) => { const r = parseShipFrom(input, cur, "Ada"); assert.equal(r.field, field, JSON.stringify(input)); assert.ok(r.error && !r.sets); };
  bad({ zip: "9720" }, "zip");
  bad({ line1: "1 A St", city: "Reno", state: "NV" }, "zip");
  bad({ zip: "97201", line1: "1 A St" }, "city");
  bad({ zip: "97201", line1: "1 A St", city: "Reno", state: "Narnia" }, "state");
  bad("nope", "ship_from");
  assert.ok(parseShipFrom(null, cur).sets.every(([, v]) => v === null));
  assert.ok(parseShipFrom({ zip: "", line1: " ", city: "" }, cur).sets.every(([, v]) => v === null));
  // Missing keys keep their saved value; the saved ZIP survives an address-only edit.
  const row = { ship_from_zip: "97201", ship_from_city: "Portland", ship_from_state: "OR", ship_from_line1: "12 Market St" };
  const edited = parseShipFrom({ line1: "99 Pine Ave" }, row, "Ada");
  assert.equal(edited.shipFrom.line1, "99 Pine Ave"); assert.equal(edited.shipFrom.city, "Portland"); assert.equal(edited.shipFrom.zip, "97201");
  assert.equal(shipFromOf({}), null);
  assert.equal(shipFromOf(row).zip, "97201");
});

test("a preset with no ZIP ships from the profile default, and the label contract reads it", async () => {
  const { raw, DB } = setup();
  raw.prepare("INSERT INTO users (id, ship_from_zip, ship_from_city, ship_from_state, ship_from_line1) VALUES ('s','97201','Portland','OR','12 Market St'), ('n', NULL, NULL, NULL, NULL)").run();
  const env = { DB };
  assert.equal((await presetWithDefaultZip(env, { id: "p", ship_from_zip: null }, "s")).ship_from_zip, "97201");
  assert.equal((await presetWithDefaultZip(env, { id: "p", ship_from_zip: "10001" }, "s")).ship_from_zip, "10001");
  assert.equal((await presetWithDefaultZip(env, { id: "p", ship_from_zip: null }, "n")).ship_from_zip, null);
  const seller = raw.prepare("SELECT * FROM users WHERE id='s'").get();
  const lot = { package_weight_oz: 16, package_length_in: 10, package_width_in: 8, package_height_in: 4, shipping_type: "flat", shipping_cents: 500 };
  const p = shippingProfileOf(lot, seller);
  assert.equal(p.ship_from_zip, "97201"); assert.equal(p.ship_from_source, "profile"); assert.equal(p.ready, true);
  assert.equal(p.ship_from.city, "Portland");
  const own = shippingProfileOf({ ...lot, ship_from_zip: "10001" }, seller);
  assert.equal(own.ship_from_zip, "10001"); assert.equal(own.ship_from_source, "listing"); assert.equal(own.ship_from, null);
  const none = shippingProfileOf(lot);
  assert.equal(none.ship_from_zip, null); assert.equal(none.ship_from_source, null); assert.equal(none.ready, false);
});

// ---------- (b) seller replies ----------
test("reply text: required, bounded, and public so contact details and payment apps are refused", () => {
  assert.equal(checkReplyText("  Thanks   for   the kind words!  ").text, "Thanks for the kind words!");
  assert.equal(checkReplyText("").code, "empty");
  assert.equal(checkReplyText(" a ").code, "empty");
  assert.equal(checkReplyText(null).code, "empty");
  assert.equal(checkReplyText("x".repeat(1001)).code, "too_long");
  assert.ok(checkReplyText("x".repeat(1000)).text);
  for (const bad of ["Text me at 503-555-0143", "email me bob@example.com", "pay me on venmo instead", "message me on whatsapp", "see https://example.com/deal"]) {
    const r = checkReplyText(bad);
    assert.equal(r.code, "contact_info", bad);
    assert.match(r.error, /public/);
  }
  assert.ok(checkReplyText("So glad it arrived safely, thank you!").text);
});

test("reply edit window is 7 days from posting; removed replies show nothing and can't be edited", () => {
  const review = { reply: "Thanks!", reply_at: NOW, reply_edited_at: null, reply_removed_at: null };
  assert.equal(REPLY_EDIT_SECONDS, 7 * DAY);
  assert.equal(replyEditUntil(review), NOW + 7 * DAY);
  assert.ok(canEditReply(review, NOW + 7 * DAY - 1));
  assert.ok(!canEditReply(review, NOW + 7 * DAY));
  assert.ok(!canEditReply({ ...review, reply_removed_at: NOW + 5 }, NOW + 10));
  assert.ok(!canEditReply({ reply: null }, NOW));
  const pub = replyPublic({ ...review, reply_edited_at: NOW + 60 });
  assert.equal(pub.reply, "Thanks!"); assert.equal(pub.reply_edited_at, NOW + 60); assert.equal(pub.reply_edit_until, NOW + 7 * DAY); assert.equal(pub.reply_removed, false);
  const gone = replyPublic({ ...review, reply_removed_at: NOW + 5 });
  assert.equal(gone.reply, null); assert.equal(gone.reply_at, null); assert.equal(gone.reply_removed, true);
  assert.equal(replyPublic({ reply: null }).reply, null);
});

// ---------- (d) / (e) bundle checkout wiring and the stale-read root cause ----------
test("a successful write clears the in-isolate public cache, so the next anonymous read is current (the buy-now flake)", async () => {
  _resetSnapshotMemory();
  let status = "active"; let calls = 0;
  const url = new URL("https://x.test/api/lots/abc");
  const read = () => servePublic({ env: {}, ctx: null, url, ttl: 15, produce: async () => { calls += 1; return Response.json({ lot: { status } }); }, now: NOW * 1000 });
  assert.equal((await (await read()).json()).lot.status, "active");
  status = "sold"; // the purchase
  assert.equal((await (await read()).json()).lot.status, "active", "inside the 15s window a cached copy is served (why the old test flaked)");
  assert.equal(calls, 1);
  clearPublicMemory();                 // what the Worker does after any successful write
  assert.equal((await (await read()).json()).lot.status, "sold");
  assert.equal(calls, 2);
  const src = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  assert.match(src, /bumpCacheVersion\(env\); else clearPublicMemory\(\);\s*\}\s*return res;/); // Feature 46: public writes also bump the shared version
});

test("bundle checkout shares the single-item address path (validation, saved id, save + default)", () => {
  const src = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  const bundle = src.slice(src.indexOf('path === "/api/bundles/quote" || path === "/api/bundles/checkout"'), src.indexOf("// ---- Notifications ----"));
  assert.match(bundle, /loadAddress\(env, userId, body\)/);
  assert.match(bundle, /saveAddressForUser\(env, userId, address, now, !!body\.default_address\)/);
  assert.match(bundle, /SELECT \* FROM addresses WHERE user_id = \? ORDER BY is_default DESC/);
});
