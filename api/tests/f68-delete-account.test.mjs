import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import { deletionBlockers, deleteAccount, DELETED_NAME } from "../src/delete-account.js";

const now = 1_800_000_000;

// Only the columns delete-account.js touches, with the same names as the real tables.
const SCHEMA = `
CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, username TEXT UNIQUE, name TEXT, password_hash TEXT, balance INTEGER DEFAULT 0,
  is_admin INTEGER DEFAULT 0, is_demo INTEGER DEFAULT 0, suspended_at INTEGER, deleted_at INTEGER, avatar_key TEXT, email_verified_at INTEGER,
  shop_city TEXT, shop_bio TEXT, shop_policies TEXT, shop_shipping TEXT, shop_returns TEXT,
  ship_from_name TEXT, ship_from_line1 TEXT, ship_from_line2 TEXT, ship_from_city TEXT, ship_from_state TEXT, ship_from_zip TEXT,
  vacation_mode INTEGER DEFAULT 0, vacation_until INTEGER, vacation_message TEXT, vacation_reply TEXT, bundle_tiers TEXT);
CREATE TABLE lots (id TEXT PRIMARY KEY, seller_id TEXT, status TEXT, closed_reason TEXT, scheduled_at INTEGER, leading_bidder_id TEXT, title TEXT);
CREATE TABLE lot_variants (id TEXT PRIMARY KEY, lot_id TEXT);
CREATE TABLE bids (id TEXT PRIMARY KEY, lot_id TEXT, bidder_id TEXT);
CREATE TABLE orders (id TEXT PRIMARY KEY, lot_id TEXT, buyer_id TEXT, seller_id TEXT, status TEXT, payout_status TEXT, amount INTEGER,
  ship_name TEXT, ship_line1 TEXT, ship_line2 TEXT, ship_city TEXT, ship_state TEXT, ship_zip TEXT);
CREATE TABLE order_items (id TEXT PRIMARY KEY, order_id TEXT, lot_id TEXT);
CREATE TABLE claims (id TEXT PRIMARY KEY, order_id TEXT, buyer_id TEXT, seller_id TEXT, status TEXT);
CREATE TABLE returns (id TEXT PRIMARY KEY, order_id TEXT, buyer_id TEXT, seller_id TEXT, status TEXT);
CREATE TABLE wallet_transactions (id TEXT PRIMARY KEY, user_id TEXT, amount INTEGER);
CREATE TABLE offers (id TEXT PRIMARY KEY, lot_id TEXT, buyer_id TEXT, status TEXT, updated_at INTEGER);
CREATE TABLE reservations (id TEXT PRIMARY KEY, lot_id TEXT, seller_id TEXT, buyer_id TEXT, status TEXT, ended_at INTEGER);
CREATE TABLE cart_items (user_id TEXT, lot_id TEXT);
CREATE TABLE listing_questions (id TEXT PRIMARY KEY, lot_id TEXT, asker_id TEXT, question TEXT, deleted_at INTEGER, deleted_by TEXT);
CREATE TABLE favorites (user_id TEXT, lot_id TEXT);
CREATE TABLE follows (follower_id TEXT, seller_id TEXT);
CREATE TABLE follower_listing_notices (follower_id TEXT, seller_id TEXT);
CREATE TABLE saved_search_hits (user_id TEXT);
CREATE TABLE saved_searches (id TEXT PRIMARY KEY, user_id TEXT);
CREATE TABLE recent_searches (user_id TEXT);
CREATE TABLE recent_views (user_id TEXT);
CREATE TABLE blocks (blocker_id TEXT, blocked_id TEXT, created_at INTEGER);
CREATE TABLE conversation_state (user_id TEXT, other_id TEXT);
CREATE TABLE notifications (id TEXT PRIMARY KEY, user_id TEXT);
CREATE TABLE notification_prefs (user_id TEXT);
CREATE TABLE push_tokens (id TEXT PRIMARY KEY, user_id TEXT, token TEXT);
CREATE TABLE email_prefs (user_id TEXT);
CREATE TABLE email_outbox (id TEXT PRIMARY KEY, user_id TEXT);
CREATE TABLE email_log (id TEXT PRIMARY KEY, user_id TEXT);
CREATE TABLE feed_prefs (user_id TEXT);
CREATE TABLE help_feedback (user_id TEXT);
CREATE TABLE addresses (id TEXT PRIMARY KEY, user_id TEXT, line1 TEXT);
CREATE TABLE shipping_presets (id TEXT PRIMARY KEY, user_id TEXT);
CREATE TABLE auth_tokens (id TEXT PRIMARY KEY, user_id TEXT);
CREATE TABLE sessions (token TEXT, user_id TEXT);
CREATE TABLE image_meta (key TEXT PRIMARY KEY);
CREATE TABLE messages (id TEXT PRIMARY KEY, from_user TEXT, to_user TEXT, body TEXT);
`;

const fresh = () => {
  const db = new DatabaseSync(":memory:");
  db.exec(SCHEMA);
  const deleted = [];
  const env = { DB: makeD1(db), IMAGES: { delete: async (k) => { deleted.push(k); } } };
  const user = (id, extra = {}) => {
    db.prepare("INSERT INTO users (id, email, username, name, password_hash, avatar_key, shop_bio, balance, is_admin, is_demo, suspended_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, `${id}@example.com`, id, `Name ${id}`, "hash", extra.avatar || null, "my bio", extra.balance || 0, extra.admin || 0, extra.demo || 0, extra.suspended || null);
  };
  return { db, env, user, deleted };
};
const codes = async (env, id) => (await deletionBlockers(env, id)).map((b) => b.code);

test("a member with nothing open can delete", async () => {
  const { env, user } = fresh();
  user("u1");
  assert.deepEqual(await deletionBlockers(env, "u1"), []);
});

test("open purchases and open sales block deletion, finished ones do not", async () => {
  const { db, env, user } = fresh();
  user("u1"); user("u2");
  db.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, status, payout_status) VALUES ('o1','l1','u1','u2','shipped','pending')").run();
  assert.deepEqual(await codes(env, "u1"), ["open_purchases"]);
  assert.deepEqual(await codes(env, "u2"), ["open_sales"]);
  for (const st of ["awaiting_checkout", "awaiting_payment", "pending", "delivered", "picked_up"]) {
    db.prepare("UPDATE orders SET status = ? WHERE id = 'o1'").run(st);
    assert.ok((await codes(env, "u1")).includes("open_purchases"), st);
  }
  db.prepare("UPDATE orders SET status = 'confirmed', payout_status = 'paid' WHERE id = 'o1'").run();
  assert.deepEqual(await codes(env, "u1"), []);
  assert.deepEqual(await codes(env, "u2"), []);
  db.prepare("UPDATE orders SET status = 'cancelled', payout_status = 'pending' WHERE id = 'o1'").run();
  assert.deepEqual(await codes(env, "u1"), []);
});

test("open claims and returns block both sides; closed ones do not", async () => {
  const { db, env, user } = fresh();
  user("u1"); user("u2");
  db.prepare("INSERT INTO claims (id, order_id, buyer_id, seller_id, status) VALUES ('c1','o1','u1','u2','escalated')").run();
  assert.deepEqual(await codes(env, "u1"), ["open_claims"]);
  assert.deepEqual(await codes(env, "u2"), ["open_claims"]);
  db.prepare("UPDATE claims SET status = 'resolved_refund'").run();
  assert.deepEqual(await codes(env, "u1"), []);
  db.prepare("INSERT INTO returns (id, order_id, buyer_id, seller_id, status) VALUES ('r1','o1','u1','u2','shipped')").run();
  assert.deepEqual(await codes(env, "u2"), ["open_returns"]);
  db.prepare("UPDATE returns SET status = 'refunded'").run();
  assert.deepEqual(await codes(env, "u2"), []);
});

test("a payout still being sent, or money in the balance, blocks deletion", async () => {
  const { db, env, user } = fresh();
  user("u1", { balance: 1250 }); user("u2");
  db.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, status, payout_status) VALUES ('o1','l1','u2','u1','confirmed','transferring')").run();
  const list = await deletionBlockers(env, "u1");
  assert.deepEqual(list.map((b) => b.code), ["pending_payout", "balance"]);
  assert.match(list[1].text, /\$12\.50/);
});

test("auctions with bids block, a top bid blocks", async () => {
  const { db, env, user } = fresh();
  user("u1"); user("u2");
  db.prepare("INSERT INTO lots (id, seller_id, status, leading_bidder_id) VALUES ('l1','u1','active','u2')").run();
  db.prepare("INSERT INTO bids (id, lot_id, bidder_id) VALUES ('b1','l1','u2')").run();
  assert.deepEqual(await codes(env, "u1"), ["auction_bids"]);
  assert.deepEqual(await codes(env, "u2"), ["leading_bid"]);
});

test("admins, demo accounts and suspended accounts can't self-delete", async () => {
  const { env, user } = fresh();
  user("a", { admin: 1 }); user("d", { demo: 1 }); user("s", { suspended: now });
  assert.deepEqual(await codes(env, "a"), ["protected"]);
  assert.deepEqual(await codes(env, "d"), ["protected"]);
  assert.deepEqual(await codes(env, "s"), ["suspended"]);
});

test("deleting refuses while something is open and changes nothing", async () => {
  const { db, env, user } = fresh();
  user("u1"); user("u2");
  db.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, status, payout_status) VALUES ('o1','l1','u1','u2','pending','pending')").run();
  const r = await deleteAccount(env, now, "u1");
  assert.equal(r.ok, false);
  assert.equal(db.prepare("SELECT name FROM users WHERE id='u1'").get().name, "Name u1");
});

test("deleting anonymizes the member, ends listings, and clears their personal data but keeps records", async () => {
  const { db, env, user, deleted } = fresh();
  user("u1", { avatar: "avatar-key.jpg" }); user("u2");
  db.prepare("INSERT INTO image_meta (key) VALUES ('avatar-key.jpg')").run();
  // Listings: one active (with a pending offer and a cart row), one draft, one sold (order history).
  db.prepare("INSERT INTO lots (id, seller_id, status) VALUES ('active1','u1','active'),('draft1','u1','draft'),('sold1','u1','sold')").run();
  db.prepare("INSERT INTO lot_variants (id, lot_id) VALUES ('v1','draft1')").run();
  db.prepare("INSERT INTO lots (id, seller_id, status) VALUES ('theirs','u2','active')").run();
  db.prepare("INSERT INTO offers (id, lot_id, buyer_id, status) VALUES ('of1','active1','u2','pending'),('of2','theirs','u1','pending'),('of3','theirs','u1','accepted')").run();
  db.prepare("INSERT INTO reservations (id, lot_id, seller_id, buyer_id, status) VALUES ('res1','theirs','u2','u1','active')").run();
  db.prepare("INSERT INTO cart_items (user_id, lot_id) VALUES ('u2','active1'),('u1','theirs')").run();
  // A finished order, claim, return and ledger row that must be kept.
  db.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, status, payout_status, ship_name, ship_line1, ship_line2, ship_city, ship_state, ship_zip) VALUES ('o1','sold1','u1','u2','confirmed','paid','Name u1','1 Main St','Apt 2','Tulsa','OK','74103')").run();
  db.prepare("INSERT INTO order_items (id, order_id, lot_id) VALUES ('oi1','o1','sold1')").run();
  db.prepare("INSERT INTO claims (id, order_id, buyer_id, seller_id, status) VALUES ('c1','o1','u1','u2','resolved_release')").run();
  db.prepare("INSERT INTO returns (id, order_id, buyer_id, seller_id, status) VALUES ('r1','o1','u1','u2','refunded')").run();
  db.prepare("INSERT INTO wallet_transactions (id, user_id, amount) VALUES ('w1','u1',500)").run();
  db.prepare("INSERT INTO messages (id, from_user, to_user, body) VALUES ('m1','u1','u2','hi')").run();
  db.prepare("INSERT INTO listing_questions (id, lot_id, asker_id, question) VALUES ('q1','theirs','u1','Does it work?')").run();
  // Their personal data.
  for (const sql of [
    "INSERT INTO favorites VALUES ('u1','theirs')", "INSERT INTO follows VALUES ('u1','u2'),('u2','u1')", "INSERT INTO follower_listing_notices VALUES ('u1','u2')",
    "INSERT INTO saved_searches VALUES ('s1','u1')", "INSERT INTO saved_search_hits VALUES ('u1')", "INSERT INTO recent_searches VALUES ('u1')", "INSERT INTO recent_views VALUES ('u1')",
    "INSERT INTO blocks VALUES ('u1','u2',1),('u2','u1',1)", "INSERT INTO conversation_state VALUES ('u1','u2')", "INSERT INTO notifications VALUES ('n1','u1')",
    "INSERT INTO notification_prefs VALUES ('u1')", "INSERT INTO email_prefs VALUES ('u1')", "INSERT INTO email_outbox VALUES ('e1','u1')", "INSERT INTO email_log VALUES ('e1','u1')",
    "INSERT INTO feed_prefs VALUES ('u1')", "INSERT INTO help_feedback VALUES ('u1')", "INSERT INTO addresses VALUES ('a1','u1','1 Main St')", "INSERT INTO shipping_presets VALUES ('p1','u1')",
    "INSERT INTO auth_tokens VALUES ('t1','u1')", "INSERT INTO sessions VALUES ('tok','u1'),('tok2','u2')",
  ]) db.exec(sql);

  const r = await deleteAccount(env, now, "u1");
  assert.equal(r.ok, true);

  const u = db.prepare("SELECT * FROM users WHERE id='u1'").get();
  assert.equal(u.name, DELETED_NAME);
  assert.equal(u.email, "deleted-u1@deleted.lot-ly.invalid");
  for (const col of ["username", "password_hash", "avatar_key", "shop_bio", "email_verified_at"]) assert.equal(u[col], null, col);
  assert.equal(u.deleted_at, now);
  assert.deepEqual(deleted, ["avatar-key.jpg"]);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM image_meta").get().n, 0);

  // Listings.
  const status = (id) => db.prepare("SELECT status, closed_reason FROM lots WHERE id = ?").get(id);
  assert.deepEqual({ ...status("active1") }, { status: "ended", closed_reason: "account_deleted" });
  assert.equal(status("draft1"), undefined);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM lot_variants").get().n, 0);
  assert.equal(status("sold1").status, "sold");
  assert.equal(status("theirs").status, "active"); // the other member's listing is untouched
  assert.equal(db.prepare("SELECT status FROM offers WHERE id='of1'").get().status, "declined");
  assert.equal(db.prepare("SELECT status FROM offers WHERE id='of2'").get().status, "declined");
  assert.equal(db.prepare("SELECT status FROM reservations WHERE id='res1'").get().status, "released");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM cart_items").get().n, 0);

  // Records stay, the street address does not.
  const o = db.prepare("SELECT * FROM orders WHERE id='o1'").get();
  assert.equal(o.buyer_id, "u1");
  assert.equal(o.ship_name, DELETED_NAME);
  assert.equal(o.ship_line1, null);
  assert.equal(o.ship_line2, null);
  assert.equal(o.ship_city, "Tulsa");
  for (const t of ["order_items", "claims", "returns", "wallet_transactions", "messages"]) assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n, 1, t);
  assert.ok(db.prepare("SELECT deleted_at FROM listing_questions WHERE id='q1'").get().deleted_at);

  // Personal data is gone; the other member's rows are not.
  for (const t of ["favorites", "follower_listing_notices", "saved_searches", "saved_search_hits", "recent_searches", "recent_views", "blocks", "conversation_state",
    "notifications", "notification_prefs", "email_prefs", "email_outbox", "email_log", "feed_prefs", "help_feedback", "addresses", "shipping_presets", "auth_tokens"]) {
    assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n, 0, t);
  }
  assert.equal(db.prepare("SELECT COUNT(*) n FROM follows").get().n, 0);
  assert.deepEqual(db.prepare("SELECT token FROM sessions").all().map((x) => x.token), ["tok2"]);

  // A second delete says it's already done, and the old email can sign up again.
  assert.deepEqual(await codes(env, "u1"), ["already_deleted"]);
  db.prepare("INSERT INTO users (id, email, username) VALUES ('new','u1@example.com','u1')").run();
});

test("a throwaway QA account keeps a qa-e2e address so the cleanup can still find it", async () => {
  const { db, env } = fresh();
  db.prepare("INSERT INTO users (id, email, username, name, password_hash) VALUES ('qa1','qa-e2e-del-1-abc123@lot-ly.test','qa1','E2E','h')").run();
  assert.equal((await deleteAccount(env, now, "qa1")).ok, true);
  const u = db.prepare("SELECT email, name FROM users WHERE id='qa1'").get();
  assert.equal(u.name, DELETED_NAME);
  assert.match(u.email, /^qa-e2e-deleted-qa1-abc123@lot-ly\.test$/);
  const { isE2eEmail, e2ePattern } = await import("../src/e2e-admin.js");
  assert.ok(isE2eEmail(u.email));
  assert.equal(e2ePattern("abc123"), "qa-e2e-%-abc123@lot-ly.test");
});
