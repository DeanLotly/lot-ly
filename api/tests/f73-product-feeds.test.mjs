// Product feeds: Google Merchant Center (XML), Pinterest and Meta (CSV). Mapping, exclusions, formats.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import {
  mapFeedItem, loadFeedItems, FEED_SELECT, googleFeedXml, csvFeed, feedCondition, inferGender, inferAgeGroup, handleProductFeedRoutes,
} from "../src/product-feeds.js";
import { productJsonLd, offerAvailability } from "../../shared/seo.js";

const base = {
  id: "lot-1", seller_id: "seller-1", title: "Red ribbed button cardigan, women's S", description: "Soft red cardigan, lightly worn.",
  brand: "Madewell", category: "fashion", condition: "very_good", size: "S", color: "Red", listing_type: "fixed",
  current_bid: 2400, effective_price_cents: 2400, status: "active", image_keys: "a.jpg,b.jpg", shipping_type: "flat",
  shipping_cents: 599, review_state: null, seller_name: "Mira", seller_username: "mira", seller_is_demo: 0, seller_is_qa: 0,
};

test("maps a listing to feed fields with canonical link, originals, condition and apparel attributes", () => {
  const it = mapFeedItem(base);
  assert.equal(it.id, "lot-1");
  assert.equal(it.link, "https://lot-ly.com/item/lot-1-red-ribbed-button-cardigan-women-s-s");
  assert.equal(it.image_link, "https://img.lot-ly.com/a.jpg");
  assert.deepEqual(it.additional_image_link, ["https://img.lot-ly.com/b.jpg"]);
  assert.equal(it.price, "24.00 USD");
  assert.equal(it.sale_price, "");
  assert.equal(it.condition, "used");
  assert.equal(it.google_product_category, "166");
  assert.equal(it.product_type, "Fashion");
  assert.equal(it.gender, "female");
  assert.equal(it.age_group, "adult");
  assert.equal(it.identifier_exists, "");
  assert.equal(it.shipping_cents, 599);
});

test("condition mapping: new with/without tags -> new, everything else -> used", () => {
  assert.equal(feedCondition("new_with_tags"), "new");
  assert.equal(feedCondition("new_without_tags"), "new");
  assert.equal(feedCondition("New"), "new");
  assert.equal(feedCondition("good"), "used");
  assert.equal(feedCondition("fair"), "used");
  assert.equal(feedCondition(null), "used");
});

test("no brand -> identifier_exists=no; shop sale -> price is list, sale_price is the sale", () => {
  const it = mapFeedItem({ ...base, brand: "", on_sale: true, sale_price: 1800 });
  assert.equal(it.identifier_exists, "no");
  assert.equal(it.price, "24.00 USD");
  assert.equal(it.sale_price, "18.00 USD");
});

test("excludes sold, auctions, demo/sample, QA, held in review, pickup-only and photo-less listings", () => {
  assert.equal(mapFeedItem({ ...base, status: "sold" }), null);
  assert.equal(mapFeedItem({ ...base, status: "hidden" }), null);
  assert.equal(mapFeedItem({ ...base, listing_type: "auction" }), null);
  assert.equal(mapFeedItem({ ...base, seller_is_demo: 1 }), null);
  assert.equal(mapFeedItem({ ...base, seller_is_qa: 5 }), null);
  assert.equal(mapFeedItem({ ...base, review_state: "held" }), null);
  assert.equal(mapFeedItem({ ...base, shipping_type: "pickup" }), null);
  assert.equal(mapFeedItem({ ...base, image_keys: "" }), null);
  assert.equal(mapFeedItem({ ...base, current_bid: 0, effective_price_cents: 0 }), null);
});

test("gender and age group only from clear words", () => {
  assert.equal(inferGender("Black leather motorcycle jacket, men's 40"), "male");
  assert.equal(inferGender("Light-wash denim trucker jacket, women's M"), "female");
  assert.equal(inferGender("Red midi dress"), "");
  assert.equal(inferAgeGroup("Kids winter coat", ""), "kids");
  assert.equal(inferAgeGroup("Baby shoes", ""), "infant");
});

test("Google XML is well formed RSS 2.0 with the g: namespace and escapes text", () => {
  const it = mapFeedItem({ ...base, title: 'Coat & "scarf" <set>', description: "Line1\nLine2 \u0007 end" });
  const xml = googleFeedXml([it]);
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<rss version="2.0" xmlns:g="http:\/\/base.google.com\/ns\/1.0">/);
  assert.match(xml, /<title>Coat &amp; &quot;scarf&quot; &lt;set&gt;<\/title>/);
  assert.doesNotMatch(xml, /\u0007/);
  assert.match(xml, /<g:shipping><g:country>US<\/g:country><g:service>Standard<\/g:service><g:price>5.99 USD<\/g:price><\/g:shipping>/);
  // Tag balance check without an XML library: every opened element is closed in order.
  const stack = [];
  for (const m of xml.matchAll(/<(\/?)([A-Za-z:][\w:.-]*)[^>]*?(\/?)>/g)) {
    if (m[0].startsWith("<?")) continue;
    if (m[3] === "/") continue;
    if (m[1] === "/") assert.equal(stack.pop(), m[2]);
    else stack.push(m[2]);
  }
  assert.deepEqual(stack, []);
});

test("CSV feeds use Pinterest/Meta availability 'in stock' and quote commas", () => {
  const it = mapFeedItem({ ...base, title: "Boots, brown" });
  const csv = csvFeed([it]);
  const [head, row] = csv.trim().split("\r\n");
  assert.ok(head.startsWith("id,title,description,link,image_link,additional_image_link,availability,price"));
  assert.match(row, /"Boots, brown"/);
  assert.match(row, /,in stock,24\.00 USD,/);
});

function db() {
  const d = new DatabaseSync(":memory:");
  d.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, username TEXT, is_demo INTEGER DEFAULT 0, is_qa INTEGER DEFAULT 0,
      deleted_at INTEGER, suspended_at INTEGER, vacation_mode INTEGER DEFAULT 0, vacation_hide INTEGER DEFAULT 0, vacation_until INTEGER);
    CREATE TABLE lots (id TEXT PRIMARY KEY, seller_id TEXT, title TEXT, description TEXT, brand TEXT, category TEXT, condition TEXT,
      size TEXT, color TEXT, gender TEXT, age_group TEXT, listing_type TEXT DEFAULT 'fixed', current_bid INTEGER, effective_price_cents INTEGER, status TEXT,
      image_keys TEXT, shipping_type TEXT, shipping_cents INTEGER DEFAULT 0, review_state TEXT);
    CREATE TABLE moderation_flags (id TEXT PRIMARY KEY, subject_type TEXT, subject_id TEXT, status TEXT);
    CREATE TABLE reservations (id TEXT PRIMARY KEY, lot_id TEXT, status TEXT, scope TEXT DEFAULT 'item', quantity INTEGER DEFAULT 1, expires_at INTEGER);
    CREATE TABLE shop_sales (id TEXT PRIMARY KEY, seller_id TEXT, percent INTEGER, min_price_cents INTEGER, starts_at INTEGER, ends_at INTEGER, ended_at INTEGER);
    INSERT INTO users (id, name, username) VALUES ('s1', 'Real Seller', 'real');
    INSERT INTO users (id, name, username, is_demo) VALUES ('demo', 'Demo', 'demo', 1);
    INSERT INTO users (id, name, username, is_qa) VALUES ('qa', 'QA', 'qa', 123);
    INSERT INTO users (id, name, username, suspended_at) VALUES ('susp', 'Suspended', 'susp', 1);
  `);
  // The feed query is the source of truth for which columns exist. Any column it reads that this hand-made table lacks is added,
  // so a new feed field (another worker's change, say) can never turn this test red with "no such column".
  for (const [alias, table] of [["l", "lots"], ["u", "users"]]) {
    const have = new Set(d.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    for (const m of FEED_SELECT.matchAll(new RegExp(`\\b${alias}\\.(\\w+)`, "g"))) if (!have.has(m[1])) { d.exec(`ALTER TABLE ${table} ADD COLUMN ${m[1]}`); have.add(m[1]); }
  }
  const ins = d.prepare(`INSERT INTO lots (id, seller_id, title, description, brand, category, condition, listing_type, current_bid, status, image_keys, shipping_type)
    VALUES (?, ?, ?, 'desc', 'Brand', 'home', 'good', ?, 1500, ?, 'x.jpg', ?)`);
  ins.run("ok-1", "s1", "Real lamp", "fixed", "active", "flat");
  ins.run("ok-2", "s1", "Real bowl", "fixed", "active", "free");
  ins.run("sold-1", "s1", "Sold thing", "fixed", "sold", "flat");
  ins.run("auc-1", "s1", "Auction thing", "auction", "active", "flat");
  ins.run("demo-1", "demo", "Sample lamp", "fixed", "active", "flat");
  ins.run("qa-1", "qa", "QA lamp", "fixed", "active", "flat");
  ins.run("susp-1", "susp", "Suspended seller lamp", "fixed", "active", "flat");
  ins.run("held-1", "s1", "Held lamp", "fixed", "active", "flat");
  ins.run("flag-1", "s1", "Flagged lamp", "fixed", "active", "flat");
  ins.run("res-1", "s1", "Reserved lamp", "fixed", "active", "flat");
  ins.run("pick-1", "s1", "Pickup sofa", "fixed", "active", "pickup");
  d.exec(`UPDATE lots SET review_state = 'held', status = 'hidden' WHERE id = 'held-1';
    INSERT INTO moderation_flags VALUES ('f1', 'lot', 'flag-1', 'open');
    INSERT INTO reservations (id, lot_id, status, scope, expires_at) VALUES ('r1', 'res-1', 'active', 'item', ${Math.floor(Date.now() / 1000) + 3600});`);
  return { DB: makeD1(d) };
}

test("SQL picks only active, fixed-price, real-seller, unflagged, unreserved, shippable listings", async () => {
  const env = db();
  const r = await loadFeedItems(env, {});
  assert.deepEqual(r.items.map((i) => i.id).sort(), ["ok-1", "ok-2"]);
  assert.equal(r.pages, 1);
});

test("route serves google xml and pinterest/meta csv, 404 past the last page", async () => {
  const env = db();
  const call = (p) => handleProductFeedRoutes({ path: p.split("?")[0], request: new Request("https://lot-ly.com" + p), url: new URL("https://lot-ly.com" + p), env });
  const g = await call("/api/feeds/google.xml");
  assert.equal(g.status, 200);
  assert.match(g.headers.get("content-type"), /application\/xml/);
  assert.equal(g.headers.get("x-lotly-feed-items"), "2");
  const gx = await g.text();
  assert.match(gx, /<g:id>ok-1<\/g:id>/);
  assert.doesNotMatch(gx, /demo-1|qa-1/);
  const p = await call("/api/feeds/pinterest.csv");
  assert.match(p.headers.get("content-type"), /text\/csv/);
  assert.match(await p.text(), /in stock/);
  const f = await call("/api/feeds/facebook.csv");
  assert.equal(f.status, 200);
  assert.equal((await call("/api/feeds/google.xml?page=2")).status, 404);
  assert.equal(await call("/api/lots"), null);
});

test("Product JSON-LD: seller, image gallery, held item is OutOfStock, sold is SoldOut", () => {
  const ld = productJsonLd({ ...base, image_keys: undefined }, { url: "https://lot-ly.com/item/lot-1-x", image: "https://img.lot-ly.com/a.jpg", images: ["https://img.lot-ly.com/a.jpg", "https://img.lot-ly.com/b.jpg"] });
  assert.equal(ld.offers.seller.name, "Mira");
  assert.equal(ld.offers.seller.url, "https://lot-ly.com/shop/mira");
  assert.deepEqual(ld.image, ["https://img.lot-ly.com/a.jpg", "https://img.lot-ly.com/b.jpg"]);
  assert.equal(ld.offers.availability, "https://schema.org/InStock");
  assert.equal(offerAvailability({ status: "active", held_units: 1 }), "https://schema.org/OutOfStock");
  assert.equal(offerAvailability({ status: "sold" }), "https://schema.org/SoldOut");
});
