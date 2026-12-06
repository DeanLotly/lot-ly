import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { offerSuggestions, checkOffer, offerBuyerFee, acceptsOffers } from "../../shared/offers.js";

test("suggested offers are about 10, 15 and 20 percent off, tidy, under the price and never below the seller's minimum", () => {
  assert.deepEqual(offerSuggestions(8000, 0).map((x) => x.cents), [7200, 6800, 6400]);
  assert.deepEqual(offerSuggestions(8000, 0).map((x) => x.percent), [10, 15, 20]);
  assert.deepEqual(offerSuggestions(2500, 0).map((x) => x.cents), [2250, 2150, 2000]);
  // A minimum squeezes the deeper suggestions up to one "lowest" amount, shown once.
  assert.deepEqual(offerSuggestions(8000, 7000).map((x) => x.cents), [7200, 7000]);
  // A tiny price can't make three different offers; none is ever at or above the price or under $1.
  for (const price of [150, 300, 999, 1000, 4999, 5000, 123456]) {
    const s = offerSuggestions(price, 0);
    assert.equal(new Set(s.map((x) => x.cents)).size, s.length, "no duplicates at " + price);
    for (const x of s) assert.ok(x.cents < price && x.cents >= 100, `${x.cents} for ${price}`);
  }
  assert.deepEqual(offerSuggestions(100, 0), []);
});

test("typed offers are checked in plain words", () => {
  assert.equal(checkOffer("66.50", 8000, 5500).cents, 6650);
  assert.equal(checkOffer("$66", 8000, 0).cents, 6600);
  assert.match(checkOffer("", 8000, 0).error, /Enter/);
  assert.match(checkOffer("abc", 8000, 0).error, /dollars and cents/);
  assert.match(checkOffer("0.50", 8000, 0).error, /start at \$1/);
  assert.match(checkOffer("40", 8000, 5500).error, /won't take less than \$55\.00/);
  assert.match(checkOffer("80", 8000, 0).error, /full price/);
  assert.match(checkOffer("90", 8000, 0).error, /full price/);
});

test("the fee line uses the checkout rule (5% + $0.70)", () => {
  assert.equal(offerBuyerFee(6650), 403);
  assert.equal(offerBuyerFee(10000), 570);
});

test("only real, available fixed-price listings welcome offers", () => {
  const base = { listing_type: "fixed", status: "active" };
  assert.equal(acceptsOffers(base), true);
  assert.equal(acceptsOffers({ ...base, listing_type: "auction" }), false);
  assert.equal(acceptsOffers({ ...base, seller_is_demo: 1 }), false);
  assert.equal(acceptsOffers({ ...base, seller_away: 1 }), false);
  assert.equal(acceptsOffers({ ...base, reserved: true }), false);
  assert.equal(acceptsOffers({ ...base, status: "sold" }), false);
  assert.equal(acceptsOffers(null), false);
});

test("migration 0048 indexes only pending offers by buyer, and the Inbox badge query counts what waits on the member", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE lots (id TEXT PRIMARY KEY, seller_id TEXT, status TEXT)");
  db.exec("CREATE TABLE offers (id TEXT PRIMARY KEY, lot_id TEXT, buyer_id TEXT, status TEXT, from_role TEXT NOT NULL DEFAULT 'buyer')");
  db.exec(readFileSync(new URL("../migrations/0048_offers_pending_buyer_index.sql", import.meta.url), "utf8"));
  db.exec("INSERT INTO lots VALUES ('l1','sam','active'),('l2','sam','sold'),('l3','bea','active')");
  db.exec(`INSERT INTO offers VALUES
    ('o1','l1','bea','pending','buyer'),   -- waits on Sam (seller)
    ('o2','l2','bea','pending','buyer'),   -- listing sold: not counted
    ('o3','l3','sam','pending','seller'),  -- Bea countered Sam: waits on Sam (buyer)
    ('o4','l3','cy','pending','buyer'),    -- waits on Bea
    ('o5','l1','cy','declined','buyer'),
    ('o6','l1','sam','pending','buyer')`); // Sam's own pending offer on his own lot never happens, but would count for Sam only as seller
  const seller = (u) => db.prepare("SELECT COUNT(*) AS n FROM lots l JOIN offers o ON o.lot_id = l.id WHERE l.seller_id = ? AND l.status = 'active' AND o.status = 'pending' AND o.from_role = 'buyer'").get(u).n;
  const buyer = (u) => db.prepare("SELECT COUNT(*) AS n FROM offers WHERE buyer_id = ? AND status = 'pending' AND from_role = 'seller'").get(u).n;
  assert.equal(seller("sam") + buyer("sam"), 3);
  assert.equal(seller("bea") + buyer("bea"), 1);
  assert.equal(seller("cy") + buyer("cy"), 0);
  const plan = db.prepare("EXPLAIN QUERY PLAN SELECT COUNT(*) FROM offers WHERE buyer_id = ? AND status = 'pending' AND from_role = 'seller'").all("x").map((r) => r.detail).join(" ");
  assert.match(plan, /idx_offers_pending_buyer/);
});
