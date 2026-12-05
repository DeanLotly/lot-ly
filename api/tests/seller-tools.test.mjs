import { test } from "node:test";
import assert from "node:assert/strict";
import {
  listingHealth, parseAutoRelistMax, shouldAutoRelist, defaultRelistDurationSecs,
  parseRelistOptions, parseBulkBody, nextBulkPrice, previewBulkPrices, listingsCsv,
  photoCount, MAX_AUTO_RELIST, BULK_LIMIT, R2_IMAGE_KEY,
} from "../src/seller-tools.js";

test("listing health flags missing attributes and few photos", () => {
  const bare = listingHealth({ title: "Tee", category: "fashion", image_keys: "a.png", description: "short" });
  assert.deepEqual(bare.hints, ["few photos", "add a description", "add a brand", "add a size", "add measurements", "add a color"]);
  const complete = listingHealth({
    category: "fashion", image_keys: "a.png,b.png,c.png", description: "A well-worn navy tee, soft cotton, chest 20 inches.",
    brand: "Uniqlo", size: "M", measurements: "chest 20 in", color: "navy",
  });
  assert.deepEqual(complete.hints, []);
  const home = listingHealth({ category: "home", image_keys: "", description: "x".repeat(50) });
  assert.ok(home.hints.includes("add photos"));
  assert.ok(home.hints.includes("add a brand"));
  assert.ok(!home.hints.includes("add a size"));
  assert.ok(home.hints.includes("add a color"));
});

test("photoCount splits keys", () => {
  assert.equal(photoCount(""), 0);
  assert.equal(photoCount("a.png, b.png"), 2);
});

test("auto-relist max is capped and empty becomes 0", () => {
  assert.equal(parseAutoRelistMax(null), 0);
  assert.equal(parseAutoRelistMax("3"), 3);
  assert.equal(parseAutoRelistMax(99), MAX_AUTO_RELIST);
  assert.equal(parseAutoRelistMax(-1), 0);
});

test("shouldAutoRelist only for ended unsold auctions under the cap", () => {
  const base = { status: "ended", listing_type: "auction", closed_reason: "no_bids", auto_relist_max: 3, auto_relist_count: 1 };
  assert.equal(shouldAutoRelist(base), true);
  assert.equal(shouldAutoRelist({ ...base, closed_reason: "reserve_not_met", auto_relist_count: 0 }), true);
  assert.equal(shouldAutoRelist({ ...base, auto_relist_count: 3 }), false);
  assert.equal(shouldAutoRelist({ ...base, relisted_to: "x" }), false);
  assert.equal(shouldAutoRelist({ ...base, status: "sold" }), false);
  assert.equal(shouldAutoRelist({ ...base, listing_type: "fixed" }), false);
  assert.equal(shouldAutoRelist({ ...base, auto_relist_max: 0 }), false);
});

test("default relist duration uses the original window when it is reasonable", () => {
  assert.equal(defaultRelistDurationSecs({ created_at: 1_000, original_ends_at: 1_000 + 7 * 86400, listing_type: "auction" }), 7 * 86400);
  assert.equal(defaultRelistDurationSecs({ listing_type: "fixed" }), 90 * 86400);
  assert.equal(defaultRelistDurationSecs({ listing_type: "auction" }), 86400);
});

test("parseRelistOptions can convert to buy-now and accept a new duration", () => {
  const lot = { listing_type: "auction", starting_bid: 2000, reserve_price: 4000, created_at: 10, original_ends_at: 10 + 86400 };
  const now = 100_000;
  const buy = parseRelistOptions({ listing_type: "fixed", price: 2500, hours: 72 }, lot, now);
  assert.equal(buy.error, undefined);
  assert.equal(buy.listingType, "fixed");
  assert.equal(buy.starting, 2500);
  assert.equal(buy.reserve, null);
  assert.equal(buy.endsAt, now + 72 * 3600);
  assert.equal(buy.autoRelistMax, 0);
  const same = parseRelistOptions({}, lot, now);
  assert.equal(same.listingType, "auction");
  assert.equal(same.starting, 2000);
  assert.equal(same.endsAt, now + 86400);
  const bad = parseRelistOptions({ starting_bid: 0 }, lot, now);
  assert.ok(bad.error);
});

test("parseBulkBody validates action, ids and price", () => {
  assert.ok(parseBulkBody({ action: "delete" }).error);
  assert.equal(parseBulkBody({ action: "delete", ids: ["a", "a", "b"] }).ids.length, 2);
  const too = parseBulkBody({ action: "delete", ids: Array.from({ length: BULK_LIMIT + 1 }, (_, i) => String(i)) });
  assert.ok(too.error);
  const set = parseBulkBody({ action: "price", ids: ["x"], price: { mode: "set", amount: 12.5 } });
  assert.equal(set.price.cents, 1250);
  const pct = parseBulkBody({ action: "price", ids: ["x"], percent: 15 });
  assert.equal(pct.price.mode, "percent");
  assert.equal(pct.price.percent, 15);
  assert.ok(parseBulkBody({ action: "price", ids: ["x"], percent: 100 }).error);
});

test("bulk price preview and next price, including a 15% drop", () => {
  const lot = { id: "l1", title: "Vase", current_bid: 2000, starting_bid: 2000 };
  assert.deepEqual(nextBulkPrice(lot, { mode: "set", cents: 1500 }), { oldPrice: 2000, newPrice: 1500 });
  assert.equal(nextBulkPrice(lot, { mode: "percent", percent: 15 }).newPrice, 1700);
  const prev = previewBulkPrices([lot], { mode: "percent", percent: 10 });
  assert.equal(prev[0].new_price, 1800);
  assert.equal(prev[0].dropped, true);
});

test("listings CSV has the required columns and escapes quotes", () => {
  const csv = listingsCsv([
    { id: "abc", title: 'Red "vase", large', current_bid: 2570, status: "active", views: 12, favorite_count: 3, created_at: 1733366400 },
  ], { origin: "https://lot-ly.com" });
  const lines = csv.trim().split("\n");
  assert.equal(lines[0], "title,price,status,views,watchers,created,url");
  assert.ok(lines[1].startsWith('"Red ""vase"", large",25.70,active,12,3,'));
  assert.ok(lines[1].endsWith("https://lot-ly.com/item/abc"));
});

test("R2 image keys match uuid.ext only", () => {
  assert.ok(R2_IMAGE_KEY.test("3d303162-3452-4698-881c-5ed7a389597f.png"));
  assert.ok(!R2_IMAGE_KEY.test("https://images.unsplash.com/photo.jpg"));
});
