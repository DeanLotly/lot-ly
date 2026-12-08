import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import { importOne, importMany, importPublishError, FALLBACK_MESSAGE, fetchListingPage } from "../src/listing-import.js";

const fx = (n) => readFileSync(new URL("./fixtures/import/" + n, import.meta.url), "utf8");
const NOW = 1_800_000_000;

// A tiny valid JPEG header (200x100) padded past the minimum size.
const jpeg = () => {
  const b = new Uint8Array(400);
  b.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x64, 0x00, 0xc8, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01]);
  return b;
};

const setup = () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, ship_from_zip TEXT);
    CREATE TABLE lots (id TEXT PRIMARY KEY, seller_id TEXT NOT NULL, title TEXT NOT NULL, description TEXT, brand TEXT, category TEXT, condition TEXT, size TEXT, color TEXT,
      shipping TEXT, shipping_type TEXT, shipping_cents INTEGER, listing_type TEXT, starting_bid INTEGER NOT NULL, current_bid INTEGER, ends_at INTEGER, original_ends_at INTEGER,
      image_keys TEXT, image_width INTEGER, image_height INTEGER, status TEXT, return_policy TEXT, ship_from_zip TEXT, effective_price_cents INTEGER, created_at INTEGER DEFAULT 0);
    CREATE TABLE rate_limits (key TEXT PRIMARY KEY, window_start INTEGER, count INTEGER);
    CREATE TABLE image_meta (key TEXT PRIMARY KEY, width INTEGER, height INTEGER, created_at INTEGER);
  `);
  raw.exec("ALTER TABLE lots ADD COLUMN import_source TEXT");
  raw.exec(readFileSync(new URL("../migrations/0066_listing_import.sql", import.meta.url), "utf8").replace("ALTER TABLE lots ADD COLUMN import_source TEXT;", ""));
  raw.prepare("INSERT INTO users (id) VALUES ('u1')").run();
  const stored = new Map();
  const env = {
    DB: makeD1(raw),
    IMAGES: {
      async put(k, v) { stored.set(k, v); },
      async delete(k) { stored.delete(k); },
      async get(k) { const v = stored.get(k); return v ? { arrayBuffer: async () => v.buffer, body: null } : null; },
    },
  };
  return { raw, env, stored };
};

const html = (body, status = 200) => new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });
const imgRes = () => new Response(jpeg(), { status: 200, headers: { "content-type": "image/jpeg" } });
const fakeFetch = (pages, log = []) => async (url) => {
  log.push(url);
  const u = new URL(url);
  if (/\.(jpe?g|png)$/.test(u.pathname) || u.hostname.startsWith("i.") || u.hostname.includes("cloudfront") || u.hostname.includes("mercdn")) return imgRes();
  const p = pages[url];
  if (!p) return new Response("nope", { status: 404 });
  return typeof p === "function" ? p() : html(p);
};

const POSH = "https://poshmark.com/listing/Reformation-Balia-Linen-Dress-in-White-664eb85c842dd4cc731601df";

test("import makes a DRAFT with photos copied, labels mapped, and an audit row", async () => {
  const { raw, env, stored } = setup();
  const r = await importOne(env, "u1", POSH, NOW, { fetchImpl: fakeFetch({ [POSH]: fx("poshmark-balia.html") }) });
  assert.equal(r.ok, true);
  assert.equal(r.lot.status, "draft");
  assert.equal(r.lot.title, "Reformation Balia Linen Dress in White");
  assert.equal(r.lot.starting_bid, 17800);
  assert.equal(r.lot.listing_type, "fixed");
  assert.equal(r.lot.category, "fashion");
  assert.equal(r.lot.condition, "new_without_tags");
  assert.equal(r.lot.import_source, "poshmark");
  assert.equal(r.lot.image_keys.split(",").length, 10, "capped at the 10-photo limit");
  assert.equal(stored.size, 10);
  assert.equal(r.lot.image_width, 200);
  assert.deepEqual(r.needs, []);
  const audit = raw.prepare("SELECT * FROM listing_imports").all();
  assert.equal(audit.length, 1);
  assert.equal(audit[0].user_id, "u1");
  assert.equal(audit[0].source_url, POSH);
  assert.ok(audit[0].attested_at);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM lots WHERE status != 'draft'").get().n, 0, "never auto-publishes");
});

test("unsure fields stay blank and are listed in needs", async () => {
  const { env } = setup();
  const u = "https://www.depop.com/products/someone-vintage-jeans-ab12/";
  const r = await importOne(env, "u1", u, NOW, { fetchImpl: fakeFetch({ [u]: fx("depop-gbp.html") }) });
  assert.equal(r.ok, true);
  assert.equal(r.lot.condition, "");
  assert.equal(r.lot.starting_bid, 0, "pound price is not guessed as dollars");
  assert.ok(r.needs.includes("condition") && r.needs.includes("price"));
  assert.ok(r.notes.some((n) => n.includes("GBP")));
});

test("the same link again returns the same draft, not a second one", async () => {
  const { raw, env } = setup();
  const f = fakeFetch({ [POSH]: fx("poshmark-balia.html") });
  const a = await importOne(env, "u1", POSH, NOW, { fetchImpl: f });
  const b = await importOne(env, "u1", POSH + "#frag", NOW + 5, { fetchImpl: f });
  assert.equal(b.duplicate, true);
  assert.equal(b.lot.id, a.lot.id);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM lots").get().n, 1);
});

test("a blocked or unreadable page falls back to the friendly message and creates nothing", async () => {
  const { raw, env } = setup();
  const u = "https://www.etsy.com/listing/1234567890/handmade-mug";
  for (const page of [() => html("blocked", 403), () => html(fx("blocked-challenge.html")), () => { throw new Error("boom"); }, () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } })]) {
    const r = await importOne(env, "u1", u, NOW + Math.random(), { fetchImpl: fakeFetch({ [u]: page }) });
    assert.equal(r.ok, false);
    assert.equal(r.error, FALLBACK_MESSAGE);
    assert.equal(r.fallback, true);
  }
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM lots").get().n, 0);
});

test("links outside the allowlist are never fetched", async () => {
  const { env } = setup();
  const log = [];
  for (const u of ["https://evil.example/listing/x", "http://poshmark.com/listing/x-664eb85c842dd4cc731601df", "https://169.254.169.254/latest/meta-data/", "https://poshmark.com/closet/bob"]) {
    const r = await importOne(env, "u1", u, NOW, { fetchImpl: fakeFetch({}, log) });
    assert.equal(r.ok, false, u);
  }
  assert.equal(log.length, 0);
});

test("a redirect off the allowlist is not followed", async () => {
  const log = [];
  const u = "https://www.ebay.com/itm/123456789012";
  const f = async (url) => { log.push(url); return new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data/" } }); };
  const page = await fetchListingPage(u, f);
  assert.equal(page.error, "redirect");
  assert.deepEqual(log, [u]);
  const f2 = async (url) => { log.push(url); return new Response(null, { status: 302, headers: { location: "https://evil.example/x" } }); };
  assert.equal((await fetchListingPage(u, f2)).error, "redirect");
});

test("a redirect inside the allowlist is followed", async () => {
  const u = "https://www.ebay.com/itm/123456789012";
  const f = async (url) => (url === u ? new Response(null, { status: 301, headers: { location: "/itm/Nike/123456789012" } }) : html(fx("ebay-sneakers.html")));
  const page = await fetchListingPage(u, f);
  assert.ok(page.html.includes("Nike Air Max"));
});

test("photos from hosts outside the allowlist are ignored", async () => {
  const { env, stored } = setup();
  const u = "https://www.mercari.com/us/item/m123456789/";
  const page = fx("mercari-no-structured-data.html").replace(/https:\/\/u-mercari-images\.mercdn\.net/g, "https://evil.example");
  const r = await importOne(env, "u1", u, NOW, { fetchImpl: fakeFetch({ [u]: page }) });
  assert.equal(r.ok, false);
  assert.equal(stored.size, 0);
});

test("a page with something that is not an image as its photo is skipped", async () => {
  const { env } = setup();
  const u = "https://www.mercari.com/us/item/m123456789/";
  const f = async (url) => (url === u ? html(fx("mercari-no-structured-data.html")) : new Response("<html>not an image</html>".padEnd(500, " "), { status: 200 }));
  const r = await importOne(env, "u1", u, NOW, { fetchImpl: f });
  assert.equal(r.ok, false);
  assert.equal(r.fallback, true);
});

test("a prohibited item is refused, not drafted", async () => {
  const { raw, env } = setup();
  const u = "https://www.mercari.com/us/item/m123456789/";
  const page = fx("mercari-no-structured-data.html").replaceAll("Lego Star Wars set 75192 sealed", "Glock 19 handgun with ammunition");
  const r = await importOne(env, "u1", u, NOW, { fetchImpl: fakeFetch({ [u]: page }) });
  assert.equal(r.ok, false);
  assert.equal(r.code, "prohibited");
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM lots").get().n, 0);
});

test("rate limit: 20 imports an hour per user", async () => {
  const { env } = setup();
  const f = fakeFetch({});
  let limited = 0;
  for (let i = 0; i < 23; i++) {
    const r = await importOne(env, "u1", `https://www.etsy.com/listing/${1000000 + i}/mug`, NOW, { fetchImpl: f });
    if (r.code === "rate_limited") limited++;
  }
  assert.equal(limited, 3);
  const other = await importOne(env, "u2", "https://www.etsy.com/listing/999999/mug", NOW, { fetchImpl: f });
  assert.notEqual(other.code, "rate_limited", "another user is not affected");
});

test("bulk: up to 10 links, duplicates in one paste collapse, one bad link does not stop the rest", async () => {
  const { raw, env } = setup();
  const e = "https://www.etsy.com/listing/1234567890/handmade-mug";
  const m = "https://www.mercari.com/us/item/m123456789/";
  const links = [POSH, POSH, m, e, "https://evil.example/x", ...Array.from({ length: 8 }, (_, i) => `https://www.etsy.com/listing/55555555${i}/x`)];
  const out = await importMany(env, "u1", links, NOW, { fetchImpl: fakeFetch({ [POSH]: fx("poshmark-balia.html"), [m]: fx("mercari-no-structured-data.html"), [e]: fx("etsy-ceramic-mug.html") }) });
  assert.equal(out.length, 10, "capped at 10");
  assert.equal(out[0].ok, true);
  assert.equal(out[1].url.includes("mercari"), true, "the repeated link was dropped");
  assert.equal(out.filter((r) => r.ok).length, 3);
  assert.equal(out.find((r) => r.url.includes("evil")).ok, false);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM lots WHERE status = 'draft'").get().n, 3);
});

test("publish guard: an imported draft needs category, condition and price chosen; normal listings are untouched", () => {
  const draft = { import_source: "depop", category: "", condition: "", starting_bid: 0 };
  assert.match(importPublishError(draft), /category/);
  assert.match(importPublishError(draft, { category: "fashion" }), /condition/);
  assert.match(importPublishError(draft, { category: "fashion", condition: "good" }), /price/);
  assert.equal(importPublishError(draft, { category: "fashion", condition: "good", starting_bid: 1500 }), null);
  assert.equal(importPublishError({ import_source: null, category: "", condition: "", starting_bid: 0 }), null);
  assert.equal(importPublishError({ import_source: "ebay", category: "shoes", condition: "good", starting_bid: 5000 }), null);
});
