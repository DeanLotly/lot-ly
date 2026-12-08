import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseImportUrl, allowedFetchUrl, isUnsafeHost, parseListingHtml, mapCondition, mapCategory, mapSize, priceToCents, upsizeImage, IMPORT_SITES,
} from "../src/listing-import-parse.js";

const fx = (n) => readFileSync(new URL("./fixtures/import/" + n, import.meta.url), "utf8");

test("link check: allowed sites, one listing page each", () => {
  const ok = [
    ["https://poshmark.com/listing/Some-Dress-664eb85c842dd4cc731601df", "poshmark"],
    ["https://www.poshmark.com/listing/Some-Dress-664eb85c842dd4cc731601df?x=1#top", "poshmark"],
    ["https://www.mercari.com/us/item/m12345678901/", "mercari"],
    ["https://www.depop.com/products/someone-vintage-jeans-ab12/", "depop"],
    ["https://www.ebay.com/itm/123456789012", "ebay"],
    ["https://www.ebay.com/itm/Nike-Air-Max/123456789012?hash=item1", "ebay"],
    ["https://www.etsy.com/listing/1234567890/handmade-mug", "etsy"],
    ["https://www.etsy.com/uk/listing/1234567890/handmade-mug", "etsy"],
    ["https://www.vinted.com/items/1234567890-boots", "vinted"],
  ];
  for (const [u, id] of ok) {
    const r = parseImportUrl(u);
    assert.equal(r.ok, true, u);
    assert.equal(r.site.id, id);
    assert.ok(!r.url.includes("#"));
  }
  assert.equal(IMPORT_SITES.length, 6);
});

test("link check: everything else is refused", () => {
  const bad = [
    ["http://poshmark.com/listing/x-664eb85c842dd4cc731601df", "not_https"],
    ["https://evilposhmark.com/listing/x-664eb85c842dd4cc731601df", "site_not_supported"],
    ["https://poshmark.com.evil.example/listing/x-664eb85c842dd4cc731601df", "site_not_supported"],
    ["https://evil.example/?u=https://poshmark.com/listing/x", "site_not_supported"],
    ["https://user:pw@poshmark.com/listing/x-664eb85c842dd4cc731601df", "bad_url"],
    ["https://poshmark.com:8443/listing/x-664eb85c842dd4cc731601df", "bad_url"],
    ["https://127.0.0.1/listing/x", "bad_url"],
    ["https://169.254.169.254/latest/meta-data", "bad_url"],
    ["https://[::1]/listing/x", "bad_url"],
    ["https://localhost/listing/x", "bad_url"],
    ["https://2130706433/listing/x", "bad_url"],
    ["https://poshmark.com/closet/someone", "not_a_listing"],
    ["https://www.etsy.com/shop/BlueKiln", "not_a_listing"],
    ["https://www.ebay.com/sch/i.html?_nkw=nike", "not_a_listing"],
    ["ftp://poshmark.com/listing/x", "bad_url"],
    ["javascript:alert(1)", "bad_url"],
    ["", "empty"],
    ["not a url", "bad_url"],
  ];
  for (const [u, code] of bad) {
    const r = parseImportUrl(u);
    assert.equal(r.ok, undefined, u);
    assert.equal(r.code, code, u);
    assert.ok(r.error);
  }
});

test("unsafe hosts: IP literals, internal names", () => {
  for (const h of ["127.0.0.1", "10.0.0.5", "192.168.1.1", "169.254.169.254", "0x7f000001", "2130706433", "[::1]", "::1", "localhost", "intranet", "db.internal", "printer.local", "a b.com"]) {
    assert.equal(isUnsafeHost(h), true, h);
  }
  for (const h of ["poshmark.com", "i.ebayimg.com", "di2ponv0v5otw.cloudfront.net"]) assert.equal(isUnsafeHost(h), false, h);
});

test("redirect and photo hosts are checked with the same guard", () => {
  assert.ok(allowedFetchUrl("https://www.ebay.com/itm/1234567890123", "page"));
  assert.equal(allowedFetchUrl("https://www.ebay.com.evil.example/x", "page"), null);
  assert.equal(allowedFetchUrl("http://www.ebay.com/itm/1", "page"), null);
  assert.equal(allowedFetchUrl("https://169.254.169.254/x", "page"), null);
  assert.equal(allowedFetchUrl("https://i.ebayimg.com/images/g/a/s-l500.jpg", "page"), null, "photo hosts are not page hosts");
  assert.ok(allowedFetchUrl("https://i.ebayimg.com/images/g/a/s-l500.jpg", "image"));
  assert.ok(allowedFetchUrl("https://di2ponv0v5otw.cloudfront.net/posts/a.jpg", "image"));
  assert.equal(allowedFetchUrl("https://evil.example/a.jpg", "image"), null);
  assert.equal(allowedFetchUrl("https://10.0.0.1/a.jpg", "image"), null);
});

test("Poshmark (real page, trimmed): title, price, brand, all photos, condition and category left for the seller when unsure", () => {
  const url = "https://poshmark.com/listing/Reformation-Balia-Linen-Dress-in-White-664eb85c842dd4cc731601df";
  const r = parseListingHtml(fx("poshmark-balia.html"), { siteId: "poshmark", url });
  assert.equal(r.title, "Reformation Balia Linen Dress in White");
  assert.equal(r.price_cents, 17800);
  assert.equal(r.brand, "Reformation");
  assert.equal(r.color, "White");
  assert.equal(r.category, "fashion"); // "Women<Dresses<Midi" + title
  assert.equal(r.condition, "new_without_tags"); // description opens with "NWOT"
  assert.equal(r.images.length, 11);
  assert.ok(r.images.every((u) => u.startsWith("https://di2ponv0v5otw.cloudfront.net/posts/2024/05/22/664eb85c842dd4cc731601df/l_")));
  assert.ok(r.description.startsWith("NWOT"));
  assert.ok(r.description.includes("size & fit guide"), "entities decoded");
  assert.ok(!r.description.includes("&amp;"));
  assert.equal(r.size, "", "multi-size listing: size left blank");
});

test("Etsy: JSON-LD Product, photo list, bigger photo asked for, NewCondition is not guessed", () => {
  const r = parseListingHtml(fx("etsy-ceramic-mug.html"), { siteId: "etsy", url: "https://www.etsy.com/listing/1/x" });
  assert.equal(r.title, "Handmade ceramic mug, speckled blue glaze, 12 oz");
  assert.equal(r.price_cents, 2800);
  assert.equal(r.brand, "BlueKiln Studio");
  assert.equal(r.color, "Blue");
  assert.equal(r.condition, "", "plain NewCondition could mean with or without tags: seller picks");
  assert.equal(r.images.length, 3);
  assert.ok(r.description.includes("Dishwasher & microwave safe"));
  assert.match(upsizeImage("https://i.etsystatic.com/12345/r/il/abc123/111/il_340x270.111_abcd.jpg"), /il_1140xN\.111_abcd\.jpg$/);
});

test("eBay: Used condition is not mapped, category from the title, size mapped, price from JSON-LD", () => {
  const r = parseListingHtml(fx("ebay-sneakers.html"), { siteId: "ebay", url: "https://www.ebay.com/itm/123456789012" });
  assert.equal(r.title, "Nike Air Max 90 Men's Sneakers Size 10 White Used");
  assert.equal(r.price_cents, 6499);
  assert.equal(r.brand, "Nike");
  assert.equal(r.category, "shoes");
  assert.equal(r.size, "US 10");
  assert.equal(r.condition, "very_good", "description says Excellent condition");
  assert.equal(r.images.length, 1, "the same photo at two sizes counts once");
});

test("Mercari: no structured data, Open Graph only", () => {
  const r = parseListingHtml(fx("mercari-no-structured-data.html"), { siteId: "mercari", url: "https://www.mercari.com/us/item/m1/" });
  assert.equal(r.title, "Lego Star Wars set 75192 sealed");
  assert.equal(r.price_cents, 44900);
  assert.equal(r.condition, "new_without_tags");
  assert.equal(r.category, "toys");
  assert.equal(r.images.length, 2);
  assert.equal(r.brand, "");
});

test("Depop: a price in pounds is not treated as dollars", () => {
  const r = parseListingHtml(fx("depop-gbp.html"), { siteId: "depop", url: "https://www.depop.com/products/x/" });
  assert.equal(r.price_cents, null);
  assert.equal(r.price_other_currency, "GBP");
  assert.equal(r.title, "Vintage Levi's 501 jeans W30");
  assert.ok(r.description.includes("Levi's"));
});

test("Vinted: @graph with a breadcrumb list and an offers array", () => {
  const r = parseListingHtml(fx("vinted-graph.html"), { siteId: "vinted", url: "https://www.vinted.com/items/1-x" });
  assert.equal(r.title, "Kids rain boots size 10");
  assert.equal(r.price_cents, 1200);
  assert.equal(r.brand, "Hunter");
  assert.equal(r.condition, "", "UsedCondition alone is not enough");
  assert.equal(r.category, "", "kids boots: toys and shoes tie, so the seller chooses");
  assert.equal(r.images.length, 2, "item photos only: another item's photo on the page is not copied");
  assert.ok(r.images[1].includes("02_def") && r.images[1].includes("&t=1"));
});

test("a bot-check page gives nothing to import", () => {
  const r = parseListingHtml(fx("blocked-challenge.html"), { siteId: "etsy", url: "https://www.etsy.com/listing/1/x" });
  assert.equal(r.images.length, 0);
  assert.equal(r.price_cents, null);
});

test("label mapping only when confident", () => {
  assert.equal(mapCondition({ text: "Brand new with tags, never worn" }), "new_with_tags");
  assert.equal(mapCondition({ text: "NWT size M" }), "new_with_tags");
  assert.equal(mapCondition({ text: "like new, worn once" }), "very_good");
  assert.equal(mapCondition({ schemaCondition: "https://schema.org/UsedCondition", text: "" }), "");
  assert.equal(mapCondition({ schemaCondition: "https://schema.org/DamagedCondition", text: "" }), "satisfactory");
  assert.equal(mapCondition({ text: "" }), "");
  assert.equal(mapCategory({ title: "Gold ring" }), "");
  assert.equal(mapCategory({ title: "Baby doll stroller" }), "toys");
  assert.equal(mapCategory({ title: "Leather watch strap dress shoes" }), "", "two close candidates: seller chooses");
  assert.equal(mapSize("M"), "M");
  assert.equal(mapSize("size 8"), "US 8");
  assert.equal(mapSize("Various"), "");
  assert.equal(mapSize("W30 L32"), "");
});

test("price reading", () => {
  assert.equal(priceToCents("$1,299.00"), 129900);
  assert.equal(priceToCents("178.0"), 17800);
  assert.equal(priceToCents(12), 1200);
  assert.equal(priceToCents(0), null);
  assert.equal(priceToCents("free"), null);
  assert.equal(priceToCents("9999999"), null);
});
