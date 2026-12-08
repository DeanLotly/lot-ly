// Private, cookie-free traffic analytics for the admin "Analytics" tab.
// - A tiny first-party beacon posts one page view: path, referrer, UTM tags. Device and country come from the request.
// - The visitor is a daily-rotating hash: SHA-256(IP + browser + that day's random salt). The IP is never stored.
//   Each day's salt is deleted after two days, so old hashes can't be recomputed or linked across days.
// - Bots, QA robots, and demo/QA accounts are skipped. "Do Not Track" and Global Privacy Control are respected.
// - Raw views are kept 8 days. The cron rolls them into traffic_daily (kept 400 days) before they are dropped.
// - The admin dashboard joins those rollups with sign-ups, listings, and orders from the existing tables.

import { dayKey, excludedUserSql, excludedLotSql, startOfUtcDay } from "./analytics.js";
import { isQaRequest } from "./abuse.js";

export const RAW_RETENTION_DAYS = 8;
export const ROLLUP_RETENTION_DAYS = 400;
export const SALT_KEEP_DAYS = 2; // today and yesterday
export const TOP_PER_DAY = 50;
export const VIEW_RATE_LIMIT = 240; // views per visitor hash per hour
export const BODY_MAX = 1500;
export const CACHE_TTL_SEC = 60;
export const RANGES = [7, 30, 90];

const DAY = 86400;
const PLACED_OK = "o.status NOT IN ('awaiting_checkout', 'awaiting_payment', 'cancelled', 'refunded')";
const num = (v) => Number(v) || 0;

// ---------- request cleaning (pure) ----------

const BOT_RE = /bot\b|crawl|spider|slurp|scrape|headless|lighthouse|pagespeed|pingdom|uptime|monitor|preview|fetch|curl|wget|python|java\/|go-http|okhttp|axios|node-fetch|httpclient|libwww|facebookexternalhit|whatsapp|telegram|discord|slack|embedly|validator|gtmetrix|chrome-lighthouse/i;
export const isBotUa = (ua) => {
  const s = String(ua || "");
  return s.length < 12 || BOT_RE.test(s);
};

export const deviceOf = (ua) => {
  const s = String(ua || "");
  if (/ipad|tablet|kindle|silk|playbook/i.test(s) || (/android/i.test(s) && !/mobile/i.test(s))) return "tablet";
  if (/mobi|iphone|ipod|android|windows phone/i.test(s)) return "mobile";
  return "desktop";
};

const SKIP_PREFIXES = ["/api", "/account", "/admin", "/cart", "/payouts", "/reset-password", "/verify-email", "/unsubscribe", "/checkout", "/pay"];

/** A tidy path for grouping, or null for pages that are never counted (account, cart, API...). */
export const normalizePath = (raw) => {
  let p = String(raw || "").split("#")[0].split("?")[0].trim();
  if (!p.startsWith("/") || p.startsWith("//")) return null;
  try { p = decodeURI(p); } catch (_e) { /* keep as typed */ }
  p = p.replace(/\/{2,}/g, "/").replace(/\/+$/, "") || "/";
  const lower = p.toLowerCase();
  if (SKIP_PREFIXES.some((x) => lower === x || lower.startsWith(x + "/"))) return null;
  const seg = lower.split("/").filter(Boolean);
  if (seg[0] === "item" && seg.length >= 2) return "/item/:id";
  if ((seg[0] === "shop" || seg[0] === "seller") && seg.length >= 2) return "/shop/:name";
  if (seg[0] === "category" && seg.length >= 2) return "/category/" + seg[1].replace(/[^a-z0-9_-]/g, "").slice(0, 30);
  if (seg[0] === "help") return ("/" + seg.slice(0, 3).join("/")).replace(/[^a-z0-9/_-]/g, "").slice(0, 60);
  const out = "/" + seg.slice(0, 2).join("/");
  return out.replace(/[^a-z0-9/_:-]/g, "").slice(0, 60) || "/";
};

/** Referrer domain only. Null for direct visits, the site itself, and anything that isn't a plain host name. */
export const refDomain = (raw, selfHosts = ["lot-ly.com"]) => {
  const s = String(raw || "").trim();
  if (!s) return null;
  let host = "";
  try { host = new URL(s).hostname.toLowerCase(); } catch (_e) { return null; }
  host = host.replace(/^www\./, "").replace(/^m\./, "");
  if (!host || host.length > 60 || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)) return null;
  if (selfHosts.some((h) => host === h || host.endsWith("." + h))) return null;
  return host;
};

export const cleanTag = (raw) => {
  const s = String(raw || "").trim().toLowerCase().replace(/[^a-z0-9 _.\-]/g, "").replace(/\s+/g, " ").slice(0, 40);
  return s || null;
};

export const cleanCountry = (c) => {
  const s = String(c || "").toUpperCase();
  return /^[A-Z]{2}$/.test(s) && s !== "XX" && s !== "T1" ? s : null;
};

// ---------- visitor hash + salt ----------

const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export const visitorHash = async (ip, ua, salt) => {
  const data = new TextEncoder().encode(`${salt}|${String(ip || "")}|${String(ua || "").slice(0, 300)}`);
  return toHex(await crypto.subtle.digest("SHA-256", data)).slice(0, 24);
};

const saltCache = new Map();
export const getDailySalt = async (env, day) => {
  if (saltCache.has(day)) return saltCache.get(day);
  let row = await env.DB.prepare("SELECT salt FROM traffic_salts WHERE day = ?").bind(day).first();
  if (!row) {
    const fresh = toHex(crypto.getRandomValues(new Uint8Array(24)));
    await env.DB.prepare("INSERT OR IGNORE INTO traffic_salts (day, salt) VALUES (?, ?)").bind(day, fresh).run();
    row = await env.DB.prepare("SELECT salt FROM traffic_salts WHERE day = ?").bind(day).first();
  }
  if (!row) return null;
  if (saltCache.size > 4) saltCache.clear();
  saltCache.set(day, row.salt);
  return row.salt;
};

// ---------- recording ----------

/**
 * Record one page view. Returns { stored: bool, skip?: reason }. Never throws.
 * `signals` carries what the request says: { ip, ua, country, dnt, qa, userId, isExcludedUser }.
 */
export const recordView = async (env, body, signals, now) => {
  try {
    if (signals.dnt) return { stored: false, skip: "dnt" };
    if (signals.qa) return { stored: false, skip: "qa" };
    if (isBotUa(signals.ua)) return { stored: false, skip: "bot" };
    const path = normalizePath(body && body.p);
    if (!path) return { stored: false, skip: "path" };
    if (signals.isExcludedUser) return { stored: false, skip: "internal" };
    const day = dayKey(now);
    const salt = await getDailySalt(env, day);
    if (!salt) return { stored: false, skip: "salt" };
    const vid = await visitorHash(signals.ip, signals.ua, salt);
    if (signals.rateAllow && !(await signals.rateAllow(`traffic:${vid}`, VIEW_RATE_LIMIT, 3600))) return { stored: false, skip: "rate", limited: true };
    await env.DB.prepare(
      `INSERT INTO traffic_views (day, ts, vid, path, ref, utm_source, utm_medium, utm_campaign, device, country)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      day, now, vid, path, refDomain(body && body.r, signals.selfHosts),
      cleanTag(body && body.us), cleanTag(body && body.um), cleanTag(body && body.uc),
      deviceOf(signals.ua), cleanCountry(signals.country)
    ).run();
    return { stored: true, vid };
  } catch (_e) {
    return { stored: false, skip: "error" };
  }
};

// ---------- rollup ----------

const UTM_KEY = "COALESCE(utm_source, '(none)') || ' / ' || COALESCE(utm_medium, '(none)') || ' / ' || COALESCE(utm_campaign, '(none)')";
const ROLLUP_KINDS = [
  { kind: "path", key: "path", where: "1 = 1" },
  { kind: "ref", key: "ref", where: "ref IS NOT NULL" },
  { kind: "utm", key: UTM_KEY, where: "(utm_source IS NOT NULL OR utm_medium IS NOT NULL OR utm_campaign IS NOT NULL)" },
  { kind: "device", key: "device", where: "device IS NOT NULL" },
  { kind: "country", key: "country", where: "country IS NOT NULL" },
];

/** Replace one day's rollup rows with fresh totals from the raw views. Safe to run any number of times. */
export const rollupTrafficDay = async (env, day) => {
  const stmts = [
    env.DB.prepare("DELETE FROM traffic_daily WHERE day = ?").bind(day),
    env.DB.prepare(
      `INSERT INTO traffic_daily (day, kind, key, views, visitors)
       SELECT ?, 'total', '', COUNT(*), COUNT(DISTINCT vid) FROM traffic_views WHERE day = ? GROUP BY day`
    ).bind(day, day),
  ];
  for (const k of ROLLUP_KINDS) {
    stmts.push(env.DB.prepare(
      `INSERT INTO traffic_daily (day, kind, key, views, visitors)
       SELECT ?, '${k.kind}', ${k.key} AS k, COUNT(*), COUNT(DISTINCT vid) FROM traffic_views
       WHERE day = ? AND ${k.where} GROUP BY k ORDER BY COUNT(*) DESC, k LIMIT ${TOP_PER_DAY}`
    ).bind(day, day));
  }
  await env.DB.batch(stmts);
};

/**
 * Cron step (every 10 minutes): roll up today, yesterday, and any raw day that was never rolled up;
 * then drop raw views older than the retention limit, old salts, and old rollups.
 */
export const rollupTraffic = async (env, nowSec) => {
  const now = Number(nowSec) || Math.floor(Date.now() / 1000);
  const today = dayKey(now);
  const yesterday = dayKey(now - DAY);
  const raw = ((await env.DB.prepare("SELECT DISTINCT day FROM traffic_views").all()).results || []).map((r) => r.day);
  const done = new Set(((await env.DB.prepare("SELECT day FROM traffic_daily WHERE kind = 'total'").all()).results || []).map((r) => r.day));
  const rolled = [];
  for (const day of raw.sort()) {
    if (day >= yesterday || !done.has(day)) { await rollupTrafficDay(env, day); rolled.push(day); }
  }
  const rawCut = dayKey(startOfUtcDay(now) - (RAW_RETENTION_DAYS - 1) * DAY);
  const r1 = await env.DB.prepare("DELETE FROM traffic_views WHERE day < ?").bind(rawCut).run();
  const r2 = await env.DB.prepare("DELETE FROM traffic_salts WHERE day < ?").bind(yesterday).run();
  const r3 = await env.DB.prepare("DELETE FROM traffic_daily WHERE day < ?").bind(dayKey(startOfUtcDay(now) - ROLLUP_RETENTION_DAYS * DAY)).run();
  return { rolled, pruned_views: num(r1.meta && r1.meta.changes), pruned_salts: num(r2.meta && r2.meta.changes), pruned_rollups: num(r3.meta && r3.meta.changes) };
};

// ---------- series maths (pure) ----------

const dayToSec = (d) => {
  const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 1000 : NaN;
};

/** Monday (UTC) of the week a YYYY-MM-DD day falls in. */
export const weekStart = (d) => {
  const t = dayToSec(d);
  const dow = (new Date(t * 1000).getUTCDay() + 6) % 7; // Monday = 0
  return dayKey(t - dow * DAY);
};

/** Every day from `fromDay` to `toDay` inclusive. */
export const dayList = (fromDay, toDay) => {
  const out = [];
  for (let t = dayToSec(fromDay); t <= dayToSec(toDay); t += DAY) out.push(dayKey(t));
  return out;
};

export const METRICS = ["visitors", "views", "signups", "listings", "orders", "gmv", "fees"];

/** One zero-filled row per day. `parts` is a list of { day, <metric>: n } rows from any source; they are summed by day. */
export const buildDailySeries = (days, ...parts) => {
  const by = new Map(days.map((d) => [d, { day: d, ...Object.fromEntries(METRICS.map((m) => [m, 0])) }]));
  for (const part of parts) for (const row of part || []) {
    const r = by.get(row.day);
    if (!r) continue;
    for (const m of METRICS) if (row[m] != null) r[m] += num(row[m]);
  }
  return days.map((d) => by.get(d));
};

/** Sum daily rows into Monday-start weeks. Weekly visitors are the sum of daily visitors (the hash changes daily, so people can't be matched across days). */
export const toWeeks = (daily) => {
  const by = new Map();
  for (const r of daily) {
    const w = weekStart(r.day);
    if (!by.has(w)) by.set(w, { week: w, days: 0, ...Object.fromEntries(METRICS.map((m) => [m, 0])) });
    const o = by.get(w);
    o.days += 1;
    for (const m of METRICS) o[m] += num(r[m]);
  }
  return [...by.values()].sort((a, b) => (a.week < b.week ? -1 : 1));
};

export const sumRows = (rows) => {
  const o = Object.fromEntries(METRICS.map((m) => [m, 0]));
  for (const r of rows) for (const m of METRICS) o[m] += num(r[m]);
  return o;
};

export const pct = (n, d) => (num(d) > 0 ? Math.round((num(n) / num(d)) * 1000) / 10 : 0);

/** visitors → sign-ups → first listing → first sale, with each step as a share of the one before. */
export const buildFunnel = ({ visitors, signups, listed, sold }) => {
  const steps = [
    { key: "visitors", label: "Visitors", value: num(visitors) },
    { key: "signups", label: "Signed up", value: num(signups) },
    { key: "listed", label: "Listed an item", value: num(listed) },
    { key: "sold", label: "Made a sale", value: num(sold) },
  ];
  return steps.map((s, i) => ({ ...s, of_previous: i === 0 ? null : pct(s.value, steps[i - 1].value), of_visitors: i === 0 ? null : pct(s.value, steps[0].value) }));
};

/** Merge rollup rows (day, key, views, visitors) into a top list. */
export const topList = (rows, limit = 10) => {
  const by = new Map();
  for (const r of rows || []) {
    const o = by.get(r.key) || { key: r.key, views: 0, visitors: 0 };
    o.views += num(r.views);
    o.visitors += num(r.visitors);
    by.set(r.key, o);
  }
  return [...by.values()].sort((a, b) => b.views - a.views || b.visitors - a.visitors || (a.key < b.key ? -1 : 1)).slice(0, limit);
};

// ---------- dashboard ----------

const all = async (env, sql, binds = []) => ((await env.DB.prepare(sql).bind(...binds).all()).results || []);
const first = async (env, sql, binds = []) => env.DB.prepare(sql).bind(...binds).first();
const dayExpr = (col) => `strftime('%Y-%m-%d', ${col}, 'unixepoch')`;

export const parseTrafficRange = (raw) => {
  const n = Number(raw);
  return RANGES.includes(n) ? n : 30;
};

export const computeTraffic = async (env, { now, range = 30 }) => {
  const days = parseTrafficRange(range);
  const today = startOfUtcDay(now);
  const lookback = Math.max(84, days * 2); // weekly chart needs 12 weeks; the summary needs this + previous period
  const startSec = today - (lookback - 1) * DAY;
  const endSec = today + DAY;
  const fromDay = dayKey(startSec);
  const toDay = dayKey(today);
  const xu = (a) => excludedUserSql(a, false);
  const xl = (l, s) => excludedLotSql(l, s, false);
  const rangeFrom = today - (days - 1) * DAY;
  const rangeFromDay = dayKey(rangeFrom);

  const [traffic, signups, listings, orders, paths, refs, utms, devices, countries, funnelRow,
    earnedDaily, usedDaily, earnedTotals, invitedRow, convertedRow, programRow] = await Promise.all([
    all(env, "SELECT day, views, visitors FROM traffic_daily WHERE kind = 'total' AND day >= ? AND day <= ?", [fromDay, toDay]),
    all(env, `SELECT ${dayExpr("u.created_at")} AS day, COUNT(*) AS signups FROM users u
      WHERE u.created_at >= ? AND u.created_at < ? AND NOT ${xu("u")} GROUP BY day`, [startSec, endSec]),
    all(env, `SELECT ${dayExpr("l.created_at")} AS day, COUNT(*) AS listings FROM lots l JOIN users su ON su.id = l.seller_id
      WHERE l.created_at >= ? AND l.created_at < ? AND l.status NOT IN ('deleted', 'draft', 'scheduled') AND NOT ${xl("l", "su")} GROUP BY day`, [startSec, endSec]),
    all(env, `SELECT ${dayExpr("o.created_at")} AS day, COUNT(*) AS orders, COALESCE(SUM(o.amount), 0) AS gmv, COALESCE(SUM(o.fee), 0) AS fees
      FROM orders o JOIN users bu ON bu.id = o.buyer_id JOIN users su ON su.id = o.seller_id JOIN lots l ON l.id = o.lot_id
      WHERE ${PLACED_OK} AND o.created_at >= ? AND o.created_at < ? AND NOT (${xu("bu")} OR ${xl("l", "su")}) GROUP BY day`, [startSec, endSec]),
    ...["path", "ref", "utm", "device", "country"].map((kind) =>
      all(env, "SELECT key, views, visitors FROM traffic_daily WHERE kind = ? AND day >= ? AND day <= ?", [kind, rangeFromDay, toDay])),
    // Funnel: people who signed up in the range, and how many of them have listed / sold since.
    first(env, `SELECT COUNT(*) AS signups,
        COALESCE(SUM(EXISTS (SELECT 1 FROM lots l WHERE l.seller_id = u.id AND l.status NOT IN ('deleted', 'draft', 'scheduled'))), 0) AS listed,
        COALESCE(SUM(EXISTS (SELECT 1 FROM orders o WHERE o.seller_id = u.id AND o.buyer_id != o.seller_id AND ${PLACED_OK})), 0) AS sold
      FROM users u WHERE u.created_at >= ? AND u.created_at < ? AND NOT ${xu("u")}`, [rangeFrom, endSec]),
    all(env, `SELECT ${dayExpr("s.created_at")} AS day, SUM(s.delta) AS n FROM spotlight_ledger s JOIN users u ON u.id = s.user_id
      WHERE s.delta > 0 AND s.created_at >= ? AND s.created_at < ? AND NOT ${xu("u")} GROUP BY day`, [rangeFrom, endSec]),
    all(env, `SELECT ${dayExpr("s.created_at")} AS day, -SUM(s.delta) AS n FROM spotlight_ledger s JOIN users u ON u.id = s.user_id
      WHERE s.kind = 'used' AND s.created_at >= ? AND s.created_at < ? AND NOT ${xu("u")} GROUP BY day`, [rangeFrom, endSec]),
    first(env, `SELECT
        COALESCE(SUM(CASE WHEN s.kind = 'earned' AND s.created_at >= ? THEN 1 ELSE 0 END), 0) AS milestones,
        COALESCE(SUM(CASE WHEN s.kind = 'earned' THEN 1 ELSE 0 END), 0) AS milestones_all,
        COALESCE(SUM(CASE WHEN s.kind = 'invite_bonus' AND s.created_at >= ? THEN 1 ELSE 0 END), 0) AS invite_bonuses,
        COALESCE(SUM(CASE WHEN s.delta > 0 AND s.created_at >= ? THEN s.delta ELSE 0 END), 0) AS earned,
        COALESCE(SUM(CASE WHEN s.kind = 'used' AND s.created_at >= ? THEN -s.delta ELSE 0 END), 0) AS used,
        COALESCE(SUM(s.delta), 0) AS balance
      FROM spotlight_ledger s JOIN users u ON u.id = s.user_id WHERE NOT ${xu("u")}`, [rangeFrom, rangeFrom, rangeFrom, rangeFrom]),
    first(env, `SELECT COUNT(*) AS n FROM users u WHERE u.invited_by IS NOT NULL AND u.created_at >= ? AND u.created_at < ? AND NOT ${xu("u")}`, [rangeFrom, endSec]),
    first(env, `SELECT COUNT(*) AS n FROM spotlight_ledger s JOIN users u ON u.id = s.user_id
      WHERE s.kind = 'invite_bonus' AND s.created_at >= ? AND s.created_at < ? AND NOT ${xu("u")}`, [rangeFrom, endSec]),
    first(env, "SELECT COUNT(*) AS n FROM users WHERE invited_by IS NOT NULL"),
  ]);

  const dayRows = dayList(fromDay, toDay);
  const dailyFull = buildDailySeries(dayRows,
    traffic.map((r) => ({ day: r.day, views: r.views, visitors: r.visitors })),
    signups, listings, orders);
  const daily = dailyFull.slice(-30);
  const weekly = toWeeks(dailyFull).slice(-12);
  const cur = dailyFull.slice(-days);
  const prev = dailyFull.slice(-days * 2, -days);
  const totals = sumRows(cur);
  const prevTotals = sumRows(prev);
  const earnedByDay = Object.fromEntries(earnedDaily.map((r) => [r.day, num(r.n)]));
  const usedByDay = Object.fromEntries(usedDaily.map((r) => [r.day, num(r.n)]));
  const spotlightDaily = dayList(rangeFromDay, toDay).map((d) => ({ day: d, earned: earnedByDay[d] || 0, used: usedByDay[d] || 0 }));

  return {
    range: days,
    generated_at: now,
    from: rangeFromDay,
    to: toDay,
    tracking_started: traffic.length > 0,
    totals,
    prev_totals: prevTotals,
    daily,
    weekly,
    funnel: buildFunnel({ visitors: totals.visitors, signups: funnelRow && funnelRow.signups, listed: funnelRow && funnelRow.listed, sold: funnelRow && funnelRow.sold }),
    top: { pages: topList(paths), referrers: topList(refs), utm: topList(utms), devices: topList(devices, 5), countries: topList(countries, 8) },
    spotlight: {
      earned: num(earnedTotals && earnedTotals.earned),
      used: num(earnedTotals && earnedTotals.used),
      balance: num(earnedTotals && earnedTotals.balance),
      milestones: num(earnedTotals && earnedTotals.milestones),
      milestones_all: num(earnedTotals && earnedTotals.milestones_all),
      invite_signups: num(invitedRow && invitedRow.n),
      invites_converted: num(convertedRow && convertedRow.n),
      invited_all: num(programRow && programRow.n),
      daily: spotlightDaily,
    },
  };
};

export const cachedTraffic = async (env, { now, range }) => {
  const days = parseTrafficRange(range);
  const key = `traffic:admin:${days}`;
  try {
    const row = await env.DB.prepare("SELECT value, expires_at FROM app_cache WHERE key = ?").bind(key).first();
    if (row && row.expires_at > now) return JSON.parse(row.value);
  } catch (_e) { /* cache is optional */ }
  // Today's numbers come straight from the raw views, so the dashboard isn't up to ten minutes behind the cron.
  try { await rollupTrafficDay(env, dayKey(now)); } catch (_e) { /* the cron rolls it up anyway */ }
  const data = await computeTraffic(env, { now, range: days });
  try {
    await env.DB.prepare(
      "INSERT INTO app_cache (key, value, expires_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at"
    ).bind(key, JSON.stringify(data), now + CACHE_TTL_SEC).run();
  } catch (_e) { /* cache is optional */ }
  return data;
};

// ---------- routes ----------

export async function handleTrafficRoutes({ path, request, url, env, now, userIdFromRequest, isAdmin, rateAllow, json, clientIp, cors = {} }) {
  if (path === "/api/t" && request.method === "POST") {
    const quiet = () => new Response(null, { status: 204, headers: { ...cors, "Cache-Control": "no-store" } });
    const len = Number(request.headers.get("content-length") || 0);
    if (len > BODY_MAX) return quiet();
    let body = {};
    try { body = JSON.parse((await request.text()).slice(0, BODY_MAX)); } catch (_e) { return quiet(); }
    // Signed-in visitors: skip demo and QA accounts. One small indexed read, only when a token is sent.
    let isExcludedUser = false;
    if ((request.headers.get("authorization") || "").length > 10) {
      const uid = await userIdFromRequest();
      if (uid) {
        const hit = await env.DB.prepare(`SELECT 1 AS x FROM users u WHERE u.id = ? AND ${excludedUserSql("u", false)}`).bind(uid).first();
        isExcludedUser = !!hit;
      }
    }
    const res = await recordView(env, body, {
      ip: clientIp,
      ua: request.headers.get("user-agent") || "",
      country: request.cf && request.cf.country,
      dnt: request.headers.get("dnt") === "1" || request.headers.get("sec-gpc") === "1",
      qa: isQaRequest(env, request),
      isExcludedUser,
      selfHosts: ["lot-ly.com"],
      rateAllow: (key, limit, secs) => rateAllow(env, key, limit, secs, now),
    }, now);
    if (res.limited) return json({ error: "Too many attempts. Try again later." }, 429);
    return quiet();
  }

  if (path === "/api/admin/traffic" && request.method === "GET") {
    const userId = await userIdFromRequest();
    if (!userId) return json({ error: "Sign in" }, 401);
    if (!(await isAdmin(userId))) return json({ error: "Admin only" }, 403);
    const data = await cachedTraffic(env, { now, range: url.searchParams.get("range") });
    return json(data, 200, { "Cache-Control": "private, no-store" });
  }
  return null;
}
