/**
 * INFORM Consumers Act (15 U.S.C. 45f): high-volume seller tracking, information + verification, annual re-certification,
 * buyer disclosure for $20,000+ sellers, "report this seller", suspension. Rules and maths live in shared/inform.js.
 *
 * Safety while Stripe keys are missing: tracking and the admin view always run, but no notice is sent and nobody is suspended
 * (informEnforced is false) because sales Lot-ly processes through Stripe are what count, and Stripe Express is how the bank
 * account and tax ID are collected. Set INFORM_ENFORCE="true"/"false" to override.
 * Raw tax IDs and bank numbers are never stored here.
 */
import {
  INFORM_DEADLINE_DAYS, INFORM_REMIND_DAYS, INFORM_REPORT_PHONE, evaluateHighVolume, needsDisclosure, nextInformStep, certificationDue,
  monthsBefore, INFORM_LOOKBACK_MONTHS, validateContact, validateDisclosure, buyerDisclosure,
} from "../../shared/inform.js";
import { COUNTED_STATUSES } from "../../shared/sales-tax.js";
import { stripeConfigured, payoutsReady } from "./stripe.js";
import { insertFlag } from "./trust.js";

const DAY = 86400;
const IN_COUNTED = `(${COUNTED_STATUSES.map((s) => `'${s}'`).join(",")})`;
const newId = () => crypto.randomUUID();
const text = (s, max = 300) => String(s || "").replace(/\s+/g, " ").trim().slice(0, max);

export const informEnforced = (env) => {
  const v = env && env.INFORM_ENFORCE;
  if (v === "true") return true;
  if (v === "false") return false;
  return stripeConfigured(env);
};

const note = async (env, now, userId, { title, body, key, link = "/account/seller-info" }) => {
  try {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO notifications (id, user_id, type, title, body, link, entity_type, entity_id, event_key, created_at)
       VALUES (?, ?, 'safety_warning', ?, ?, ?, 'user', ?, ?, ?)`
    ).bind(newId(), userId, text(title, 160), text(body, 500), link, userId, key, now).run();
  } catch (_e) { /* best-effort */ }
};
const event = async (env, now, userId, kind, why) => {
  try { await env.DB.prepare("INSERT INTO inform_events (id, user_id, kind, note, created_at) VALUES (?, ?, ?, ?, ?)").bind(newId(), userId, kind, why ? text(why, 300) : null, now).run(); } catch (_e) { /* log only */ }
};

// ------------------------------------------------------------------ counting

/** Paid orders (not refunded, not cancelled) per seller who could possibly qualify, for the previous 24 months. Demo and QA accounts never count. */
export const loadSellerOrders = async (env, now, onlySeller = null) => {
  const from = monthsBefore(now, INFORM_LOOKBACK_MONTHS);
  const base = `FROM orders o JOIN users su ON su.id = o.seller_id
    WHERE o.status IN ${IN_COUNTED} AND o.created_at >= ? AND o.refunded_at IS NULL AND o.cancelled_at IS NULL
      AND COALESCE(o.payment_status, '') NOT IN ('refunded', 'failed', 'unpaid')
      AND COALESCE(su.is_demo, 0) = 0 AND COALESCE(su.is_qa, 0) = 0 AND su.deleted_at IS NULL`;
  let sellers;
  if (onlySeller) sellers = [onlySeller];
  else {
    const { results } = await env.DB.prepare(
      `SELECT o.seller_id AS id ${base} GROUP BY o.seller_id HAVING COUNT(*) >= 200 AND SUM(COALESCE(o.amount, 0) + COALESCE(o.shipping, 0)) >= 500000`
    ).bind(from).all();
    sellers = (results || []).map((r) => r.id);
  }
  const out = new Map();
  for (const id of sellers) {
    const { results } = await env.DB.prepare(
      `SELECT COALESCE(o.checkout_completed_at, o.created_at) AS t, COALESCE(o.amount, 0) + COALESCE(o.shipping, 0) AS cents ${base} AND o.seller_id = ? ORDER BY t ASC`
    ).bind(from, id).all();
    out.set(id, (results || []).map((r) => ({ t: Number(r.t), cents: Number(r.cents) })));
  }
  return out;
};

// ------------------------------------------------------------------ state

const ensureConfigSince = async (env, now) => {
  try {
    const row = await env.DB.prepare("SELECT value FROM inform_config WHERE key = 'enforce_since'").first();
    if (row && Number(row.value)) return Number(row.value);
    await env.DB.prepare("INSERT OR IGNORE INTO inform_config (key, value) VALUES ('enforce_since', ?)").bind(String(now)).run();
    return now;
  } catch (_e) { return now; }
};

/** What a seller still owes, as short codes: contact, bank, tax, certify, disclosure. Bank and tax come from Stripe Express. */
export const outstandingFor = (row, user, enforce) => {
  const out = [];
  if (!row.contact_provided_at || !row.contact_name || !row.contact_phone) out.push("contact");
  // Until Stripe is live these are "pending", not a seller failure.
  const stripeOk = payoutsReady(user || {});
  if (enforce && !stripeOk) { out.push("bank"); out.push("tax"); }
  if (row.cert_notice_at && (Number(row.last_certified_at) || 0) < Number(row.cert_notice_at)) out.push("certify");
  if (row.disclosure_required && !row.disc_provided_at) out.push("disclosure");
  return out;
};

const holdListings = async (env, now, userId) => {
  await env.DB.prepare(
    "UPDATE lots SET review_prev_status = status, status = 'hidden', review_state = 'inform', review_reason = ?, review_at = ? WHERE seller_id = ? AND status IN ('active', 'scheduled')"
  ).bind("Selling is paused until you finish your seller information.", now, userId).run();
};
const releaseListings = async (env, now, userId) => {
  await env.DB.prepare(
    `UPDATE lots SET status = COALESCE(review_prev_status, 'active'), review_state = NULL, review_reason = NULL, review_prev_status = NULL,
       ends_at = CASE WHEN ends_at IS NOT NULL AND ends_at > 0 THEN ends_at + MAX(0, ? - COALESCE(review_at, ?)) ELSE ends_at END, review_at = NULL
     WHERE seller_id = ? AND review_state = 'inform' AND status = 'hidden'`
  ).bind(now, now, userId).run();
};

const loadUser = (env, id) => env.DB.prepare(
  "SELECT id, email, name, username, email_verified_at, suspended_at, stripe_account_id, stripe_details_submitted, stripe_payouts_enabled, stripe_transfers_active, stripe_disabled_reason FROM users WHERE id = ?"
).bind(id).first();

/**
 * Recompute one seller's row from their orders and run the notice -> deadline -> suspension path.
 * Returns { action, outstanding }. `hv` is the evaluateHighVolume result (or null when the seller dropped out).
 */
export const processSeller = async (env, now, userId, hv, enforce, enforceSince) => {
  let row = await env.DB.prepare("SELECT * FROM inform_sellers WHERE user_id = ?").bind(userId).first();
  const user = await loadUser(env, userId);
  if (!user) return { action: "none", outstanding: [] };
  // "stored": a seller acted (saved details, certified): re-run the path from what we already know, without rescanning orders.
  if (hv === "stored") {
    if (!row || !row.active) return { action: "none", outstanding: [] };
    hv = { qualifies: true, qualifiedAt: row.qualified_at, best: { sales: row.hv_sales, cents: row.hv_cents }, trailing: { sales: row.trailing_sales, cents: row.trailing_cents } };
  }
  if (!hv || !hv.qualifies) {
    if (row && row.active) {
      await env.DB.prepare("UPDATE inform_sellers SET active = 0, due_at = NULL, final_notice_at = NULL, suspend_after_at = NULL, reminded_at = NULL, updated_at = ? WHERE user_id = ?").bind(now, userId).run();
      if (row.suspended_at) { await lift(env, now, userId, "No longer a high-volume seller"); }
      await event(env, now, userId, "cleared", "No longer high-volume");
    }
    return { action: "inactive", outstanding: [] };
  }
  if (!row) {
    await env.DB.prepare(
      `INSERT INTO inform_sellers (user_id, qualified_at, first_seen_at, hv_sales, hv_cents, trailing_sales, trailing_cents, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(userId, hv.qualifiedAt || now, now, hv.best.sales, hv.best.cents, hv.trailing.sales, hv.trailing.cents, now, now).run();
    await event(env, now, userId, "qualified", `${hv.best.sales} sales, $${(hv.best.cents / 100).toFixed(2)} in 12 months`);
    row = await env.DB.prepare("SELECT * FROM inform_sellers WHERE user_id = ?").bind(userId).first();
  }
  const discNow = needsDisclosure(hv);
  const wasActive = !!row.active;
  const sets = { active: 1, hv_sales: hv.best.sales, hv_cents: hv.best.cents, trailing_sales: hv.trailing.sales, trailing_cents: hv.trailing.cents, checked_at: now, updated_at: now };
  if (discNow && !row.disclosure_required) { sets.disclosure_required = 1; sets.disclosure_required_at = now; }
  // Stripe Express holds the bank account and tax ID. Record that it does.
  const stripeOk = payoutsReady(user);
  sets.bank_status = stripeOk ? "stripe" : "pending";
  sets.tax_status = stripeOk ? "stripe" : "pending";
  if (!wasActive) { sets.qualified_at = hv.qualifiedAt || now; }
  Object.assign(row, sets);

  // Yearly re-certification notice.
  if (enforce && certificationDue({ now, lastCertifiedAt: row.last_certified_at, verifiedAt: row.verified_at, certNoticeAt: row.cert_notice_at }) && row.verification_status === "verified") {
    sets.cert_notice_at = now; row.cert_notice_at = now;
    sets.due_at = now + INFORM_DEADLINE_DAYS * DAY; row.due_at = sets.due_at;
    sets.reminded_at = null; sets.final_notice_at = null; sets.suspend_after_at = null;
    row.reminded_at = null; row.final_notice_at = null; row.suspend_after_at = null;
    await note(env, now, userId, { title: "Please confirm your seller information", body: `It's time for the yearly check. Confirm your details are current within ${INFORM_DEADLINE_DAYS} days so selling isn't paused.`, key: `inform_cert:${now}` });
    await event(env, now, userId, "notice", "Annual re-certification requested");
  }

  const outstanding = outstandingFor(row, user, enforce);
  // Verification: contact on file + email confirmed + Stripe Express has the bank account and tax ID.
  const verifiedNow = !outstanding.includes("contact") && !!user.email_verified_at && stripeOk;
  if (verifiedNow && row.verification_status !== "verified") {
    sets.verification_status = "verified"; sets.verified_at = now; sets.verification_method = "stripe_express+email"; row.verification_status = "verified";
    if (!row.last_certified_at) { sets.last_certified_at = now; row.last_certified_at = now; }
    await event(env, now, userId, "verified", "Stripe Express and email");
  } else if (!verifiedNow && row.verification_status === "verified" && !stripeOk) {
    sets.verification_status = "pending"; row.verification_status = "pending";
  }

  const step = nextInformStep({ enforce, now, outstanding: outstanding.length, dueAt: row.due_at, finalNoticeAt: row.final_notice_at, suspendAfterAt: row.suspend_after_at, suspendedAt: row.suspended_at, remindedAt: row.reminded_at });
  const what = outstanding.length ? "your seller information" : "";
  if (step === "start") {
    const base = Math.max(Number(row.qualified_at) || now, enforceSince || 0, Number(row.cert_notice_at) || 0);
    sets.due_at = base + INFORM_DEADLINE_DAYS * DAY; sets.need_started_at = now;
    if (sets.due_at < now) sets.due_at = now + INFORM_DEADLINE_DAYS * DAY; // never a deadline already in the past at first notice
    await note(env, now, userId, { title: "Finish your seller information", body: `You're now a high-volume seller. Federal law (the INFORM Consumers Act) asks us to collect a few details. Please finish by ${fmt(sets.due_at)}.`, key: `inform_start:${userId}:${sets.due_at}` });
    await event(env, now, userId, "notice", "Initial notice, due " + fmt(sets.due_at));
  } else if (step === "remind") {
    sets.reminded_at = now;
    await note(env, now, userId, { title: "Seller information due soon", body: `Please finish ${what} by ${fmt(row.due_at)} so your selling isn't paused.`, key: `inform_remind:${userId}:${row.due_at}` });
    await event(env, now, userId, "reminder", null);
  } else if (step === "final_notice") {
    sets.final_notice_at = now; sets.suspend_after_at = now + INFORM_DEADLINE_DAYS * DAY;
    await note(env, now, userId, { title: "Final notice: selling will pause", body: `We still need ${what}. Finish by ${fmt(sets.suspend_after_at)} or new sales on Lot-ly will be paused until you do.`, key: `inform_final:${userId}:${sets.suspend_after_at}` });
    await event(env, now, userId, "final_notice", "Suspension date " + fmt(sets.suspend_after_at));
  } else if (step === "suspend") {
    sets.suspended_at = now; sets.suspend_reason = "Seller information not provided";
    await holdListings(env, now, userId);
    await note(env, now, userId, { title: "Selling is paused", body: "New sales are paused until you finish your seller information. Orders already placed continue as normal. Finish it and selling comes back right away.", key: `inform_suspended:${userId}:${now}` });
    await event(env, now, userId, "suspended", outstanding.join(","));
  } else if (step === "clear") {
    if (row.due_at || row.final_notice_at || row.suspended_at) {
      sets.due_at = null; sets.final_notice_at = null; sets.suspend_after_at = null; sets.reminded_at = null; sets.need_started_at = null;
      if (row.suspended_at) {
        sets.suspended_at = null; sets.suspend_reason = null;
        await releaseListings(env, now, userId);
        await note(env, now, userId, { title: "Selling is back on", body: "Thanks for finishing your seller information. Your listings are live again.", key: `inform_restored:${userId}:${now}` });
        await event(env, now, userId, "restored", null);
      }
    }
  }
  const keys = Object.keys(sets);
  await env.DB.prepare(`UPDATE inform_sellers SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE user_id = ?`).bind(...keys.map((k) => (sets[k] === undefined ? null : sets[k])), userId).run();
  return { action: step, outstanding };
};

const fmt = (ts) => new Date(ts * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" });

const lift = async (env, now, userId, why) => {
  await env.DB.prepare("UPDATE inform_sellers SET suspended_at = NULL, suspend_reason = NULL, due_at = NULL, final_notice_at = NULL, suspend_after_at = NULL, reminded_at = NULL, updated_at = ? WHERE user_id = ?").bind(now, userId).run();
  await releaseListings(env, now, userId);
  await event(env, now, userId, "restored", why);
};

/** Cron (hourly): find high-volume sellers and move each along. Bounded. */
export const refreshInform = async (env, now) => {
  const enforce = informEnforced(env);
  const since = enforce ? await ensureConfigSince(env, now) : 0;
  const orders = await loadSellerOrders(env, now);
  const results = [];
  const seen = new Set();
  for (const [id, list] of orders) {
    seen.add(id);
    const hv = evaluateHighVolume(list, now);
    results.push({ id, ...(await processSeller(env, now, id, hv, enforce, since)) });
  }
  // Anyone we already track who no longer shows up: re-check once so they drop out (or stay) correctly.
  const { results: known } = await env.DB.prepare("SELECT user_id FROM inform_sellers WHERE active = 1 LIMIT 500").all();
  for (const k of known || []) {
    if (seen.has(k.user_id)) continue;
    const m = await loadSellerOrders(env, now, k.user_id);
    results.push({ id: k.user_id, ...(await processSeller(env, now, k.user_id, evaluateHighVolume(m.get(k.user_id) || [], now), enforce, since)) });
  }
  return { enforce, sellers: results.length, results };
};

// ------------------------------------------------------------------ reads

/** Is this seller blocked from new sales by INFORM? Cheap primary-key read. */
export const informSalesBlock = async (env, userId) => {
  if (!userId) return null;
  try {
    const r = await env.DB.prepare("SELECT suspended_at FROM inform_sellers WHERE user_id = ? AND suspended_at IS NOT NULL").bind(userId).first();
    return r ? "Selling is paused until you finish your seller information. Open Account → Seller information." : null;
  } catch (_e) { return null; }
};

/**
 * Listing-page block for a high-volume seller: what buyers see (name, address, contact; only for $20,000+ sellers who gave it)
 * and the report options (45f(b)(3)). Returns null for everyone else.
 */
export const informListingInfo = async (env, sellerId) => {
  if (!sellerId) return null;
  const r = await env.DB.prepare("SELECT * FROM inform_sellers WHERE user_id = ? AND active = 1").bind(sellerId).first();
  if (!r) return null;
  const out = { high_volume: true, report: { electronic: true, phone: INFORM_REPORT_PHONE.number || null } };
  if (r.disclosure_required && r.disc_provided_at) {
    out.disclosure = buyerDisclosure({
      name: r.disc_name, line1: r.disc_line1, city: r.disc_city, state: r.disc_state, zip: r.disc_zip, country: r.disc_country,
      no_business_address: !!r.disc_no_business_address, returns_address: !!r.disc_returns_address, phone: r.disc_phone, no_business_phone: !!r.disc_no_business_phone,
    });
  }
  return out;
};

/** The seller's own view: what is asked, where they stand, what happens next. */
export const sellerView = async (env, now, userId) => {
  const row = await env.DB.prepare("SELECT * FROM inform_sellers WHERE user_id = ? AND active = 1").bind(userId).first();
  const enforce = informEnforced(env);
  if (!row) return { high_volume: false };
  const user = await loadUser(env, userId);
  const outstanding = outstandingFor(row, user, enforce);
  const stripeOk = payoutsReady(user || {});
  return {
    high_volume: true, enforced: enforce,
    status: row.suspended_at ? "suspended" : (outstanding.length ? (enforce ? "action_needed" : "pending") : "ok"),
    outstanding, due_at: enforce ? row.due_at || null : null, suspend_after_at: row.suspend_after_at || null, suspended_at: row.suspended_at || null,
    contact: { name: row.contact_name || "", phone: row.contact_phone || "", email: user ? user.email : "", email_verified: !!(user && user.email_verified_at) },
    bank: stripeOk ? "provided" : "pending_stripe", tax_id: stripeOk ? "provided" : "pending_stripe",
    verification: { status: row.verification_status, verified_at: row.verified_at || null },
    last_certified_at: row.last_certified_at || null,
    disclosure_required: !!row.disclosure_required,
    disclosure: row.disc_provided_at ? { name: row.disc_name, line1: row.disc_line1, city: row.disc_city, state: row.disc_state, zip: row.disc_zip, country: row.disc_country, no_business_address: !!row.disc_no_business_address, returns_address: !!row.disc_returns_address, phone: row.disc_phone, no_business_phone: !!row.disc_no_business_phone } : null,
    stripe_ready: stripeOk,
  };
};

const adminRow = (r, enforce, now) => ({
  user_id: r.user_id, name: r.name || r.username || "Seller", username: r.username || null, email: r.email || null,
  qualified_at: r.qualified_at, sales_12m: r.hv_sales, revenue_12m_cents: r.hv_cents, trailing_sales: r.trailing_sales, trailing_cents: r.trailing_cents,
  disclosure_required: !!r.disclosure_required, disclosure_given: !!r.disc_provided_at,
  contact: !!r.contact_provided_at, bank: r.bank_status, tax_id: r.tax_status,
  verification: r.verification_status, verified_at: r.verified_at || null, last_certified_at: r.last_certified_at || null,
  due_at: r.due_at || null, final_notice_at: r.final_notice_at || null, suspend_after_at: r.suspend_after_at || null, suspended_at: r.suspended_at || null,
  active: !!r.active,
  status: r.suspended_at ? "suspended" : r.final_notice_at ? "final_notice" : r.due_at ? "notice_sent" : r.verification_status === "verified" ? "verified" : "pending",
});

export const adminOverview = async (env, now) => {
  const { results } = await env.DB.prepare(
    `SELECT s.*, u.name, u.username, u.email FROM inform_sellers s LEFT JOIN users u ON u.id = s.user_id ORDER BY s.active DESC, s.qualified_at DESC LIMIT 200`
  ).all();
  const enforce = informEnforced(env);
  const items = (results || []).map((r) => adminRow(r, enforce, now));
  const active = items.filter((i) => i.active);
  let nearing = [];
  try {
    const from = monthsBefore(now, 12);
    const { results: near } = await env.DB.prepare(
      `SELECT o.seller_id AS id, u.name, u.username, COUNT(*) AS n, SUM(COALESCE(o.amount,0) + COALESCE(o.shipping,0)) AS cents
         FROM orders o JOIN users u ON u.id = o.seller_id
        WHERE o.status IN ${IN_COUNTED} AND o.created_at >= ? AND o.refunded_at IS NULL AND o.cancelled_at IS NULL AND COALESCE(u.is_demo, 0) = 0 AND COALESCE(u.is_qa, 0) = 0
          AND o.seller_id NOT IN (SELECT user_id FROM inform_sellers WHERE active = 1)
        GROUP BY o.seller_id HAVING COUNT(*) >= 100 OR SUM(COALESCE(o.amount,0) + COALESCE(o.shipping,0)) >= 250000 ORDER BY n DESC LIMIT 20`
    ).bind(from).all();
    nearing = (near || []).map((r) => ({ user_id: r.id, name: r.name || r.username || "Seller", sales_12m: Number(r.n), revenue_12m_cents: Number(r.cents) }));
  } catch (_e) { nearing = []; }
  return {
    enforced: enforce, stripe_live: stripeConfigured(env),
    telephone_line: INFORM_REPORT_PHONE.number ? "set" : "missing",
    totals: { active: active.length, verified: active.filter((i) => i.status === "verified").length, notice: active.filter((i) => i.status === "notice_sent" || i.status === "final_notice").length, suspended: active.filter((i) => i.status === "suspended").length, disclose: active.filter((i) => i.disclosure_required).length },
    items, nearing,
  };
};

// ------------------------------------------------------------------ report this seller

const REPORT_NOTE_MAX = 2000;
/**
 * "Report this seller": lands in the Listing review queue (a report on one of the seller's listings, or their newest one when
 * reported from a profile). If the seller has no listing at all it becomes an account flag. Returns { status, body }.
 */
export const reportSeller = async (env, now, reporterId, { sellerId, lotId, note: rawNote }) => {
  const why = String(rawNote || "").trim().slice(0, REPORT_NOTE_MAX);
  if (why.length < 3) return { status: 400, body: { error: "Tell us briefly what looks wrong." } };
  let lot = null;
  if (lotId) lot = await env.DB.prepare("SELECT id, seller_id, status FROM lots WHERE id = ?").bind(String(lotId)).first();
  const seller = lot ? lot.seller_id : sellerId;
  if (!seller) return { status: 400, body: { error: "Which seller?" } };
  if (seller === reporterId) return { status: 400, body: { error: "You can't report yourself." } };
  const u = await env.DB.prepare("SELECT id FROM users WHERE id = ? AND deleted_at IS NULL").bind(seller).first();
  if (!u) return { status: 404, body: { error: "Seller not found" } };
  if (!lot) lot = await env.DB.prepare("SELECT id, seller_id, status FROM lots WHERE seller_id = ? AND status != 'deleted' ORDER BY created_at DESC LIMIT 1").bind(seller).first();
  const dup = await env.DB.prepare("SELECT id FROM reports WHERE reporter_id = ? AND subject_id = ? AND subject_type IN ('listing','user') AND reason = 'suspicious_seller' AND status = 'open'").bind(reporterId, lot ? lot.id : seller).first();
  if (dup) return { status: 409, body: { error: "You already reported this seller. A moderator will take a look.", code: "duplicate" } };
  const id = newId();
  const subjectType = lot ? "listing" : "user";
  const subjectId = lot ? lot.id : seller;
  await env.DB.prepare("INSERT INTO reports (id, reporter_id, subject_type, subject_id, reason, note, status, created_at) VALUES (?, ?, ?, ?, 'suspicious_seller', ?, 'open', ?)").bind(id, reporterId, subjectType, subjectId, why, now).run();
  try {
    await insertFlag(env, now, { kind: "report", subjectType: lot ? "lot" : "user", subjectId, userId: seller, signal: "suspicious_seller", note: "Suspicious seller reported: " + why, source: "report", reportId: id });
  } catch (_e) { /* the report row is saved either way */ }
  return { status: 201, body: { report: { id, status: "open" } } };
};

// ------------------------------------------------------------------ routes

export const handleInformRoutes = async ({ path, request, env, now, userIdFromRequest, isAdmin, json, rateAllow }) => {
  if (!path.startsWith("/api/inform/") && !path.startsWith("/api/admin/inform")) return null;
  const method = request.method;
  const needUser = async () => userIdFromRequest();

  if (path === "/api/inform/me" && method === "GET") {
    const uid = await needUser();
    if (!uid) return json({ error: "Sign in" }, 401);
    return json({ ...(await sellerView(env, now, uid)), report_phone: INFORM_REPORT_PHONE.number || null });
  }
  if (path === "/api/inform/info" && method === "POST") {
    const uid = await needUser();
    if (!uid) return json({ error: "Sign in" }, 401);
    if (rateAllow && !(await rateAllow(env, `inform:info:${uid}`, 20, 3600, now))) return json({ error: "Too many tries. Please wait a bit." }, 429);
    const row = await env.DB.prepare("SELECT user_id, contact_name, contact_phone, contact_provided_at FROM inform_sellers WHERE user_id = ? AND active = 1").bind(uid).first();
    if (!row) return json({ error: "Nothing to fill in right now." }, 404);
    const body = await request.json().catch(() => ({}));
    const v = validateContact(body);
    if (v.error) return json({ error: v.error }, 400);
    const changed = row.contact_provided_at && (row.contact_name !== v.value.name || row.contact_phone !== v.value.phone);
    await env.DB.prepare("UPDATE inform_sellers SET contact_name = ?, contact_phone = ?, contact_provided_at = ?, updated_at = ?, verification_status = CASE WHEN ? = 1 THEN 'pending' ELSE verification_status END WHERE user_id = ?")
      .bind(v.value.name, v.value.phone, now, now, changed ? 1 : 0, uid).run();
    await event(env, now, uid, "info_provided", changed ? "changed" : "first");
    await processSeller(env, now, uid, "stored", informEnforced(env), await ensureConfigSince(env, now));
    return json(await sellerView(env, now, uid));
  }
  if (path === "/api/inform/certify" && method === "POST") {
    const uid = await needUser();
    if (!uid) return json({ error: "Sign in" }, 401);
    const row = await env.DB.prepare("SELECT * FROM inform_sellers WHERE user_id = ? AND active = 1").bind(uid).first();
    if (!row) return json({ error: "Nothing to confirm right now." }, 404);
    await env.DB.prepare("UPDATE inform_sellers SET last_certified_at = ?, updated_at = ? WHERE user_id = ?").bind(now, now, uid).run();
    await event(env, now, uid, "certified", "Seller confirmed information is current");
    await processSeller(env, now, uid, "stored", informEnforced(env), await ensureConfigSince(env, now));
    return json(await sellerView(env, now, uid));
  }
  if (path === "/api/inform/disclosure" && method === "POST") {
    const uid = await needUser();
    if (!uid) return json({ error: "Sign in" }, 401);
    const row = await env.DB.prepare("SELECT disclosure_required FROM inform_sellers WHERE user_id = ? AND active = 1").bind(uid).first();
    if (!row || !row.disclosure_required) return json({ error: "Nothing to fill in right now." }, 404);
    const body = await request.json().catch(() => ({}));
    const v = validateDisclosure(body);
    if (v.error) return json({ error: v.error }, 400);
    const d = v.value;
    await env.DB.prepare(
      `UPDATE inform_sellers SET disc_name = ?, disc_line1 = ?, disc_city = ?, disc_state = ?, disc_zip = ?, disc_country = ?, disc_no_business_address = ?, disc_returns_address = ?,
         disc_phone = ?, disc_no_business_phone = ?, disc_provided_at = ?, updated_at = ? WHERE user_id = ?`
    ).bind(d.name, d.line1, d.city, d.state, d.zip, d.country, d.no_business_address ? 1 : 0, d.returns_address ? 1 : 0, d.phone, d.no_business_phone ? 1 : 0, now, now, uid).run();
    await event(env, now, uid, "disclosure_provided", null);
    await processSeller(env, now, uid, "stored", informEnforced(env), await ensureConfigSince(env, now));
    return json(await sellerView(env, now, uid));
  }
  if (path === "/api/inform/report-seller" && method === "POST") {
    const uid = await needUser();
    if (!uid) return json({ error: "Sign in to report a seller" }, 401);
    if (rateAllow && !(await rateAllow(env, `inform:report:${uid}`, 8, 3600, now))) return json({ error: "Too many reports. Please wait a bit." }, 429);
    const body = await request.json().catch(() => ({}));
    const res = await reportSeller(env, now, uid, { sellerId: body.seller_id, lotId: body.lot_id, note: body.note });
    return json(res.body, res.status);
  }
  if (path === "/api/admin/inform" && method === "GET") {
    const uid = await needUser();
    if (!uid) return json({ error: "Sign in" }, 401);
    if (!(await isAdmin(uid))) return json({ error: "Admin only" }, 403);
    return json(await adminOverview(env, now));
  }
  if (path === "/api/admin/inform/refresh" && method === "POST") {
    const uid = await needUser();
    if (!uid) return json({ error: "Sign in" }, 401);
    if (!(await isAdmin(uid))) return json({ error: "Admin only" }, 403);
    const r = await refreshInform(env, now);
    return json({ enforce: r.enforce, sellers: r.sellers });
  }
  const m = path.match(/^\/api\/admin\/inform\/([^/]+)\/restore$/);
  if (m && method === "POST") {
    const uid = await needUser();
    if (!uid) return json({ error: "Sign in" }, 401);
    if (!(await isAdmin(uid))) return json({ error: "Admin only" }, 403);
    const id = decodeURIComponent(m[1]);
    const row = await env.DB.prepare("SELECT user_id FROM inform_sellers WHERE user_id = ?").bind(id).first();
    if (!row) return json({ error: "Seller not found" }, 404);
    await lift(env, now, id, "Restored by an admin");
    await note(env, now, id, { title: "Selling is back on", body: "Your listings are live again. Please finish your seller information so it stays that way.", key: `inform_admin_restore:${id}:${now}` });
    return json({ ok: true });
  }
  return json({ error: "Not found" }, 404);
};

