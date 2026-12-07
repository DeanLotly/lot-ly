import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import {
  QUESTION_MAX, PER_USER_PER_LISTING, PER_LISTING_UNANSWERED_CAP,
  hasLink, stripLinks, cleanQaText, publicQuestion,
  listQuestions, askQuestion, answerQuestion, deleteQuestion, hideQuestion,
  countUnanswered, checkQuestionReport,
} from "../src/listing-questions.js";

const now = 1_800_000_000;

const memory = () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE lots (
      id TEXT PRIMARY KEY,
      seller_id TEXT,
      status TEXT,
      title TEXT
    );
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      name TEXT,
      email_verified_at INTEGER
    );
    CREATE TABLE blocks (blocker_id TEXT NOT NULL, blocked_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (blocker_id, blocked_id));
  `);
  db.exec(readFileSync(new URL("../migrations/0054_listing_questions.sql", import.meta.url), "utf8"));
  return db;
};

const envOf = (db) => ({ DB: makeD1(db) });

const seed = (db) => {
  db.prepare("INSERT INTO lots (id, seller_id, status, title) VALUES (?, ?, ?, ?)").run("lot1", "seller", "active", "Brass lamp");
  db.prepare("INSERT INTO users (id, name, email_verified_at) VALUES (?, ?, ?)").run("seller", "Sam Seller", now);
  db.prepare("INSERT INTO users (id, name, email_verified_at) VALUES (?, ?, ?)").run("buyer", "Bailey Buyer", now);
  db.prepare("INSERT INTO users (id, name, email_verified_at) VALUES (?, ?, ?)").run("other", "Omar Other", now);
};

test("links are detected and rejected in plain wording", () => {
  assert.equal(hasLink("Is this still available?"), false);
  assert.equal(hasLink("See https://spam.example.com for more"), true);
  assert.equal(hasLink("www.spam.com/deal"), true);
  assert.equal(hasLink("email me at coolshop.com"), true);
  assert.equal(hasLink("I paid $20.50 yesterday"), false);
  const bad = cleanQaText("Buy at https://evil.com now");
  assert.match(bad.error, /don't include links/i);
  assert.equal(cleanQaText("").error, "Write a question");
  assert.equal(cleanQaText("ok", { field: "answer" }).text, "ok");
  assert.equal(cleanQaText("x".repeat(QUESTION_MAX + 1)).status, 400);
  assert.equal(stripLinks("See https://x.com please").includes("https"), false);
});

test("unanswered questions stay private; answered ones are public", () => {
  const row = {
    id: "q1", lot_id: "lot1", asker_id: "buyer", seller_id: "seller",
    question: "Does it work?", answer: null, answered_at: null, hidden_at: null,
    created_at: now, asker_name: "Bailey Buyer",
  };
  const pub = publicQuestion(row, { viewerId: null });
  assert.equal(pub.answer, null);
  assert.equal(pub.asker_label, "Bailey");
  assert.equal(pub.can_report, false);
  const asker = publicQuestion(row, { viewerId: "buyer" });
  assert.equal(asker.mine, true);
  assert.equal(asker.can_answer, false);
  assert.equal(asker.asker_label, "Bailey Buyer");
  const seller = publicQuestion(row, { viewerId: "seller", isSeller: true });
  assert.equal(seller.can_answer, true);
  assert.equal(seller.can_delete, true);
  assert.equal(seller.asker_label, "Bailey Buyer");
  const answered = publicQuestion({ ...row, answer: "Yes, it works.", answered_at: now + 10 }, { viewerId: "other" });
  assert.equal(answered.answer, "Yes, it works.");
  assert.equal(answered.asker_label, "Bailey");
  assert.equal(answered.can_report, true);
});

test("a verified shopper can ask; only the seller can answer; the public then sees it", async () => {
  const db = memory();
  seed(db);
  const env = envOf(db);

  const denied = await askQuestion(env, { userId: "buyer", lotId: "lot1", body: { question: "Does it work?" }, now, verified: false });
  assert.equal(denied.status, 403);
  assert.equal(denied.code, "unverified");

  const own = await askQuestion(env, { userId: "seller", lotId: "lot1", body: { question: "Hi me" }, now, verified: true });
  assert.equal(own.status, 400);

  const asked = await askQuestion(env, { userId: "buyer", lotId: "lot1", body: { question: "Does it work?" }, now, verified: true });
  assert.equal(asked.ok, true);
  assert.equal(asked.question.question, "Does it work?");
  assert.equal(asked.notify.type, "question_asked");
  assert.equal(asked.notify.userId, "seller");

  const asPublic = await listQuestions(env, { lotId: "lot1", viewerId: null });
  assert.equal(asPublic.questions.length, 0, "unanswered stays off the public list");
  const asAsker = await listQuestions(env, { lotId: "lot1", viewerId: "buyer" });
  assert.equal(asAsker.questions.length, 1);
  const asOther = await listQuestions(env, { lotId: "lot1", viewerId: "other" });
  assert.equal(asOther.questions.length, 0);
  const asSeller = await listQuestions(env, { lotId: "lot1", viewerId: "seller" });
  assert.equal(asSeller.questions.length, 1);
  assert.equal(asSeller.unanswered_count, 1);
  assert.equal(await countUnanswered(env, "seller"), 1);

  const stranger = await answerQuestion(env, { userId: "other", questionId: asked.question.id, body: { answer: "No" }, now: now + 5 });
  assert.equal(stranger.status, 403);

  const ans = await answerQuestion(env, { userId: "seller", questionId: asked.question.id, body: { answer: "Yes, it turns on." }, now: now + 5 });
  assert.equal(ans.ok, true);
  assert.equal(ans.notify.type, "question_answered");
  assert.equal(ans.notify.userId, "buyer");
  assert.equal(ans.public_write, true);

  const after = await listQuestions(env, { lotId: "lot1", viewerId: null });
  assert.equal(after.questions.length, 1);
  assert.equal(after.questions[0].answer, "Yes, it turns on.");
  assert.equal(await countUnanswered(env, "seller"), 0);
});

test("sold listings stay readable but closed to new questions", async () => {
  const db = memory();
  seed(db);
  const env = envOf(db);
  const asked = await askQuestion(env, { userId: "buyer", lotId: "lot1", body: { question: "Any scratches?" }, now, verified: true });
  assert.equal(asked.ok, true);
  db.prepare("UPDATE lots SET status = 'sold' WHERE id = 'lot1'").run();
  const closed = await askQuestion(env, { userId: "other", lotId: "lot1", body: { question: "Still for sale?" }, now: now + 10, verified: true });
  assert.equal(closed.status, 409);
  assert.equal(closed.code, "closed");
  const ans = await answerQuestion(env, { userId: "seller", questionId: asked.question.id, body: { answer: "Just light wear." }, now: now + 20 });
  assert.equal(ans.ok, true);
  const listed = await listQuestions(env, { lotId: "lot1", viewerId: null });
  assert.equal(listed.closed, true);
  assert.equal(listed.can_ask, false);
  assert.equal(listed.questions.length, 1);
  assert.equal(listed.questions[0].answer, "Just light wear.");
});

test("the seller can delete a question; an admin can hide one; reports reject the asker", async () => {
  const db = memory();
  seed(db);
  const env = envOf(db);
  const a = await askQuestion(env, { userId: "buyer", lotId: "lot1", body: { question: "First?" }, now, verified: true });
  const b = await askQuestion(env, { userId: "other", lotId: "lot1", body: { question: "Second?" }, now: now + 1, verified: true });
  await answerQuestion(env, { userId: "seller", questionId: b.question.id, body: { answer: "Yes." }, now: now + 2 });

  const self = checkQuestionReport({ ...a.question, asker_id: "buyer", deleted_at: null, hidden_at: null }, "buyer");
  assert.equal(self.ok, false);
  const okReport = checkQuestionReport({ id: b.question.id, asker_id: "other", deleted_at: null, hidden_at: null }, "buyer");
  assert.equal(okReport.ok, true);

  const hidden = await hideQuestion(env, { adminId: "admin", questionId: b.question.id, now: now + 3, hide: true });
  assert.equal(hidden.hidden, true);
  const pub = await listQuestions(env, { lotId: "lot1", viewerId: null });
  assert.equal(pub.questions.some((q) => q.id === b.question.id), false);
  const adminList = await listQuestions(env, { lotId: "lot1", viewerId: "admin", isAdmin: true });
  assert.equal(adminList.questions.some((q) => q.id === b.question.id && q.hidden), true);

  const del = await deleteQuestion(env, { userId: "seller", questionId: a.question.id, now: now + 4 });
  assert.equal(del.ok, true);
  const sellerList = await listQuestions(env, { lotId: "lot1", viewerId: "seller" });
  assert.equal(sellerList.questions.some((q) => q.id === a.question.id), false);
});

test("per-listing and per-user caps stop spam", async () => {
  const db = memory();
  seed(db);
  const env = envOf(db);
  for (let i = 0; i < PER_USER_PER_LISTING; i++) {
    const r = await askQuestion(env, { userId: "buyer", lotId: "lot1", body: { question: "Question " + (i + 1) }, now: now + i, verified: true });
    assert.equal(r.ok, true, r.error);
  }
  const over = await askQuestion(env, { userId: "buyer", lotId: "lot1", body: { question: "One more" }, now: now + 10, verified: true });
  assert.equal(over.status, 429);
  assert.match(over.error, /already asked/i);

  db.prepare("INSERT INTO lots (id, seller_id, status, title) VALUES (?, ?, ?, ?)").run("lot2", "seller", "active", "Chair");
  for (let i = 0; i < PER_LISTING_UNANSWERED_CAP; i++) {
    const uid = "u" + i;
    db.prepare("INSERT INTO users (id, name, email_verified_at) VALUES (?, ?, ?)").run(uid, "User " + i, now);
    const r = await askQuestion(env, { userId: uid, lotId: "lot2", body: { question: "Is it sturdy " + i + "?" }, now: now + 100 + i, verified: true });
    assert.equal(r.ok, true, r.error);
  }
  const cap = await askQuestion(env, { userId: "buyer", lotId: "lot2", body: { question: "Hello?" }, now: now + 200, verified: true });
  assert.equal(cap.status, 429);
  assert.match(cap.error, /unanswered/i);
  assert.equal(await countUnanswered(env, "seller"), PER_USER_PER_LISTING + PER_LISTING_UNANSWERED_CAP);
});
