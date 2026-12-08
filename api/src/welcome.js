// Welcome email series for new members. Three short emails, sent from the cron through the normal Resend helper.
//   1. Welcome: how Lot-ly works (sent once the member's email is verified).
//   2. About day 2, only if nothing is listed yet: "List your first item", the reward, and the invite link.
//   3. About day 5, only if something is listed but "5 listed + 1 sale" isn't reached: progress.
// Idempotent: one welcome_emails row per member per step (migration 0064). Never sent to demo, QA, sample, deleted or
// unverified accounts, to reserved test domains, or to anyone who turned off "Tips and updates" or all email.

import {
  renderEmail, sendViaResend, unsubLinks, emailPrefsFor, loadNotifyPrefs, undeliverableEmail, isReservedTestEmail,
} from "./email.js";
import { inQuietHours } from "../../shared/notify-prefs.js";
import {
  SPOTLIGHT_MILESTONE_LISTED, SPOTLIGHT_MILESTONE_SALES, SPOTLIGHT_MILESTONE_CREDITS, SPOTLIGHT_DAYS,
  milestoneProgress, ensureInviteCode,
} from "./spotlight.js";

const DAY = 86400;
export const WELCOME_TYPE = "tips_updates";
export const STEP2_AFTER = 2 * DAY;       // "List your first item" is due 2 days after sign-up...
export const STEP2_UNTIL = 5 * DAY;       // ...and is dropped once day 5 arrives (the progress email takes over).
export const STEP3_AFTER = 5 * DAY;
export const STEP3_UNTIL = 10 * DAY;      // too late to be useful after this
export const STEP1_UNTIL = 10 * DAY;
export const MAX_ATTEMPTS = 3;
const BATCH = 25;

const siteUrl = (env) => String(env.SITE_URL || "https://lot-ly.com").replace(/\/+$/, "");
const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "there";
const plural = (n, one, many) => (n === 1 ? one : many);

/** Pure: which step (if any) should this member get right now? `done` is the set of steps that already have a row. */
export const dueStep = ({ createdAt, now, done, listed, reached }) => {
  const age = now - createdAt;
  const has = (s) => done.has(s);
  if (!has(1) && age >= 0 && age < STEP1_UNTIL) return { step: 1 };
  if (!has(2) && age >= STEP2_AFTER) {
    if (age >= STEP2_UNTIL) return { step: 2, skip: "too_late" };
    return listed > 0 ? { step: 2, skip: "already_listed" } : { step: 2 };
  }
  if (!has(3) && age >= STEP3_AFTER) {
    if (age >= STEP3_UNTIL) return { step: 3, skip: "too_late" };
    if (listed < 1) return { step: 3, skip: "nothing_listed" };
    if (reached) return { step: 3, skip: "milestone_reached" };
    return { step: 3 };
  }
  return null;
};

/** Pure: subject and body for a step. Shared by the cron and the admin preview. */
export const buildWelcome = (env, step, { name, listed = 0, sales = 0, inviteUrl = null, unsubUrl = null, settingsUrl = null }) => {
  const site = siteUrl(env);
  const hi = `Hi ${firstName(name)},`;
  const need = SPOTLIGHT_MILESTONE_LISTED;
  const reward = `List ${need} items and make ${SPOTLIGHT_MILESTONE_SALES} sale and you earn ${SPOTLIGHT_MILESTONE_CREDITS} free Spotlights. A Spotlight puts a listing in front of more shoppers for ${SPOTLIGHT_DAYS} days. This is a launch reward for our first members.`;
  const invite = inviteUrl ? `Know someone who'd love it? Share your invite link: ${inviteUrl}. When a friend you invite lists ${need} items and makes a sale, you earn one more Spotlight.` : null;
  let subject, heading, lines, cta, note;
  if (step === 1) {
    subject = "Welcome to Lot-ly";
    heading = "Welcome to Lot-ly";
    lines = [
      hi,
      "Lot-ly is a place to buy and sell pre-loved things. Here's how it works.",
      "Shopping is protected. Your payment is held until your item arrives and you're happy with it. If something doesn't show up or isn't as described, open a claim and we'll step in.",
      "Selling is free. Sellers pay no fees when an item sells. A small buyer protection fee is paid by the buyer, so you keep the full price you ask.",
      "Ready to start? Add a few photos, a short description and a price. Your first item can be live in a couple of minutes.",
    ];
    cta = { label: "List your first item", url: `${site}/account/listings` };
    note = "Or just have a look around. There's plenty to browse.";
  } else if (step === 2) {
    subject = "Your first item is a few minutes away";
    heading = "List your first item";
    lines = [
      hi,
      "You joined Lot-ly a couple of days ago and haven't listed anything yet. It only takes a few minutes: some photos, a short description and a price.",
      reward,
      invite,
    ].filter(Boolean);
    cta = { label: "List an item", url: `${site}/account/listings` };
  } else {
    const left = Math.max(0, need - listed);
    subject = left > 0 ? `You're ${listed} of ${need} items in` : "You're one sale away from free Spotlights";
    heading = left > 0 ? "You're off to a good start" : "You're one sale away";
    lines = [
      hi,
      `So far you've listed ${listed} of ${need} items and made ${sales} of ${SPOTLIGHT_MILESTONE_SALES} sale.`,
      left > 0
        ? `${left} more ${plural(left, "item", "items")} and one sale will earn you ${SPOTLIGHT_MILESTONE_CREDITS} free Spotlights. A Spotlight puts a listing in front of more shoppers for ${SPOTLIGHT_DAYS} days. This is a launch reward for our first members.`
        : `You have enough items listed. Your first sale earns you ${SPOTLIGHT_MILESTONE_CREDITS} free Spotlights. A Spotlight puts a listing in front of more shoppers for ${SPOTLIGHT_DAYS} days. Clear photos and a fair price help most.`,
      invite,
    ].filter(Boolean);
    cta = { label: left > 0 ? "Add another item" : "See my listings", url: `${site}/account/listings` };
  }
  const { html, text } = renderEmail(env, { preheader: subject, heading, lines, cta, note, unsubUrl, settingsUrl });
  return { subject, html, text };
};

const claim = async (env, now, userId, step) => {
  const ins = await env.DB.prepare("INSERT OR IGNORE INTO welcome_emails (user_id, step, status, attempts, created_at) VALUES (?, ?, 'sending', 1, ?)").bind(userId, step, now).run();
  if (ins.meta && ins.meta.changes) return true;
  const re = await env.DB.prepare("UPDATE welcome_emails SET status = 'sending', attempts = attempts + 1 WHERE user_id = ? AND step = ? AND status = 'retry' AND attempts < ?").bind(userId, step, MAX_ATTEMPTS).run();
  return !!(re.meta && re.meta.changes);
};
const skip = (env, now, userId, step, note) =>
  env.DB.prepare("INSERT OR IGNORE INTO welcome_emails (user_id, step, status, note, created_at) VALUES (?, ?, 'skipped', ?, ?)").bind(userId, step, note, now).run();

/** Cron: send whatever is due. Bounded per pass; stale and finished members cost one indexed query. */
export const sweepWelcome = async (env, now, opts = {}) => {
  const stats = { checked: 0, sent: 0, skipped: 0, failed: 0 };
  if (!env.RESEND_API_KEY && !opts.dryRun) return { ...stats, off: "no_api_key" };
  const cfg = await env.DB.prepare("SELECT value FROM welcome_config WHERE key = 'start_at'").first();
  if (!cfg) return { ...stats, off: "not_configured" };
  const since = Math.max(Number(cfg.value), now - Math.max(STEP1_UNTIL, STEP3_UNTIL));
  const { results } = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.created_at,
            (SELECT group_concat(step) FROM welcome_emails w WHERE w.user_id = u.id AND (w.status IN ('sent', 'skipped', 'sending') OR w.attempts >= ?)) AS done
       FROM users u
      WHERE u.created_at >= ? AND u.email_verified_at IS NOT NULL
        AND COALESCE(u.is_demo, 0) = 0 AND COALESCE(u.is_qa, 0) = 0 AND u.deleted_at IS NULL AND u.suspended_at IS NULL
        AND NOT EXISTS (SELECT 1 FROM welcome_emails w WHERE w.user_id = u.id AND w.step = 3 AND w.status IN ('sent', 'skipped', 'sending'))
      ORDER BY u.created_at LIMIT ?`
  ).bind(MAX_ATTEMPTS, since, BATCH).all();
  for (const u of results || []) {
    stats.checked += 1;
    if (stats.sent >= 10) break;
    if (isReservedTestEmail(u.email) || undeliverableEmail(u.email)) continue;
    const done = new Set(String(u.done || "").split(",").filter(Boolean).map(Number));
    const age = now - u.created_at;
    // Only read the member's activity when step 2 or 3 could actually be due.
    let prog = { listed: 0, sales: 0, reached: false };
    if (age >= STEP2_AFTER) prog = await milestoneProgress(env, u.id);
    const due = dueStep({ createdAt: u.created_at, now, done, listed: prog.listed, reached: prog.reached });
    if (!due) continue;
    if (due.skip) { await skip(env, now, u.id, due.step, due.skip); stats.skipped += 1; continue; }
    const prefs = await emailPrefsFor(env, u.id);
    if (prefs.unsub_all || prefs.types[WELCOME_TYPE] === false) { await skip(env, now, u.id, due.step, "opted_out"); stats.skipped += 1; continue; }
    const nprefs = await loadNotifyPrefs(env, u.id);
    if (inQuietHours(now, nprefs.quiet_hours)) continue;                 // try again on a later pass
    const links = await unsubLinks(env, u.id, WELCOME_TYPE);
    if (!links) continue;
    if (!(await claim(env, now, u.id, due.step))) continue;
    const code = due.step === 1 ? null : await ensureInviteCode(env, u.id);
    const msg = buildWelcome(env, due.step, {
      name: u.name, listed: prog.listed, sales: prog.sales, inviteUrl: code ? `${siteUrl(env)}/?ref=${code}` : null,
      unsubUrl: links.page, settingsUrl: `${siteUrl(env)}/account/email`,
    });
    if (opts.dryRun) { await env.DB.prepare("DELETE FROM welcome_emails WHERE user_id = ? AND step = ?").bind(u.id, due.step).run(); stats.sent += 1; continue; }
    const r = await sendViaResend(env, {
      to: u.email, subject: msg.subject, html: msg.html, text: msg.text,
      headers: { "List-Unsubscribe": `<${links.oneClick}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
      idempotencyKey: `welcome-${u.id}-${due.step}`,
    });
    if (r.ok) {
      await env.DB.prepare("UPDATE welcome_emails SET status = 'sent', provider_id = ?, sent_at = ?, note = NULL WHERE user_id = ? AND step = ?").bind(r.id, now, u.id, due.step).run();
      stats.sent += 1;
    } else {
      await env.DB.prepare("UPDATE welcome_emails SET status = CASE WHEN attempts >= ? THEN 'failed' ELSE 'retry' END, note = ? WHERE user_id = ? AND step = ?").bind(MAX_ATTEMPTS, String(r.error || "error").slice(0, 120), u.id, due.step).run();
      stats.failed += 1;
    }
  }
  return stats;
};

/** Admin only. GET /api/admin/welcome-preview?step=1|2|3[&format=html|text] renders a sample. Never sends anything. */
export const handleWelcomeRoutes = async ({ path, request, url, env, userIdFromRequest, isAdmin, json, cors }) => {
  if (path !== "/api/admin/welcome-preview" || request.method !== "GET") return null;
  const userId = await userIdFromRequest();
  if (!userId || !(await isAdmin(userId))) return json({ error: "Forbidden" }, 403);
  const step = Math.min(3, Math.max(1, Number(url.searchParams.get("step")) || 1));
  const num = (k, d) => { const v = Number(url.searchParams.get(k)); return Number.isFinite(v) && url.searchParams.has(k) ? Math.max(0, Math.min(50, Math.floor(v))) : d; };
  const msg = buildWelcome(env, step, {
    name: "Sam Sample", listed: num("listed", step === 3 ? 2 : 0), sales: num("sales", 0), inviteUrl: `${siteUrl(env)}/?ref=abcd2345`,
    unsubUrl: `${siteUrl(env)}/unsubscribe?preview=1`, settingsUrl: `${siteUrl(env)}/account/email`,
  });
  const format = url.searchParams.get("format") || "json";
  if (format === "html") return new Response(msg.html, { headers: { ...(cors || {}), "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" } });
  if (format === "text") return new Response(msg.text, { headers: { ...(cors || {}), "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  return json({ step, subject: msg.subject, text: msg.text, html_length: msg.html.length });
};
