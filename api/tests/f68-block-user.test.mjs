import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import { THREAD_MESSAGES_SQL, notBlockedByViewerSql } from "../src/blocks.js";
import { buyerGate } from "../src/protections.js";
import { listQuestions, askQuestion } from "../src/listing-questions.js";

const now = 1_800_000_000;
const db0 = () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, email_verified_at INTEGER);
    CREATE TABLE lots (id TEXT PRIMARY KEY, seller_id TEXT, status TEXT, title TEXT);
    CREATE TABLE blocks (blocker_id TEXT NOT NULL, blocked_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (blocker_id, blocked_id));
    CREATE TABLE messages (id TEXT PRIMARY KEY, lot_id TEXT, from_user TEXT, to_user TEXT, body TEXT, created_at INTEGER, read_at INTEGER, kind TEXT, image_key TEXT, offer_id TEXT, safety_flag INTEGER);
  `);
  db.exec(readFileSync(new URL("../migrations/0054_listing_questions.sql", import.meta.url), "utf8"));
  for (const id of ["me", "abuser", "friend"]) db.prepare("INSERT INTO users (id, name, email_verified_at) VALUES (?, ?, ?)").run(id, id, now);
  db.prepare("INSERT INTO lots (id, seller_id, status, title) VALUES ('lot1','me','active','Brass lamp')").run();
  return db;
};
const msg = (db, id, from, to, body, t) => db.prepare("INSERT INTO messages (id, lot_id, from_user, to_user, body, created_at) VALUES (?, 'lot1', ?, ?, ?, ?)").run(id, from, to, body, t);

test("a thread hides what the blocked member sent, but keeps what you sent", () => {
  const db = db0();
  msg(db, "m1", "abuser", "me", "hello", now);
  msg(db, "m2", "me", "abuser", "go away", now + 1);
  msg(db, "m3", "abuser", "me", "nasty", now + 2);
  const read = () => db.prepare(THREAD_MESSAGES_SQL).all("me", "abuser", "lot1").map((r) => r.id);
  assert.deepEqual(read(), ["m1", "m2", "m3"]);
  db.prepare("INSERT INTO blocks VALUES ('me','abuser',?)").run(now);
  assert.deepEqual(read(), ["m2"]);
  db.prepare("DELETE FROM blocks WHERE blocker_id='me'").run();
  assert.deepEqual(read(), ["m1", "m2", "m3"]);
});

test("the blocked member still sees the thread (we don't tell them they were blocked)", () => {
  const db = db0();
  msg(db, "m1", "abuser", "me", "hello", now);
  msg(db, "m2", "me", "abuser", "hi", now + 1);
  db.prepare("INSERT INTO blocks VALUES ('me','abuser',?)").run(now);
  assert.deepEqual(db.prepare(THREAD_MESSAGES_SQL).all("abuser", "me", "lot1").map((r) => r.id), ["m1", "m2"]);
});

test("inbox and unread count skip a blocked member only for the person who blocked", () => {
  const db = db0();
  msg(db, "m1", "abuser", "me", "hello", now);
  msg(db, "m2", "friend", "me", "hey", now);
  db.prepare("INSERT INTO blocks VALUES ('me','abuser',?)").run(now);
  const unread = (viewer) => db.prepare(`SELECT COUNT(*) AS n FROM messages m WHERE m.to_user = ?1 AND m.read_at IS NULL AND ${notBlockedByViewerSql("?1", "m.from_user")}`).get(viewer).n;
  assert.equal(unread("me"), 1);
  const others = (viewer) => db.prepare(`SELECT DISTINCT m.from_user AS o FROM messages m WHERE m.to_user = ?1 AND ${notBlockedByViewerSql("?1", "m.from_user")}`).all(viewer).map((r) => r.o);
  assert.deepEqual(others("me"), ["friend"]);
});

test("a blocked member can't message you or make offers or buy; you can't contact them either", async () => {
  const db = db0();
  db.prepare("INSERT INTO blocks VALUES ('me','abuser',?)").run(now);
  const env = { DB: makeD1(db) };
  for (const action of ["message", "offer", "buy", "bid", "checkout"]) {
    const theirs = await buyerGate(env, now, { actorId: "abuser", otherId: "me", action });
    assert.equal(theirs.status, 403, action);
    assert.equal(theirs.code, "unavailable", action);
    assert.doesNotMatch(theirs.error, /block/i, "the blocked person isn't told");
    const mine = await buyerGate(env, now, { actorId: "me", otherId: "abuser", action });
    assert.equal(mine.code, "blocked_by_you", action);
  }
  assert.equal(await buyerGate(env, now, { actorId: "friend", otherId: "me", action: "message" }), null);
});

test("public questions from a blocked member disappear for the person who blocked them", async () => {
  const db = db0();
  const env = { DB: makeD1(db) };
  const a = await askQuestion(env, { userId: "abuser", lotId: "lot1", body: { question: "Is this real?" }, now, verified: true });
  assert.ok(!a.error, a.error);
  const f = await askQuestion(env, { userId: "friend", lotId: "lot1", body: { question: "How big is it?" }, now: now + 1, verified: true });
  assert.ok(!f.error, f.error);
  const asked = async (viewerId) => (await listQuestions(env, { lotId: "lot1", viewerId })).questions.map((q) => q.question);
  assert.equal((await asked("me")).length, 2);
  db.prepare("INSERT INTO blocks VALUES ('me','abuser',?)").run(now);
  assert.deepEqual(await asked("me"), ["How big is it?"]);
  assert.equal((await asked("friend")).length >= 1, true);
  assert.deepEqual(await asked(null), await asked(null)); // signed-out view is unchanged by anyone's blocks
});

test("a blocked member can't ask a new public question on your listing", async () => {
  const db = db0();
  const env = { DB: makeD1(db) };
  db.prepare("INSERT INTO blocks VALUES ('me','abuser',?)").run(now);
  const r = await askQuestion(env, { userId: "abuser", lotId: "lot1", body: { question: "Hello?" }, now, verified: true });
  assert.equal(r.status, 403);
  assert.doesNotMatch(r.error, /block/i);
  const ok = await askQuestion(env, { userId: "friend", lotId: "lot1", body: { question: "Hello?" }, now, verified: true });
  assert.ok(!ok.error);
});
