import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import {
  isBotUa, deviceOf, normalizePath, refDomain, cleanTag, cleanCountry, visitorHash, getDailySalt,
  recordView, rollupTraffic, rollupTrafficDay, weekStart, dayList, buildDailySeries, toWeeks, sumRows,
  buildFunnel, topList, pct, computeTraffic, parseTrafficRange, RAW_RETENTION_DAYS,
} from "../src/traffic.js";

const D = 86400;
const T0 = Date.UTC(2026, 11, 9, 15, 0, 0) / 1000; // Wed 2026-12-09 15:00 UTC
const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

const memory = () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT, is_demo INTEGER DEFAULT 0, deleted_at INTEGER, suspended_at INTEGER, created_at INTEGER);
    CREATE TABLE lots (id TEXT PRIMARY KEY, seller_id TEXT, status TEXT, created_at INTEGER);
    CREATE TABLE orders (id TEXT PRIMARY KEY, lot_id TEXT, buyer_id TEXT, seller_id TEXT, status TEXT, amount INTEGER, fee INTEGER, created_at INTEGER);
    CREATE TABLE sessions (token TEXT, user_id TEXT, ip TEXT, user_agent TEXT, created_at INTEGER);
    CREATE TABLE app_cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER NOT NULL);
  `);
  raw.exec(readFileSync(new URL("../migrations/0062_spotlight.sql", import.meta.url), "utf8"));
  raw.exec(readFileSync(new URL("../migrations/0065_traffic_analytics.sql", import.meta.url), "utf8"));
  return { raw, env: { DB: makeD1(raw) } };
};
const sig = (over = {}) => ({ ip: "203.0.113.7", ua: CHROME, country: "US", dnt: false, qa: false, isExcludedUser: false, ...over });
const view = (env, p, over = {}, body = {}, now = T0) => recordView(env, { p, ...body }, sig(over), now);
const dayStr = (t) => new Date(t * 1000).toISOString().slice(0, 10);

test("bots, devices, paths, referrers and tags are cleaned", () => {
  assert.equal(isBotUa("Mozilla/5.0 (compatible; Googlebot/2.1)"), true);
  assert.equal(isBotUa("Lighthouse Chrome-Lighthouse"), true);
  assert.equal(isBotUa("curl/8.0"), true);
  assert.equal(isBotUa(""), true);
  assert.equal(isBotUa(CHROME), false);
  assert.equal(isBotUa(IPHONE), false);
  assert.equal(deviceOf(IPHONE), "mobile");
  assert.equal(deviceOf(CHROME), "desktop");
  assert.equal(deviceOf("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)"), "tablet");
  assert.equal(normalizePath("/item/abc-123?utm_source=x#top"), "/item/:id");
  assert.equal(normalizePath("/shop/Jane_Doe/"), "/shop/:name");
  assert.equal(normalizePath("/search?q=denim"), "/search");
  assert.equal(normalizePath("/"), "/");
  assert.equal(normalizePath("/account/orders"), null);
  assert.equal(normalizePath("/cart"), null);
  assert.equal(normalizePath("/api/me"), null);
  assert.equal(normalizePath("//evil.com"), null);
  assert.equal(normalizePath("https://x.test/a"), null);
  assert.equal(refDomain("https://www.google.com/search?q=x"), "google.com");
  assert.equal(refDomain("https://l.facebook.com/l.php?u=1"), "l.facebook.com");
  assert.equal(refDomain("https://lot-ly.com/item/1"), null, "same site is not a referrer");
  assert.equal(refDomain("https://www.lot-ly.com/"), null);
  assert.equal(refDomain("not a url"), null);
  assert.equal(refDomain("http://127.0.0.1/"), null);
  assert.equal(cleanTag(" Spring_Sale!! <b> "), "spring_sale b");
  assert.equal(cleanTag(""), null);
  assert.equal(cleanCountry("us"), "US");
  assert.equal(cleanCountry("XX"), null);
  assert.equal(cleanCountry("T1"), null);
});

test("visitor hash changes by day and by person, hides the IP, and the salt is stable within a day", async () => {
  const { raw, env } = memory();
  const s1 = await getDailySalt(env, "2026-12-09");
  assert.equal(await getDailySalt(env, "2026-12-09"), s1);
  const a1 = await visitorHash("203.0.113.7", CHROME, s1);
  assert.equal(a1, await visitorHash("203.0.113.7", CHROME, s1));
  assert.notEqual(a1, await visitorHash("203.0.113.8", CHROME, s1));
  assert.notEqual(a1, await visitorHash("203.0.113.7", IPHONE, s1));
  const s2 = await getDailySalt(env, "2026-12-10");
  assert.notEqual(s1, s2);
  assert.notEqual(a1, await visitorHash("203.0.113.7", CHROME, s2), "same person, next day: different hash");
  assert.equal(a1.length, 24);
  await view(env, "/", {}, { r: "https://www.google.com/" });
  const dump = JSON.stringify(raw.prepare("SELECT * FROM traffic_views").all());
  assert.ok(!dump.includes("203.0.113.7"), "raw IP is never stored");
  assert.ok(!dump.includes("Mozilla"), "user agent is never stored");
});

test("recording skips bots, QA, internal accounts, Do Not Track and private pages; stores the rest", async () => {
  const { raw, env } = memory();
  const count = () => raw.prepare("SELECT COUNT(*) AS n FROM traffic_views").get().n;
  assert.deepEqual((await view(env, "/", { ua: "Googlebot/2.1" })).skip, "bot");
  assert.deepEqual((await view(env, "/", { qa: true })).skip, "qa");
  assert.deepEqual((await view(env, "/", { isExcludedUser: true })).skip, "internal");
  assert.deepEqual((await view(env, "/", { dnt: true })).skip, "dnt");
  assert.deepEqual((await view(env, "/account/orders")).skip, "path");
  assert.equal(count(), 0);
  const ok = await view(env, "/item/abc", { ua: IPHONE, country: "ca" }, { r: "https://www.facebook.com/", us: "Facebook", um: "Social", uc: "Spring" });
  assert.equal(ok.stored, true);
  const row = raw.prepare("SELECT * FROM traffic_views").get();
  assert.equal(row.path, "/item/:id"); assert.equal(row.ref, "facebook.com"); assert.equal(row.utm_source, "facebook");
  assert.equal(row.utm_medium, "social"); assert.equal(row.utm_campaign, "spring"); assert.equal(row.device, "mobile");
  assert.equal(row.country, "CA"); assert.equal(row.day, dayStr(T0));
});

test("per-visitor rate limit stops floods", async () => {
  const { raw, env } = memory();
  let calls = 0;
  const rateAllow = async () => ++calls <= 3;
  const r = [];
  for (let i = 0; i < 5; i++) r.push(await recordView(env, { p: "/" }, sig({ rateAllow }), T0));
  assert.deepEqual(r.map((x) => x.stored), [true, true, true, false, false]);
  assert.equal(r[3].limited, true);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM traffic_views").get().n, 3);
});

test("rollup counts views and distinct visitors per day, top paths, referrers, UTM, devices, countries", async () => {
  const { raw, env } = memory();
  await view(env, "/", {}, { r: "https://www.google.com/" });
  await view(env, "/item/a", {}, { r: "https://www.google.com/" });                  // same visitor, 2nd view
  await view(env, "/item/b", { ip: "198.51.100.2", ua: IPHONE, country: "GB" }, { us: "tiktok", um: "video", uc: "clean-out" });
  await view(env, "/", { ip: "198.51.100.3" }, { r: "https://www.reddit.com/r/x" });
  await rollupTrafficDay(env, dayStr(T0));
  const get = (kind) => raw.prepare("SELECT key, views, visitors FROM traffic_daily WHERE kind = ? ORDER BY views DESC, key").all(kind).map((r) => ({ ...r }));
  assert.deepEqual(get("total"), [{ key: "", views: 4, visitors: 3 }]);
  assert.deepEqual(get("path"), [{ key: "/", views: 2, visitors: 2 }, { key: "/item/:id", views: 2, visitors: 2 }]);
  assert.deepEqual(get("ref"), [{ key: "google.com", views: 2, visitors: 1 }, { key: "reddit.com", views: 1, visitors: 1 }]);
  assert.deepEqual(get("utm"), [{ key: "tiktok / video / clean-out", views: 1, visitors: 1 }]);
  assert.deepEqual(get("device"), [{ key: "desktop", views: 3, visitors: 2 }, { key: "mobile", views: 1, visitors: 1 }]);
  assert.deepEqual(get("country"), [{ key: "US", views: 3, visitors: 2 }, { key: "GB", views: 1, visitors: 1 }]);
  await rollupTrafficDay(env, dayStr(T0)); // idempotent: no double counting
  assert.deepEqual(get("total"), [{ key: "", views: 4, visitors: 3 }]);
});

test("cron rollup keeps raw data for the retention limit, then drops it; rollups and the dashboard survive", async () => {
  const { raw, env } = memory();
  for (let i = 0; i < 12; i++) await view(env, "/", { ip: "10.0.0." + i }, {}, T0 - i * D);
  const r = await rollupTraffic(env, T0);
  assert.equal(r.rolled.length, 12);
  const left = raw.prepare("SELECT COUNT(DISTINCT day) AS n FROM traffic_views").get().n;
  assert.equal(left, RAW_RETENTION_DAYS, "only the retention window of raw days is kept");
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM traffic_daily WHERE kind = 'total'").get().n, 12, "rollups of dropped days stay");
  assert.ok(raw.prepare("SELECT COUNT(*) AS n FROM traffic_salts").get().n <= 12);
  const r2 = await rollupTraffic(env, T0);
  assert.equal(r2.rolled.length, 2, "next run only refreshes today and yesterday");
  // salts: older than yesterday are gone
  await getDailySalt(env, dayStr(T0 - 5 * D));
  await rollupTraffic(env, T0);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM traffic_salts WHERE day < ?").get(dayStr(T0 - D)).n, 0);
});

test("weeks start on Monday and sum days; series are zero-filled", () => {
  assert.equal(weekStart("2026-12-09"), "2026-12-07"); // Wed -> Mon
  assert.equal(weekStart("2026-12-07"), "2026-12-07");
  assert.equal(weekStart("2026-12-13"), "2026-12-07"); // Sun
  assert.equal(weekStart("2026-12-14"), "2026-12-14");
  assert.equal(weekStart("2027-01-01"), "2026-12-28"); // year boundary
  assert.deepEqual(dayList("2026-12-30", "2027-01-02"), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  const days = dayList("2026-12-06", "2026-12-14");
  const series = buildDailySeries(days,
    [{ day: "2026-12-06", visitors: 5, views: 9 }, { day: "2026-12-07", visitors: 2, views: 3 }, { day: "2026-12-99", visitors: 1000 }],
    [{ day: "2026-12-07", signups: 1 }, { day: "2026-12-14", signups: 2 }],
    [{ day: "2026-12-08", orders: 2, gmv: 4000, fees: 340 }]);
  assert.equal(series.length, 9);
  assert.equal(series[1].visitors, 2); assert.equal(series[1].signups, 1); assert.equal(series[3].visitors, 0);
  assert.equal(series[2].gmv, 4000);
  const weeks = toWeeks(series);
  assert.deepEqual(weeks.map((w) => [w.week, w.days]), [["2026-11-30", 1], ["2026-12-07", 7], ["2026-12-14", 1]]);
  assert.equal(weeks[0].visitors, 5);
  assert.equal(weeks[1].visitors, 2); assert.equal(weeks[1].signups, 1); assert.equal(weeks[1].orders, 2); assert.equal(weeks[1].fees, 340);
  assert.equal(weeks[2].signups, 2);
  assert.equal(sumRows(weeks).visitors, sumRows(series).visitors, "weeks add up to the days");
});

test("funnel shares and top lists", () => {
  const f = buildFunnel({ visitors: 1000, signups: 50, listed: 20, sold: 5 });
  assert.deepEqual(f.map((s) => s.value), [1000, 50, 20, 5]);
  assert.deepEqual(f.map((s) => s.of_previous), [null, 5, 40, 25]);
  assert.deepEqual(f.map((s) => s.of_visitors), [null, 5, 2, 0.5]);
  assert.deepEqual(buildFunnel({ visitors: 0, signups: 0, listed: 0, sold: 0 }).map((s) => s.of_previous), [null, 0, 0, 0]);
  assert.equal(pct(1, 3), 33.3);
  const top = topList([{ key: "a", views: 2, visitors: 1 }, { key: "b", views: 5, visitors: 2 }, { key: "a", views: 4, visitors: 3 }, { key: "c", views: 1, visitors: 1 }], 2);
  assert.deepEqual(top, [{ key: "a", views: 6, visitors: 4 }, { key: "b", views: 5, visitors: 2 }]);
  assert.equal(parseTrafficRange("7"), 7); assert.equal(parseTrafficRange("11"), 30); assert.equal(parseTrafficRange(undefined), 30);
});

test("dashboard joins traffic with sign-ups, listings, orders, funnel and Spotlight; leaves out demo and QA", async () => {
  const { raw, env } = memory();
  const at = (daysAgo) => T0 - daysAgo * D;
  const u = (id, email, created, demo = 0, invitedBy = null) => raw.prepare("INSERT INTO users (id, email, is_demo, created_at, invited_by) VALUES (?, ?, ?, ?, ?)").run(id, email, demo, created, invitedBy);
  u("s1", "s1@x.test", at(1)); u("s2", "s2@x.test", at(2), 0, "s1"); u("s3", "s3@x.test", at(3));
  u("demo", "demo@x.test", at(1), 1); u("qa", "qa-e2e-1@lot-ly.test", at(1));
  u("old", "old@x.test", at(60));
  const lot = (id, seller, created, status = "active") => raw.prepare("INSERT INTO lots (id, seller_id, status, created_at) VALUES (?, ?, ?, ?)").run(id, seller, status, created);
  lot("l1", "s1", at(1)); lot("l2", "s1", at(1)); lot("l3", "s2", at(2)); lot("l4", "s3", at(3), "draft"); lot("ld", "demo", at(1)); lot("seed-x", "old", at(1));
  const order = (id, lotId, buyer, seller, status, amt, created) => raw.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, status, amount, fee, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(id, lotId, buyer, seller, status, amt, Math.round(amt * 0.05) + 70, created);
  order("o1", "l1", "s3", "s1", "confirmed", 2000, at(1));
  order("o2", "l3", "s1", "s2", "shipped", 1000, at(1));
  order("o3", "l2", "s3", "s1", "awaiting_payment", 9999, at(1));   // not placed yet
  order("o4", "l2", "s3", "s1", "refunded", 9999, at(1));            // refunded
  order("o5", "ld", "s3", "demo", "confirmed", 5000, at(1));         // demo seller
  order("o6", "l1", "qa", "s1", "confirmed", 7000, at(1));           // QA buyer
  // Spotlight: s1 earned the milestone; s2 (invited by s1) earned and s1 got a bonus; one credit used
  const led = (user, kind, ref, delta, created) => raw.prepare("INSERT INTO spotlight_ledger (user_id, kind, ref, delta, created_at) VALUES (?, ?, ?, ?, ?)").run(user, kind, ref, delta, created);
  led("s1", "earned", "milestone", 3, at(1)); led("s2", "earned", "milestone", 3, at(1)); led("s1", "invite_bonus", "s2", 1, at(1)); led("s1", "used", "sp1", -1, at(1));
  led("demo", "earned", "milestone", 3, at(1));
  // traffic rollups
  for (const [d, views, visitors] of [[0, 10, 6], [1, 20, 12], [2, 8, 5], [40, 100, 50]]) {
    raw.prepare("INSERT INTO traffic_daily (day, kind, key, views, visitors) VALUES (?, 'total', '', ?, ?)").run(dayStr(at(d)), views, visitors);
  }
  raw.prepare("INSERT INTO traffic_daily VALUES (?, 'path', '/', 7, 4), (?, 'ref', 'google.com', 5, 3), (?, 'ref', 'google.com', 2, 2), (?, 'utm', 'tiktok / video / x', 3, 3)").run(dayStr(at(1)), dayStr(at(1)), dayStr(at(0)), dayStr(at(0)));
  const d7 = await computeTraffic(env, { now: T0, range: 7 });
  assert.equal(d7.range, 7); assert.equal(d7.tracking_started, true);
  assert.equal(d7.totals.visitors, 23); assert.equal(d7.totals.views, 38);
  assert.equal(d7.totals.signups, 3, "s1, s2, s3 only; demo and QA are left out");
  assert.equal(d7.totals.listings, 3, "draft, demo and seed listings are left out");
  assert.equal(d7.totals.orders, 2); assert.equal(d7.totals.gmv, 3000); assert.equal(d7.totals.fees, 100 + 70 + 50 + 70);
  assert.equal(d7.daily.length, 30); assert.equal(d7.daily.at(-1).day, dayStr(T0));
  assert.equal(d7.daily.at(-2).visitors, 12); assert.equal(d7.daily.at(-2).orders, 2);
  assert.equal(d7.weekly.length <= 12, true);
  assert.equal(sumRows(d7.weekly.filter((w) => w.week >= weekStart(dayStr(at(29))))).views >= 38, true);
  assert.deepEqual(d7.funnel.map((s) => s.value), [23, 3, 2, 2]);
  assert.deepEqual(d7.top.referrers, [{ key: "google.com", views: 7, visitors: 5 }]);
  assert.deepEqual(d7.top.utm, [{ key: "tiktok / video / x", views: 3, visitors: 3 }]);
  assert.deepEqual(d7.top.pages, [{ key: "/", views: 7, visitors: 4 }]);
  assert.equal(d7.spotlight.earned, 7); assert.equal(d7.spotlight.used, 1); assert.equal(d7.spotlight.balance, 6);
  assert.equal(d7.spotlight.milestones, 2); assert.equal(d7.spotlight.invite_signups, 1); assert.equal(d7.spotlight.invites_converted, 1);
  assert.equal(d7.spotlight.daily.reduce((n, r) => n + r.earned, 0), 7);
  const d30 = await computeTraffic(env, { now: T0, range: 30 });
  assert.equal(d30.totals.visitors, 23, "the 40-day-old day is outside 30 days");
  const d90 = await computeTraffic(env, { now: T0, range: 90 });
  assert.equal(d90.totals.visitors, 73);
  assert.equal(d90.prev_totals.visitors, 0);
  assert.equal(d90.totals.signups, 4, "the 60-day-old member now counts");
});

test("an empty database gives a calm empty dashboard", async () => {
  const { env } = memory();
  const d = await computeTraffic(env, { now: T0, range: 30 });
  assert.equal(d.tracking_started, false);
  assert.equal(d.totals.visitors, 0);
  assert.deepEqual(d.funnel.map((s) => s.value), [0, 0, 0, 0]);
  assert.equal(d.daily.length, 30);
});
