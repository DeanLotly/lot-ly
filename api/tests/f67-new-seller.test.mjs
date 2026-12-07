import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { HELP_ARTICLES, helpBody } from "../../shared/help.js";
import { makeD1 } from "./helpers/d1-shim.mjs";
import {
  NEW_SELLER_SALES, STANDARD_HOLD_DAYS, NEW_SELLER_HOLD_DAYS, NEW_SELLER_MAX_PRICE_CENTS,
  holdSeconds, sellerIsNew, sellerStatus, sellerStatuses, newSellerPriceError, newSellerPriceMessage,
  ordersDueForAutoConfirm, acceptError,
} from "../src/new-seller.js";

const NOW = 1_800_000_000;
const DAY = 86400;
const ACTIVE = "('open','return_offered','return_accepted','disputed','escalated')";

const memory = () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, is_admin INTEGER DEFAULT 0, is_demo INTEGER DEFAULT 0);
    CREATE TABLE orders (id TEXT PRIMARY KEY, buyer_id TEXT, seller_id TEXT, lot_id TEXT, amount INTEGER, shipping INTEGER, payment_method TEXT,
      status TEXT, payout_status TEXT DEFAULT 'pending', admin_flag TEXT, delivered_at INTEGER, picked_up_at INTEGER);
    CREATE TABLE claims (id TEXT PRIMARY KEY, order_id TEXT, status TEXT);
    CREATE TABLE returns (id TEXT PRIMARY KEY, order_id TEXT, status TEXT);
  `);
  raw.exec(readFileSync(new URL("../migrations/0058_new_seller_guards.sql", import.meta.url), "utf8"));
  return { raw, env: { DB: makeD1(raw) } };
};
const addUser = (raw, id, extra = {}) => raw.prepare("INSERT INTO users (id, is_admin, is_demo) VALUES (?, ?, ?)").run(id, extra.admin ? 1 : 0, extra.demo ? 1 : 0);
let n = 0;
const addOrder = (raw, seller, o = {}) => {
  n += 1;
  raw.prepare("INSERT INTO orders (id, buyer_id, seller_id, lot_id, amount, shipping, status, payout_status, delivered_at, picked_up_at) VALUES (?, 'b', ?, 'l', 1000, 0, ?, ?, ?, ?)")
    .run(o.id || "o" + n, seller, o.status || "confirmed", o.payout || (o.status && o.status !== "confirmed" ? "pending" : "paid"), o.delivered ?? null, o.picked ?? null);
  return o.id || "o" + n;
};
const sellFinished = (raw, seller, count) => { for (let i = 0; i < count; i++) addOrder(raw, seller); };

test("the limits are constants that say what Levi asked for", () => {
  assert.equal(NEW_SELLER_SALES, 3);
  assert.equal(STANDARD_HOLD_DAYS, 2);
  assert.equal(NEW_SELLER_HOLD_DAYS, 5);
  assert.equal(NEW_SELLER_MAX_PRICE_CENTS, 25000);
  assert.equal(holdSeconds(false), 2 * DAY);
  assert.equal(holdSeconds(true), 5 * DAY);
  assert.equal(newSellerPriceMessage(), "New sellers can list items up to $250. This limit lifts after your first 3 completed sales.");
});

test("a seller is new until 3 completed sales, unless an admin lifted the limits or they are an admin/demo seller", () => {
  assert.equal(sellerIsNew({ completed: 0 }), true);
  assert.equal(sellerIsNew({ completed: 2 }), true);
  assert.equal(sellerIsNew({ completed: 3 }), false);
  assert.equal(sellerIsNew({ completed: 0, lifted: true }), false);
  assert.equal(sellerIsNew({ completed: 0, isAdmin: true }), false);
  assert.equal(sellerIsNew({ completed: 0, isDemo: true }), false);
});

test("completed sales count only confirmed orders, and a claim decided against the seller does not count", async () => {
  const { raw, env } = memory();
  addUser(raw, "s1"); sellFinished(raw, "s1", 2);
  addOrder(raw, "s1", { status: "delivered", delivered: NOW });
  addOrder(raw, "s1", { status: "refunded" });
  const lost = addOrder(raw, "s1");
  raw.prepare("INSERT INTO claims (id, order_id, status) VALUES ('c1', ?, 'resolved_refund')").run(lost);
  const s = await sellerStatus(env, "s1");
  assert.equal(s.completed, 2);
  assert.equal(s.is_new, true);
  sellFinished(raw, "s1", 1);
  assert.equal((await sellerStatus(env, "s1")).is_new, false);
  assert.equal((await sellerStatuses(env, [])).size, 0);
});

test("hold length: a new seller's order waits 5 days after delivery, a trusted seller's 2 days", async () => {
  const { raw, env } = memory();
  addUser(raw, "new"); addUser(raw, "old"); sellFinished(raw, "old", 3);
  const a = addOrder(raw, "new", { status: "delivered", delivered: NOW - 3 * DAY });
  const b = addOrder(raw, "old", { status: "delivered", delivered: NOW - 3 * DAY });
  const due = (await ordersDueForAutoConfirm(env, NOW, ACTIVE)).map((r) => r.id);
  assert.deepEqual(due, [b], "3 days after delivery only the trusted seller's order confirms");
  const later = (await ordersDueForAutoConfirm(env, NOW + 2 * DAY, ACTIVE)).map((r) => r.id).sort();
  assert.deepEqual(later, [a, b].sort(), "5 days after delivery the new seller's order confirms too");
});

test("auto-confirm timing is exact: a trusted seller at 2 days, a new seller at 5, local pickup counts the same way", async () => {
  const { raw, env } = memory();
  addUser(raw, "new"); addUser(raw, "old"); sellFinished(raw, "old", 3);
  const oldOrder = addOrder(raw, "old", { status: "delivered", delivered: NOW - 2 * DAY + 1 });
  const newOrder = addOrder(raw, "new", { status: "picked_up", picked: NOW - 5 * DAY + 1 });
  assert.deepEqual(await ordersDueForAutoConfirm(env, NOW, ACTIVE), [], "one second early: nothing is due");
  const at = await ordersDueForAutoConfirm(env, NOW + 1, ACTIVE);
  assert.deepEqual(at.map((r) => r.id).sort(), [oldOrder, newOrder].sort(), "right on the deadline both are due");
});

test("an open claim or return keeps the payout on hold past the deadline", async () => {
  const { raw, env } = memory();
  addUser(raw, "old"); sellFinished(raw, "old", 3);
  const a = addOrder(raw, "old", { status: "delivered", delivered: NOW - 9 * DAY });
  const b = addOrder(raw, "old", { status: "delivered", delivered: NOW - 9 * DAY });
  const c = addOrder(raw, "old", { status: "delivered", delivered: NOW - 9 * DAY });
  raw.prepare("INSERT INTO claims (id, order_id, status) VALUES ('c1', ?, 'open')").run(a);
  raw.prepare("INSERT INTO returns (id, order_id, status) VALUES ('r1', ?, 'requested')").run(b);
  assert.deepEqual((await ordersDueForAutoConfirm(env, NOW, ACTIVE)).map((r) => r.id), [c]);
});

test("early release on accept: the buyer can confirm during a new seller's 5-day hold, but not with a claim open or before delivery", async () => {
  const { raw, env } = memory();
  addUser(raw, "new");
  const o = addOrder(raw, "new", { status: "delivered", delivered: NOW - DAY });
  assert.equal((await ordersDueForAutoConfirm(env, NOW, ACTIVE)).length, 0, "the cron would still wait 4 more days");
  assert.equal(acceptError({ status: "delivered" }, null), null, "but the buyer's tap is allowed right away");
  assert.equal(acceptError({ status: "picked_up" }, "resolved_release"), null);
  assert.match(acceptError({ status: "delivered" }, "open"), /claim is open/);
  assert.match(acceptError({ status: "shipped" }, null), /Cannot confirm an order that is shipped/);
  assert.match(acceptError({ status: "confirmed" }, null), /Cannot confirm/);
  assert.ok(o);
});

test("price cap: new sellers can list up to $250.00 exactly, one cent over is blocked with the friendly message", async () => {
  const { raw, env } = memory();
  addUser(raw, "new"); addUser(raw, "old"); sellFinished(raw, "old", 3);
  assert.equal(await newSellerPriceError(env, "new", [25000]), null);
  assert.equal(await newSellerPriceError(env, "new", []), null);
  assert.equal(await newSellerPriceError(env, "new", [null, undefined, "x"]), null);
  assert.equal(await newSellerPriceError(env, "new", [25001]), "New sellers can list items up to $250. This limit lifts after your first 3 completed sales.");
  assert.equal(await newSellerPriceError(env, "new", [5000, 30000]), newSellerPriceMessage(), "any price over the cap counts, such as a Buy It Now or a variation");
  assert.equal(await newSellerPriceError(env, "old", [999999]), null, "a seller with 3 completed sales has no cap");
});

test("after the 3rd completed sale the cap and the hold both lift", async () => {
  const { raw, env } = memory();
  addUser(raw, "s"); sellFinished(raw, "s", 2);
  assert.ok(await newSellerPriceError(env, "s", [40000]));
  sellFinished(raw, "s", 1);
  assert.equal(await newSellerPriceError(env, "s", [40000]), null);
  const o = addOrder(raw, "s", { status: "delivered", delivered: NOW - 2 * DAY - 5 });
  assert.deepEqual((await ordersDueForAutoConfirm(env, NOW, ACTIVE)).map((r) => r.id), [o]);
});

test("admin override: lifting the limits removes the price cap and the 5-day hold, and restoring puts them back", async () => {
  const { raw, env } = memory();
  addUser(raw, "s");
  const o = addOrder(raw, "s", { status: "delivered", delivered: NOW - 3 * DAY });
  assert.ok(await newSellerPriceError(env, "s", [30000]));
  assert.equal((await ordersDueForAutoConfirm(env, NOW, ACTIVE)).length, 0);
  raw.prepare("UPDATE users SET seller_limits_lifted = 1 WHERE id = 's'").run();
  assert.equal(await newSellerPriceError(env, "s", [30000]), null);
  assert.deepEqual((await ordersDueForAutoConfirm(env, NOW, ACTIVE)).map((r) => r.id), [o], "an order already waiting is released at the 2-day mark");
  raw.prepare("UPDATE users SET seller_limits_lifted = 0 WHERE id = 's'").run();
  assert.ok(await newSellerPriceError(env, "s", [30000]));
  assert.equal((await ordersDueForAutoConfirm(env, NOW, ACTIVE)).length, 0);
});

test("admins and demo sellers are never held back, and the migration marks the ones that already exist", async () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec("CREATE TABLE users (id TEXT PRIMARY KEY, is_admin INTEGER DEFAULT 0, is_demo INTEGER DEFAULT 0);");
  raw.exec("CREATE TABLE orders (id TEXT, seller_id TEXT, status TEXT); CREATE TABLE claims (id TEXT, order_id TEXT, status TEXT);");
  raw.exec("INSERT INTO users VALUES ('a', 1, 0), ('d', 0, 1), ('m', 0, 0);");
  raw.exec(readFileSync(new URL("../migrations/0058_new_seller_guards.sql", import.meta.url), "utf8"));
  const env = { DB: makeD1(raw) };
  const flags = Object.fromEntries(raw.prepare("SELECT id, seller_limits_lifted AS f FROM users").all().map((r) => [r.id, r.f]));
  assert.deepEqual(flags, { a: 1, d: 1, m: 0 });
  assert.equal(await newSellerPriceError(env, "a", [900000]), null);
  assert.equal(await newSellerPriceError(env, "d", [900000]), null);
  assert.ok(await newSellerPriceError(env, "m", [900000]));
  raw.prepare("UPDATE users SET seller_limits_lifted = 0 WHERE id = 'a'").run();
  assert.equal(await newSellerPriceError(env, "a", [900000]), null, "an admin is exempt even without the flag");
});

test("the Help articles describe the 2-day and 5-day windows and the new-seller limits", () => {
  const text = (card) => HELP_ARTICLES.map((a) => helpBody(a, card).map((b) => b.text || (b.items || []).join(" ")).join(" ")).join(" ");
  for (const card of [false, true]) {
    const t = text(card);
    assert.ok(t.includes("two days, or five days for a seller’s first three sales"), "the automatic confirmation wording");
    assert.ok(t.includes("up to $250"));
    assert.ok(t.includes("Everything’s OK"));
  }
  assert.ok(HELP_ARTICLES.some((a) => a.slug === "new-seller-limits"));
});
