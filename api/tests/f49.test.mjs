import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { salesTabOf, canBulkShip, groupSales, BULK_MAX } from "../../shared/sales-tabs.js";

test("every order status lands on exactly one Sales tab", () => {
  const cases = { pending: "toship", awaiting_checkout: "waiting", awaiting_payment: "waiting", shipped: "shipped", delivered: "shipped", picked_up: "shipped", confirmed: "done", refunded: "done", cancelled: "done", disputed: "done" };
  for (const [status, tab] of Object.entries(cases)) assert.equal(salesTabOf({ status }), tab, status);
  const g = groupSales(Object.keys(cases).map((status, i) => ({ id: i, status })));
  assert.equal(g.toship.length + g.waiting.length + g.shipped.length + g.done.length, Object.keys(cases).length);
  assert.equal(g.toship.length, 1);
});

test("the to-ship tab count matches the badge rule (paid orders still pending)", () => {
  const orders = [{ status: "pending" }, { status: "pending", shipping_type: "pickup" }, { status: "awaiting_checkout" }, { status: "shipped" }];
  assert.equal(groupSales(orders).toship.length, orders.filter((o) => o.status === "pending").length);
});

test("bulk tools only touch paid, shippable orders that have an address; local pickup is left to its own button", () => {
  assert.equal(canBulkShip({ status: "pending", ship_line1: "12 Market St" }), true);
  assert.equal(canBulkShip({ status: "pending", ship_line1: "12 Market St", shipping_type: "pickup" }), false);
  assert.equal(canBulkShip({ status: "pending" }), false);
  assert.equal(canBulkShip({ status: "shipped", ship_line1: "x" }), false);
  assert.equal(canBulkShip(null), false);
  assert.ok(BULK_MAX <= 25, "keeps one batch small");
});

test("migration 0047 adds a new_matches counter that the match step bumps and caps at 99, and opening a search resets", () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec("CREATE TABLE saved_searches (id TEXT PRIMARY KEY, user_id TEXT, name TEXT, filters TEXT, created_at INTEGER, updated_at INTEGER, last_match_at INTEGER)");
  raw.exec(readFileSync(new URL("../migrations/0047_saved_search_new_matches.sql", import.meta.url), "utf8"));
  raw.prepare("INSERT INTO saved_searches (id, user_id, name, filters) VALUES ('s1','u1','Lamps','{}')").run();
  assert.equal(raw.prepare("SELECT new_matches AS n FROM saved_searches WHERE id='s1'").get().n, 0);
  const bump = raw.prepare("UPDATE saved_searches SET last_match_at = ?, new_matches = MIN(new_matches + ?, 99) WHERE id = ?");
  bump.run(10, 1, "s1"); bump.run(11, 1, "s1");
  assert.equal(raw.prepare("SELECT new_matches AS n FROM saved_searches WHERE id='s1'").get().n, 2);
  bump.run(12, 0, "s1"); // a match that was already announced does not count twice
  assert.equal(raw.prepare("SELECT new_matches AS n FROM saved_searches WHERE id='s1'").get().n, 2);
  for (let i = 0; i < 200; i++) bump.run(13, 1, "s1");
  assert.equal(raw.prepare("SELECT new_matches AS n FROM saved_searches WHERE id='s1'").get().n, 99);
  raw.prepare("UPDATE saved_searches SET new_matches = 0 WHERE id = 's1' AND user_id = 'u1'").run();
  assert.equal(raw.prepare("SELECT new_matches AS n FROM saved_searches WHERE id='s1'").get().n, 0);
});
