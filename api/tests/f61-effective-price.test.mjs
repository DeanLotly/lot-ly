import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import { salePriceCents } from "../../shared/shop-sale.js";
import {
  startShopSale, endShopSale, expireShopSales, syncSellerEffectivePrices, syncLotEffectivePrice,
} from "../src/shop-sale.js";

const now = 1_800_000_000;

const memory = () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE lots (
      id TEXT PRIMARY KEY,
      seller_id TEXT,
      status TEXT,
      title TEXT,
      listing_type TEXT,
      current_bid INTEGER
    );
    CREATE TABLE favorites (lot_id TEXT, user_id TEXT);
  `);
  db.exec(readFileSync(new URL("../migrations/0053_shop_sales.sql", import.meta.url), "utf8"));
  db.exec(readFileSync(new URL("../migrations/0056_effective_price.sql", import.meta.url), "utf8"));
  return db;
};

const envOf = (db) => ({ DB: makeD1(db) });

const addLot = (db, { id, seller = "s1", price = 2000, type = "fixed", status = "active" }) => {
  db.prepare("INSERT INTO lots (id, seller_id, status, title, listing_type, current_bid, effective_price_cents) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(id, seller, status, id, type, price, price);
};

test("migration backfills effective_price_cents to the list price when no sale is running", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE lots (
      id TEXT PRIMARY KEY,
      seller_id TEXT,
      status TEXT,
      title TEXT,
      listing_type TEXT,
      current_bid INTEGER
    );
    CREATE TABLE favorites (lot_id TEXT, user_id TEXT);
  `);
  db.exec(readFileSync(new URL("../migrations/0053_shop_sales.sql", import.meta.url), "utf8"));
  db.prepare("INSERT INTO lots (id, seller_id, status, title, listing_type, current_bid) VALUES ('a', 's1', 'active', 'Mug', 'fixed', 2500)").run();
  db.exec(readFileSync(new URL("../migrations/0056_effective_price.sql", import.meta.url), "utf8"));
  const row = db.prepare("SELECT effective_price_cents FROM lots WHERE id = 'a'").get();
  assert.equal(row.effective_price_cents, 2500);
});

test("starting a sale writes the discounted price; ending it restores the list price", async () => {
  const db = memory();
  addLot(db, { id: "a", price: 5000 });
  addLot(db, { id: "b", price: 1999 });
  addLot(db, { id: "c", price: 2000, type: "auction" });
  const env = envOf(db);
  const started = await startShopSale(env, { userId: "s1", body: { percent: 20, days: 7 }, now });
  assert.equal(started.ok, true);
  const rows = db.prepare("SELECT id, effective_price_cents FROM lots ORDER BY id").all();
  assert.equal(rows.find((r) => r.id === "a").effective_price_cents, salePriceCents(5000, 20));
  assert.equal(rows.find((r) => r.id === "b").effective_price_cents, salePriceCents(1999, 20));
  assert.equal(rows.find((r) => r.id === "c").effective_price_cents, 2000, "auctions keep the bid");
  const ended = await endShopSale(env, { userId: "s1", now: now + 10 });
  assert.equal(ended.ok, true);
  const after = db.prepare("SELECT id, effective_price_cents FROM lots ORDER BY id").all();
  assert.equal(after.find((r) => r.id === "a").effective_price_cents, 5000);
  assert.equal(after.find((r) => r.id === "b").effective_price_cents, 1999);
});

test("a sale floor is applied the same way as salePriceCents", async () => {
  const db = memory();
  addLot(db, { id: "a", price: 2000 });
  const env = envOf(db);
  const started = await startShopSale(env, { userId: "s1", body: { percent: 20, days: 7, min_price_cents: 1800 }, now });
  assert.equal(started.ok, true);
  const row = db.prepare("SELECT effective_price_cents FROM lots WHERE id = 'a'").get();
  assert.equal(row.effective_price_cents, salePriceCents(2000, 20, 1800));
  assert.equal(row.effective_price_cents, 1800);
});

test("changing a list price refreshes the effective price while a sale is running", async () => {
  const db = memory();
  addLot(db, { id: "a", price: 5000 });
  const env = envOf(db);
  await startShopSale(env, { userId: "s1", body: { percent: 10, days: 7 }, now });
  db.prepare("UPDATE lots SET current_bid = 4000 WHERE id = 'a'").run();
  await syncLotEffectivePrice(env, "a", now + 1);
  const row = db.prepare("SELECT effective_price_cents FROM lots WHERE id = 'a'").get();
  assert.equal(row.effective_price_cents, salePriceCents(4000, 10));
});

test("expireShopSales closes a lapsed sale and restores list prices, and is a no-op when nothing is due", async () => {
  const db = memory();
  addLot(db, { id: "a", price: 5000 });
  const env = envOf(db);
  const started = await startShopSale(env, { userId: "s1", body: { percent: 20, days: 7 }, now });
  assert.equal(started.ok, true);
  assert.equal(await expireShopSales(env, now + 60), 0, "still running");
  assert.equal(db.prepare("SELECT effective_price_cents FROM lots WHERE id = 'a'").get().effective_price_cents, 4000);
  // Pretend the end date has passed without ending it by hand.
  db.prepare("UPDATE shop_sales SET ends_at = ? WHERE id = ?").run(now + 10, started.sale.id);
  const closed = await expireShopSales(env, now + 60);
  assert.ok(closed >= 1);
  const sale = db.prepare("SELECT ended_at FROM shop_sales WHERE id = ?").get(started.sale.id);
  assert.equal(sale.ended_at, now + 60);
  assert.equal(db.prepare("SELECT effective_price_cents FROM lots WHERE id = 'a'").get().effective_price_cents, 5000);
  assert.equal(await expireShopSales(env, now + 120), 0);
});

test("syncSellerEffectivePrices leaves other sellers alone", async () => {
  const db = memory();
  addLot(db, { id: "a", seller: "s1", price: 5000 });
  addLot(db, { id: "b", seller: "s2", price: 5000 });
  const env = envOf(db);
  await startShopSale(env, { userId: "s1", body: { percent: 20, days: 7 }, now });
  assert.equal(db.prepare("SELECT effective_price_cents FROM lots WHERE id = 'a'").get().effective_price_cents, 4000);
  assert.equal(db.prepare("SELECT effective_price_cents FROM lots WHERE id = 'b'").get().effective_price_cents, 5000);
  await syncSellerEffectivePrices(env, "s2", now);
  assert.equal(db.prepare("SELECT effective_price_cents FROM lots WHERE id = 'b'").get().effective_price_cents, 5000);
});
