// Health: API error log, cron last-run times, a 5-minute self-check and deduplicated email alerts to the owner.
import { sendViaResend, renderEmail } from "./email.js";

export const ERROR_KEEP_SECS = 14 * 86400;
export const ERROR_KEEP_ROWS = 5000;
export const UPTIME_KEEP_SECS = 14 * 86400;
export const ALERT_EVERY_SECS = 6 * 3600;
export const FAILS_TO_ALERT = 2;
export const SPIKE_WINDOW = 600;
export const SPIKE_COUNT = 25;
export const DEFAULT_ALERT_TO = "dean_holdings@pm.me";

/** /api/orders/5f2c…/pay -> /api/orders/:id/pay (ids, numbers and long tokens collapse so counts group by route). */
export const routeOf = (path) => String(path || "").split("?")[0].split("/").map((seg) => {
  if (!seg) return seg;
  if (/^\d+$/.test(seg)) return ":n";
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(seg) || seg.length >= 20 || /\d/.test(seg) && seg.length >= 8) return ":id";
  return seg;
}).join("/").slice(0, 120);

const clip = (s, n) => String(s == null ? "" : s).replace(/[\r\n\t]+/g, " ").slice(0, n);

export const logApiError = async (env, now, { method, path, status, message, ray }) => {
  try {
    await env.DB.prepare("INSERT INTO api_errors (at, method, route, status, message, ray) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(now, clip(method, 8), routeOf(path), Number(status) || 500, clip(message, 300) || null, clip(ray, 40) || null).run();
  } catch (_e) { /* the error log must never break a request */ }
};

/** Runs one cron job and records its last-run time, duration and any error. */
export const cronJob = async (env, name, fn) => {
  const t0 = Date.now();
  const now = Math.floor(t0 / 1000);
  let err = null, out;
  try { out = await fn(); } catch (e) { err = e; }
  try {
    if (err) {
      await env.DB.prepare("INSERT INTO cron_runs (job, last_run_at, last_error, last_error_at, last_ms) VALUES (?, ?, ?, ?, ?) ON CONFLICT(job) DO UPDATE SET last_run_at = excluded.last_run_at, last_error = excluded.last_error, last_error_at = excluded.last_error_at, last_ms = excluded.last_ms")
        .bind(name, now, clip(err && err.message || err, 200), now, Date.now() - t0).run();
    } else {
      await env.DB.prepare("INSERT INTO cron_runs (job, last_run_at, last_ok_at, last_ms) VALUES (?, ?, ?, ?) ON CONFLICT(job) DO UPDATE SET last_run_at = excluded.last_run_at, last_ok_at = excluded.last_ok_at, last_ms = excluded.last_ms")
        .bind(name, now, now, Date.now() - t0).run();
    }
  } catch (_e) { /* bookkeeping only */ }
  if (err) throw err;
  return out;
};

export const pruneHealth = async (env, now) => {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM api_errors WHERE at < ?").bind(now - ERROR_KEEP_SECS),
    env.DB.prepare("DELETE FROM api_errors WHERE id <= (SELECT id FROM api_errors ORDER BY id DESC LIMIT 1 OFFSET ?)").bind(ERROR_KEEP_ROWS),
    env.DB.prepare("DELETE FROM uptime_checks WHERE at < ?").bind(now - UPTIME_KEEP_SECS),
    env.DB.prepare("DELETE FROM login_challenges WHERE expires_at < ?").bind(now),
  ]);
};

const timed = async (fn) => {
  const t0 = Date.now();
  try { const r = await fn(); return { ...r, ms: Date.now() - t0 }; }
  catch (e) { return { ok: false, status: 0, detail: clip(e && (e.name === "AbortError" ? "timeout" : e.message) || "error", 160), ms: Date.now() - t0 }; }
};
const get = async (url, env, fetchImpl) => {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 10000);
  try {
    // The QA header marks our own probe so traffic analytics skip it. Sent only when the key exists.
    const headers = { "User-Agent": "Lot-ly-selfcheck/1", ...(env.QA_KEY ? { "x-lotly-qa": env.QA_KEY } : {}) };
    if (fetchImpl) return await fetchImpl(url, { headers, signal: ctl.signal });
    // Through the site Worker binding when it exists (same path a visitor takes, minus the edge WAF).
    if (env.SITE && typeof env.SITE.fetch === "function") return await env.SITE.fetch(new Request(url, { headers, signal: ctl.signal }));
    return await fetch(url, { headers, signal: ctl.signal });
  } finally { clearTimeout(t); }
};

/** The four checks. fetchImpl is injectable for tests. */
export const runChecks = async (env, { fetchImpl } = {}) => {
  const site = String(env.SITE_URL || "https://lot-ly.com").replace(/\/$/, "");
  return {
    home: await timed(async () => {
      const r = await get(site + "/?selfcheck=1", env, fetchImpl);
      const body = await r.text();
      const ok = r.status === 200 && /<div id="root"|Lot-ly/i.test(body);
      return { ok, status: r.status, detail: ok ? "" : `status ${r.status}` };
    }),
    lots: await timed(async () => {
      const r = await get(site + "/api/lots?limit=1&fresh=1", env, fetchImpl);
      let d = null; try { d = await r.json(); } catch (_e) { d = null; }
      const ok = r.status === 200 && !!d && Array.isArray(d.lots) && r.headers.get("X-Lotly-Stale") !== "1";
      return { ok, status: r.status, detail: ok ? "" : (r.headers.get("X-Lotly-Stale") ? "served stale copy" : `status ${r.status}`) };
    }),
    // No anonymous checkout quote exists, so this checks the sales-tax config every checkout loads first.
    checkout: await timed(async () => {
      const r = await get(site + "/api/sales-tax/public", env, fetchImpl);
      let d = null; try { d = await r.json(); } catch (_e) { d = null; }
      const ok = r.status === 200 && !!d && typeof d === "object" && !d.error;
      return { ok, status: r.status, detail: ok ? "" : `status ${r.status}` };
    }),
    d1: await timed(async () => {
      const row = await env.DB.prepare("SELECT 1 AS one").first();
      return { ok: !!row && row.one === 1, status: 200, detail: "" };
    }),
  };
};

const ISSUE_LABEL = { home: "Home page", lots: "Listings API (/api/lots)", checkout: "Checkout config (/api/sales-tax/public)", d1: "Database (D1)", errors: "API error spike" };

/** kind: "down" | "up" | "test". "test" is a one-off check that alert email reaches the inbox; nothing is wrong. */
export const sendAlert = async (env, now, issue, kind, detail) => {
  const to = env.HEALTH_ALERT_TO || DEFAULT_ALERT_TO;
  const label = ISSUE_LABEL[issue] || issue;
  const down = kind === "down";
  const site = String(env.SITE_URL || "https://lot-ly.com").replace(/\/$/, "");
  if (kind === "test") {
    const { html, text } = renderEmail(env, {
      heading: "Lot-ly test alert",
      lines: ["This is a test of the health alert email. Nothing is wrong and you don't need to do anything.", detail ? `Note: ${detail}` : ""],
      cta: { label: "Open Health in admin", url: site + "/account/admin" },
    });
    return sendViaResend(env, { to, subject: "[Lot-ly] Test alert (nothing is wrong)", html, text, idempotencyKey: `health:test:${Math.floor(now / 60)}` });
  }
  const { html, text } = renderEmail(env, {
    heading: down ? `Lot-ly problem: ${label}` : `Lot-ly recovered: ${label}`,
    lines: down
      ? [`The self-check found a problem with ${label}.`, detail ? `Details: ${detail}` : "", "You'll get one more email when it's working again. Repeat alerts for this issue are limited to one every 6 hours."]
      : [`${label} is working again.`, detail ? `Details: ${detail}` : ""],
    cta: { label: "Open Health in admin", url: site + "/account/admin" },
  });
  return sendViaResend(env, { to, subject: down ? `[Lot-ly] Problem: ${label}` : `[Lot-ly] Recovered: ${label}`, html, text, idempotencyKey: `health:${issue}:${kind}:${Math.floor(now / 60)}` });
};

/** Updates one issue's streak and sends at most one alert per issue per 6 hours, plus one recovery notice. */
export const trackIssue = async (env, now, issue, ok, detail, { send = sendAlert, needFails = FAILS_TO_ALERT } = {}) => {
  const row = await env.DB.prepare("SELECT * FROM health_alerts WHERE issue = ?").bind(issue).first() || { issue, state: "ok", fail_streak: 0, alert_count: 0 };
  let action = null;
  if (ok) {
    if (row.state === "alerting") {
      const r = await send(env, now, issue, "up", detail);
      action = r && r.ok ? "recovery_sent" : "recovery_failed";
    }
    await env.DB.prepare("INSERT INTO health_alerts (issue, state, fail_streak, resolved_at, detail, updated_at) VALUES (?, 'ok', 0, ?, NULL, ?) ON CONFLICT(issue) DO UPDATE SET state = 'ok', fail_streak = 0, resolved_at = CASE WHEN health_alerts.state != 'ok' THEN excluded.resolved_at ELSE health_alerts.resolved_at END, detail = NULL, updated_at = excluded.updated_at")
      .bind(issue, now, now).run();
    return action;
  }
  const streak = (Number(row.fail_streak) || 0) + 1;
  let state = row.state === "alerting" ? "alerting" : "failing";
  let lastAlert = row.last_alert_at || null;
  let count = Number(row.alert_count) || 0;
  const opened = row.state === "ok" || !row.opened_at ? now : row.opened_at;
  if (streak >= needFails && (!lastAlert || now - lastAlert >= ALERT_EVERY_SECS)) {
    const r = await send(env, now, issue, "down", detail);
    if (r && r.ok) { state = "alerting"; lastAlert = now; count += 1; action = "alert_sent"; } else action = "alert_failed";
  }
  await env.DB.prepare("INSERT INTO health_alerts (issue, state, fail_streak, opened_at, last_alert_at, alert_count, detail, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(issue) DO UPDATE SET state = excluded.state, fail_streak = excluded.fail_streak, opened_at = excluded.opened_at, last_alert_at = excluded.last_alert_at, alert_count = excluded.alert_count, detail = excluded.detail, updated_at = excluded.updated_at")
    .bind(issue, state, streak, opened, lastAlert, count, clip(detail, 200) || null, now).run();
  return action;
};

/** Cron entry: run checks, store them, alert on 2 failures in a row or an error spike. */
export const selfCheck = async (env, now, opts = {}) => {
  const results = await runChecks(env, opts);
  const stmts = Object.entries(results).map(([name, r]) =>
    env.DB.prepare("INSERT INTO uptime_checks (at, check_name, ok, status, ms, detail) VALUES (?, ?, ?, ?, ?, ?)").bind(now, name, r.ok ? 1 : 0, r.status || 0, r.ms || 0, r.detail || null));
  try { await env.DB.batch(stmts); } catch (_e) { /* D1 down: the d1 check already failed */ }
  const actions = {};
  for (const [name, r] of Object.entries(results)) {
    try { actions[name] = await trackIssue(env, now, name, r.ok, r.detail, opts); } catch (_e) { actions[name] = "track_failed"; }
  }
  try {
    const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM api_errors WHERE at >= ? AND status >= 500").bind(now - SPIKE_WINDOW).first();
    const n = Number(row && row.n) || 0;
    // One spike window is enough to alert (needFails 1); it clears when the next window is under the limit.
    actions.errors = await trackIssue(env, now, "errors", n < SPIKE_COUNT, `${n} server errors in the last 10 minutes`, { ...opts, needFails: 1 });
  } catch (_e) { /* D1 down */ }
  return { results, actions };
};

export const healthSummary = async (env, now) => {
  const day = now - 86400;
  const [byRoute, recent, crons, uptime, alerts, totals] = await Promise.all([
    env.DB.prepare("SELECT route, method, status, COUNT(*) AS n, MAX(at) AS last_at FROM api_errors WHERE at >= ? GROUP BY route, method, status ORDER BY n DESC LIMIT 30").bind(now - 7 * 86400).all(),
    env.DB.prepare("SELECT at, method, route, status, message, ray FROM api_errors ORDER BY id DESC LIMIT 25").all(),
    env.DB.prepare("SELECT job, last_run_at, last_ok_at, last_error, last_error_at, last_ms FROM cron_runs ORDER BY job").all(),
    env.DB.prepare("SELECT check_name, (at / 3600) * 3600 AS hour, SUM(ok) AS ok, COUNT(*) AS n, CAST(AVG(ms) AS INTEGER) AS avg_ms FROM uptime_checks WHERE at >= ? GROUP BY check_name, hour ORDER BY hour").bind(day).all(),
    env.DB.prepare("SELECT issue, state, fail_streak, opened_at, last_alert_at, alert_count, resolved_at, detail FROM health_alerts ORDER BY issue").all(),
    env.DB.prepare("SELECT SUM(CASE WHEN at >= ? THEN 1 ELSE 0 END) AS last_24h, SUM(CASE WHEN at >= ? THEN 1 ELSE 0 END) AS last_hour, COUNT(*) AS kept FROM api_errors").bind(day, now - 3600).first(),
  ]);
  const latest = await env.DB.prepare("SELECT u.check_name, u.ok, u.status, u.ms, u.detail, u.at FROM uptime_checks u JOIN (SELECT check_name, MAX(id) AS id FROM uptime_checks GROUP BY check_name) m ON m.id = u.id").all();
  const ratio = await env.DB.prepare("SELECT check_name, SUM(ok) AS ok, COUNT(*) AS n FROM uptime_checks WHERE at >= ? GROUP BY check_name").bind(now - 7 * 86400).all();
  return {
    now,
    errors: { last_hour: Number(totals && totals.last_hour) || 0, last_24h: Number(totals && totals.last_24h) || 0, kept: Number(totals && totals.kept) || 0, by_route: byRoute.results || [], recent: recent.results || [] },
    crons: crons.results || [],
    checks: { latest: latest.results || [], uptime_7d: ratio.results || [], hourly_24h: uptime.results || [] },
    alerts: alerts.results || [],
    alert_to: env.HEALTH_ALERT_TO || DEFAULT_ALERT_TO,
  };
};
