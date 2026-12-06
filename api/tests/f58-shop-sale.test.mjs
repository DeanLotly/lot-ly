import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import {
  SALE_MIN_PCT, SALE_MAX_PCT, SALE_MAX_DAYS,
  salePriceCents, saleIsActive, attachSale, effectivePrice, checkoutUnitPrice,
  parseSalePercent, parseSaleFloor, parseSaleWindow, saleTagLabel,
  startShopSale, endShopSale, currentShopSale, loadActiveSale, hydrateSales,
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
    CREATE TABLE favorites (
      lot_id TEXT,
      user_id TEXT
    );
  `);
  db.exec(readFileSync(new URL("../migrations/0053_shop_sales.sql", import.meta.url), "utf8"));
  return db;
};

const envOf = (db) => ({ DB: makeD1(db) });

test("sale price is a percent off the list price, rounded to the nearest cent", () => {
  assert.equal(salePriceCents(5000, 20), 4000);
  assert.equal(salePriceCents(1999, 10), 1799);
  assert.equal(salePriceCents(100, 50), 50);
  assert.equal(salePriceCents(1, 50), 1);
});

test("an optional floor keeps the sale price from going lower, but never above the list price", () => {
  assert.equal(salePriceCents(2000, 20, 1800), 1800);
  assert.equal(salePriceCents(2000, 20, 500), 1600);
  assert.equal(salePriceCents(2000, 20, 2500), 2000);
  assert.equal(salePriceCents(2000, 5, null), 1900);
});

test("percent, floor, and end date are validated in plain wording", () => {
  assert.equal(parseSalePercent(4).error, "Enter a percent off between 5 and 50");
  assert.equal(parseSalePercent(51).error, "Enter a percent off between 5 and 50");
  assert.equal(parseSalePercent(20).percent, 20);
  assert.equal(parseSalePercent(SALE_MIN_PCT).percent, 5);
  assert.equal(parseSalePercent(SALE_MAX_PCT).percent, 50);
  assert.equal(parseSaleFloor(-1).error, "Enter a minimum price, or leave it blank");
  assert.equal(parseSaleFloor(null, "").min_price_cents, null);
  assert.equal(parseSaleFloor(null, "18").min_price_cents, 1800);
  assert.equal(parseSaleWindow(now, {}).error, "Pick an end date");
  assert.equal(parseSaleWindow(now, { days: 0 }).error, "The sale can last at most 14 days");
  assert.equal(parseSaleWindow(now, { days: SALE_MAX_DAYS + 1 }).error, "The sale can last at most 14 days");
  assert.equal(parseSaleWindow(now, { ends_at: now }).error, "Pick an end date in the future");
  assert.equal(parseSaleWindow(now, { ends_at: now + SALE_MAX_DAYS * 86400 + 1000 }).error, "The sale can last at most 14 days");
  const ok = parseSaleWindow(now, { days: 7 });
  assert.equal(ok.starts_at, now);
  assert.equal(ok.ends_at, now + 7 * 86400);
});

test("a sale is inactive after it expires or is ended early", () => {
  const sale = { percent: 20, starts_at: now - 10, ends_at: now + 3600, ended_at: null };
  assert.equal(saleIsActive(sale, now), true);
  assert.equal(saleIsActive({ ...sale, ends_at: now }, now), false);
  assert.equal(saleIsActive({ ...sale, ended_at: now - 1 }, now), false);
  assert.equal(saleIsActive({ ...sale, starts_at: now + 10 }, now), false);
  assert.equal(saleIsActive(null, now), false);
});

test("attachSale keeps the list price on current_bid and adds the sale price", () => {
  const sale = { id: "s1", percent: 20, min_price_cents: null, starts_at: now, ends_at: now + 86400, ended_at: null };
  const lot = attachSale({ id: "l1", seller_id: "u1", status: "active", listing_type: "fixed", current_bid: 5000 }, sale, now);
  assert.equal(lot.current_bid, 5000);
  assert.equal(lot.on_sale, true);
  assert.equal(lot.original_price, 5000);
  assert.equal(lot.sale_price, 4000);
  assert.equal(lot.sale_percent, 20);
  assert.equal(lot.sale_ends_at, now + 86400);
  assert.equal(saleTagLabel(lot, now).startsWith("20% off · ends "), true);
});

test("auctions, expired sales, and floors at or above the list price do not mark a listing on sale", () => {
  const sale = { id: "s1", percent: 20, min_price_cents: 5000, starts_at: now, ends_at: now + 86400, ended_at: null };
  const floored = attachSale({ status: "active", listing_type: "fixed", current_bid: 5000 }, sale, now);
  assert.equal(floored.on_sale, false);
  assert.equal(floored.sale_price, undefined);
  assert.equal(floored.current_bid, 5000);

  const auction = attachSale({ status: "active", listing_type: "auction", current_bid: 5000 }, { ...sale, min_price_cents: null }, now);
  assert.equal(auction.on_sale, false);

  const expired = attachSale({ status: "active", listing_type: "fixed", current_bid: 5000 }, { ...sale, min_price_cents: null, ends_at: now }, now);
  assert.equal(expired.on_sale, false);
});

test("checkout uses the server sale price, including the floor, and reverts when the sale expires", () => {
  const lot = { status: "active", listing_type: "fixed", current_bid: 2000 };
  const sale = { percent: 20, min_price_cents: 1800, starts_at: now, ends_at: now + 86400, ended_at: null };
  assert.equal(checkoutUnitPrice(lot, sale, now), 1800);
  assert.equal(effectivePrice(lot, sale, now), 1800);
  // A variant's own unit is discounted the same way (still respects the floor).
  assert.equal(checkoutUnitPrice(lot, sale, now, 2000), 1800);
  assert.equal(checkoutUnitPrice(lot, sale, now, 3000), 2400);
  assert.equal(checkoutUnitPrice(lot, sale, now + 86400), 2000);
  assert.equal(checkoutUnitPrice(lot, { ...sale, ended_at: now }, now), 2000);
  // Offers use the same effective price (10% off the sale price, not the list).
  const salePrice = checkoutUnitPrice({ status: "active", listing_type: "fixed", current_bid: 5000 }, { percent: 20, starts_at: now, ends_at: now + 10, ended_at: null }, now);
  assert.equal(salePrice, 4000);
  assert.equal(Math.round(salePrice * 0.9), 3600);
});

test("start, expire, and end a sale without changing listing prices", async () => {
  const db = memory();
  const env = envOf(db);
  db.prepare("INSERT INTO lots (id, seller_id, status, title, listing_type, current_bid) VALUES (?, ?, ?, ?, ?, ?)").run("l1", "seller", "active", "Chair", "fixed", 5000);
  const started = await startShopSale(env, { userId: "seller", body: { percent: 20, days: 7 }, now });
  assert.equal(started.ok, true);
  assert.equal(started.sale.percent, 20);
  assert.equal(started.sale.ends_at, now + 7 * 86400);
  const row = db.prepare("SELECT current_bid FROM lots WHERE id = 'l1'").get();
  assert.equal(row.current_bid, 5000);

  const live = await loadActiveSale(env, "seller", now);
  assert.equal(live.percent, 20);
  const lots = [{ id: "l1", seller_id: "seller", status: "active", listing_type: "fixed", current_bid: 5000 }];
  await hydrateSales(env, lots, now);
  assert.equal(lots[0].sale_price, 4000);
  assert.equal(lots[0].current_bid, 5000);

  const again = await startShopSale(env, { userId: "seller", body: { percent: 10, days: 3 }, now });
  assert.equal(again.status, 409);
  assert.match(again.error, /already have a sale running/i);

  // After the sale expires, a new one can start. Listing price is still 5000.
  const expiredNow = now + 7 * 86400 + 1;
  assert.equal(await loadActiveSale(env, "seller", expiredNow), null);
  const next = await startShopSale(env, { userId: "seller", body: { percent: 10, days: 2, min_price: 12 }, now: expiredNow });
  assert.equal(next.ok, true);
  assert.equal(next.sale.percent, 10);
  assert.equal(next.sale.min_price_cents, 1200);

  const ended = await endShopSale(env, { userId: "seller", now: expiredNow + 10 });
  assert.equal(ended.ok, true);
  const after = await currentShopSale(env, { userId: "seller", now: expiredNow + 10 });
  assert.equal(after.sale, null);
  assert.equal(db.prepare("SELECT current_bid FROM lots WHERE id = 'l1'").get().current_bid, 5000);
});

test("starting a sale notifies favoriters through onPriceDrop and does not write previous_price", async () => {
  const db = memory();
  const env = envOf(db);
  db.prepare("INSERT INTO lots (id, seller_id, status, title, listing_type, current_bid) VALUES (?, ?, ?, ?, ?, ?)").run("l1", "seller", "active", "Lamp", "fixed", 5000);
  db.prepare("INSERT INTO favorites (lot_id, user_id) VALUES (?, ?)").run("l1", "buyer");
  const drops = [];
  const started = await startShopSale(env, {
    userId: "seller",
    body: { percent: 20, days: 3 },
    now,
    onPriceDrop: async (lot, oldPrice, newPrice) => { drops.push({ id: lot.id, oldPrice, newPrice }); },
  });
  assert.equal(started.ok, true);
  assert.deepEqual(drops, [{ id: "l1", oldPrice: 5000, newPrice: 4000 }]);
  const cols = db.prepare("PRAGMA table_info(lots)").all().map((c) => c.name);
  assert.equal(cols.includes("previous_price"), false);
  assert.equal(db.prepare("SELECT current_bid FROM lots WHERE id = 'l1'").get().current_bid, 5000);
});

test("migration creates the shop_sales table and the live-sale indexes", () => {
  const db = memory();
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name IN ('idx_shop_sales_open', 'idx_shop_sales_live')").all().map((r) => r.name).sort();
  assert.deepEqual(names, ["idx_shop_sales_live", "idx_shop_sales_open"]);
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='shop_sales'").get();
  assert.match(table.sql, /min_price_cents/);
  assert.match(table.sql, /ended_at/);
});
