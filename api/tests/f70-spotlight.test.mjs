import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import {
  SPOTLIGHT_PRICE_CENTS, SPOTLIGHT_PURCHASE_ENABLED, SPOTLIGHT_PROGRAM_CAP, SPOTLIGHT_SECS,
  canonicalEmail, cleanInviteCode, attachInviter, checkMilestone, creditBalance, useCredit,
  spotlightStatus, sweepMilestones, ensureInviteCode,
} from "../src/spotlight.js";

const NOW = 1_800_000_000;
const memory = () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT, is_demo INTEGER DEFAULT 0, deleted_at INTEGER, suspended_at INTEGER);
    CREATE TABLE lots (id TEXT PRIMARY KEY, seller_id TEXT, status TEXT);
    CREATE TABLE orders (id TEXT PRIMARY KEY, buyer_id TEXT, seller_id TEXT, status TEXT);
    CREATE TABLE sessions (token TEXT, user_id TEXT, ip TEXT, user_agent TEXT, created_at INTEGER);
  `);
  raw.exec(readFileSync(new URL("../migrations/0062_spotlight.sql", import.meta.url), "utf8"));
  return { raw, env: { DB: makeD1(raw) } };
};
let n = 0;
const user = (raw, id, email = id + "@x.test", extra = {}) => raw.prepare("INSERT INTO users (id, email, is_demo) VALUES (?, ?, ?)").run(id, email, extra.demo ? 1 : 0);
const list = (raw, seller, count, status = "active") => { for (let i = 0; i < count; i++) raw.prepare("INSERT INTO lots (id, seller_id, status) VALUES (?, ?, ?)").run("l" + ++n, seller, status); };
const sell = (raw, seller, buyer = "someone", status = "confirmed") => raw.prepare("INSERT INTO orders (id, buyer_id, seller_id, status) VALUES (?, ?, ?, ?)").run("o" + ++n, buyer, seller, status);
const firstLot = (raw, seller) => raw.prepare("SELECT id FROM lots WHERE seller_id = ? AND status = 'active' LIMIT 1").get(seller).id;

test("constants: $1.99 price, buying switched off until Stripe, 500-member cap", () => {
  assert.equal(SPOTLIGHT_PRICE_CENTS, 199);
  assert.equal(SPOTLIGHT_PURCHASE_ENABLED, false);
  assert.equal(SPOTLIGHT_PROGRAM_CAP, 500);
  assert.equal(SPOTLIGHT_SECS, 3 * 86400);
});

test("canonical email and invite code cleaning", () => {
  assert.equal(canonicalEmail("J.Doe+lotly@gmail.com"), "jdoe@gmail.com");
  assert.equal(canonicalEmail("a.b+x@pm.me"), "a.b@pm.me");
  assert.equal(cleanInviteCode(" ABcd2345 "), "abcd2345");
  assert.equal(cleanInviteCode("x'; drop"), "");
});

test("milestone: 5 listed + 1 sale gives 3 credits once; drafts, deleted and pending sales don't count", async () => {
  const { raw, env } = memory();
  user(raw, "s");
  list(raw, "s", 4); list(raw, "s", 3, "draft"); list(raw, "s", 2, "deleted");
  sell(raw, "s", "b", "shipped");
  assert.equal((await checkMilestone(env, "s", NOW)).earned, false);
  list(raw, "s", 1, "sold");
  assert.equal((await checkMilestone(env, "s", NOW)).earned, false, "a shipped order is not a sale yet");
  sell(raw, "s", "b", "delivered");
  assert.equal((await checkMilestone(env, "s", NOW)).earned, true);
  assert.equal((await checkMilestone(env, "s", NOW)).earned, false, "idempotent");
  assert.equal(await creditBalance(env, "s"), 3);
});

test("demo sellers never earn; the program stops at the cap", async () => {
  const { raw, env } = memory();
  user(raw, "d", "d@x.test", { demo: true }); list(raw, "d", 5); sell(raw, "d");
  assert.equal((await checkMilestone(env, "d", NOW)).earned, false);
  for (const id of ["a", "b", "c"]) { user(raw, id); list(raw, id, 5); sell(raw, id); }
  assert.equal((await checkMilestone(env, "a", NOW, { cap: 2 })).earned, true);
  assert.equal((await checkMilestone(env, "b", NOW, { cap: 2 })).earned, true);
  assert.equal((await checkMilestone(env, "c", NOW, { cap: 2 })).earned, false);
});

test("invites: inviter gets +1 when the invitee qualifies, not when the only sale was to the inviter", async () => {
  const { raw, env } = memory();
  user(raw, "inv", "inv@gmail.com"); user(raw, "new", "new@pm.me"); user(raw, "new2", "new2@pm.me");
  const code = await ensureInviteCode(env, "inv");
  assert.ok(code && code.length === 8);
  assert.equal((await attachInviter(env, { userId: "new", email: "new@pm.me", code, now: NOW })).ok, true);
  assert.equal((await attachInviter(env, { userId: "new2", email: "new2@pm.me", code, now: NOW })).ok, true);
  list(raw, "new", 5); sell(raw, "new", "buyer1");
  const r = await checkMilestone(env, "new", NOW);
  assert.equal(r.earned, true); assert.equal(r.bonus, true);
  await checkMilestone(env, "new", NOW);
  assert.equal(await creditBalance(env, "inv"), 1, "bonus once");
  assert.equal(await creditBalance(env, "new"), 3);
  list(raw, "new2", 5); sell(raw, "new2", "inv");
  const r2 = await checkMilestone(env, "new2", NOW);
  assert.equal(r2.earned, true); assert.equal(r2.bonus, false, "a sale to the inviter does not count for the bonus");
  assert.equal(await creditBalance(env, "inv"), 1);
});

test("self-invites are ignored: same account, same mailbox, same device", async () => {
  const { raw, env } = memory();
  user(raw, "inv", "jane.doe@gmail.com");
  const code = await ensureInviteCode(env, "inv");
  user(raw, "x1", "janedoe+2@gmail.com");
  assert.equal((await attachInviter(env, { userId: "x1", email: "janedoe+2@gmail.com", code, now: NOW })).reason, "self");
  assert.equal((await attachInviter(env, { userId: "inv", email: "other@x.test", code, now: NOW })).reason, "self");
  raw.prepare("INSERT INTO sessions (token, user_id, ip, user_agent, created_at) VALUES ('t', 'inv', '1.2.3.4', 'UA', ?)").run(NOW - 100);
  user(raw, "x2", "x2@x.test");
  assert.equal((await attachInviter(env, { userId: "x2", email: "x2@x.test", code, ip: "1.2.3.4", ua: "UA", now: NOW })).reason, "same_device");
  assert.equal((await attachInviter(env, { userId: "x2", email: "x2@x.test", code: "nope1234", now: NOW })).reason, "unknown");
  assert.equal(raw.prepare("SELECT invited_by FROM users WHERE id = 'x2'").get().invited_by, null);
});

test("using a credit spotlights an active listing for 3 days; no credit = coming soon", async () => {
  const { raw, env } = memory();
  user(raw, "s"); user(raw, "o"); list(raw, "s", 5); list(raw, "o", 1);
  const lot = firstLot(raw, "s");
  const none = await useCredit(env, { userId: "s", lotId: lot, now: NOW });
  assert.equal(none.status, 402); assert.equal(none.coming_soon, true);
  sell(raw, "s"); await checkMilestone(env, "s", NOW);
  assert.equal((await useCredit(env, { userId: "o", lotId: lot, now: NOW })).status, 403);
  const ok = await useCredit(env, { userId: "s", lotId: lot, now: NOW });
  assert.equal(ok.ok, true); assert.equal(ok.spotlight_until, NOW + SPOTLIGHT_SECS); assert.equal(ok.credits, 2);
  assert.equal((await useCredit(env, { userId: "s", lotId: lot, now: NOW + 10 })).status, 409, "already in Spotlight");
  const ok2 = await useCredit(env, { userId: "s", lotId: lot, now: NOW + SPOTLIGHT_SECS + 1 });
  assert.equal(ok2.ok, true, "can Spotlight again after it ends");
  raw.prepare("UPDATE lots SET status = 'sold' WHERE seller_id = 's' AND id != ?").run(lot);
  const sold = raw.prepare("SELECT id FROM lots WHERE seller_id = 's' AND status = 'sold' LIMIT 1").get().id;
  assert.equal((await useCredit(env, { userId: "s", lotId: sold, now: NOW })).status, 409);
});

test("status shows progress and an invite link; sweep awards quietly with in-app notes only", async () => {
  const { raw, env } = memory();
  user(raw, "s"); list(raw, "s", 3);
  const st = await spotlightStatus(env, "s", NOW);
  assert.deepEqual([st.progress.listed, st.progress.need_listed, st.progress.sales, st.credits, st.purchase_enabled], [3, 5, 0, 0, false]);
  assert.match(st.invite_url, /^https:\/\/lot-ly\.com\/\?ref=[a-z0-9]{8}$/);
  list(raw, "s", 2); sell(raw, "s");
  const notes = [];
  const r = await sweepMilestones(env, NOW, { notify: async (_e, _n, rec) => { notes.push(rec); return true; } });
  assert.equal(r.awarded, 1);
  assert.equal(notes.length, 1); assert.equal(notes[0].noEmail, true);
  assert.equal((await sweepMilestones(env, NOW)).awarded, 0);
});
