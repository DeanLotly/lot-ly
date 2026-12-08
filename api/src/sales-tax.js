/**
 * Sales-tax groundwork (marketplace facilitator).
 *  - refreshSalesTax(): hourly cron. Totals Lot-ly's sales per buyer ship-to state, marks states approaching (80%) / crossed (100%)
 *    and records each move once in sales_tax_alerts. It never emails anyone.
 *  - Collection hook: applyOrderSalesTax() adds a "Sales tax" amount to a card order, from Stripe Tax, only for states an admin
 *    switched to "collecting". Inert unless SALES_TAX_ENABLED is on AND Stripe has its secrets (see stripe.js salesTaxEnabled).
 *  - Oklahoma notice and reporting (68 O.S. 1392-1396): the "not collected" notice and the yearly report exports.
 * Thresholds and the pure maths live in shared/sales-tax.js.
 */
import {
  COUNTED_STATUSES, STATE_THRESHOLDS, trackedStates, thresholdFor, canCollectIn, stateCodeOf, evaluateState, STATUS_RANK,
  yearStarts, ROLLING_SECONDS, OK_CODE, OK_NOTICE_TEXT, OK_NOTICE_MORE, okNoticeApplies, toCsv,
} from "../../shared/sales-tax.js";
import { salesTaxEnabled, createTaxCalculation, createTaxTransaction, createTaxReversal } from "./stripe.js";

const IN_COUNTED = `(${COUNTED_STATUSES.map((s) => `'${s}'`).join(",")})`;
const money = (cents) => (Number(cents || 0) / 100).toFixed(2);

// ------------------------------------------------------------------ tracking

/** Per-state totals from the orders table. Demo and QA accounts never count. Pickup orders have no ship-to state and are left out. */
export async function aggregateSales(env, now) {
  const { cy, py } = yearStarts(now);
  const r12From = now - ROLLING_SECONDS;
  const floor = Math.min(py, r12From);
  const { results } = await env.DB.prepare(
    `SELECT UPPER(TRIM(o.ship_state)) AS st,
        SUM(CASE WHEN o.created_at >= ? THEN o.total - COALESCE(o.tax, 0) ELSE 0 END) AS g12, SUM(CASE WHEN o.created_at >= ? THEN 1 ELSE 0 END) AS n12,
        SUM(CASE WHEN o.created_at >= ? THEN o.total - COALESCE(o.tax, 0) ELSE 0 END) AS gcy, SUM(CASE WHEN o.created_at >= ? THEN 1 ELSE 0 END) AS ncy,
        SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN o.total - COALESCE(o.tax, 0) ELSE 0 END) AS gpy, SUM(CASE WHEN o.created_at >= ? AND o.created_at < ? THEN 1 ELSE 0 END) AS npy
       FROM orders o
       JOIN users bu ON bu.id = o.buyer_id JOIN users su ON su.id = o.seller_id
      WHERE o.ship_state IS NOT NULL AND o.created_at >= ? AND o.status IN ${IN_COUNTED}
        AND COALESCE(bu.is_demo, 0) = 0 AND COALESCE(su.is_demo, 0) = 0 AND COALESCE(bu.is_qa, 0) = 0 AND COALESCE(su.is_qa, 0) = 0
      GROUP BY UPPER(TRIM(o.ship_state))`
  ).bind(r12From, r12From, cy, cy, py, cy, py, cy, floor).all();
  const out = new Map();
  for (const r of results || []) {
    const code = stateCodeOf(r.st);
    if (!code) continue;
    const b = out.get(code) || { r12: { cents: 0, orders: 0 }, cy: { cents: 0, orders: 0 }, py: { cents: 0, orders: 0 } };
    b.r12.cents += Number(r.g12) || 0; b.r12.orders += Number(r.n12) || 0;
    b.cy.cents += Number(r.gcy) || 0; b.cy.orders += Number(r.ncy) || 0;
    b.py.cents += Number(r.gpy) || 0; b.py.orders += Number(r.npy) || 0;
    out.set(code, b);
  }
  return out;
}

/**
 * Cron (hourly): refresh the per-state table and record alerts. A state's status only moves up (ok -> approaching -> crossed);
 * once crossed it stays crossed until a person decides otherwise, because the duty to register doesn't end when sales dip.
 * Returns { updated, alerts: [{state, kind}] }.
 */
export async function refreshSalesTax(env, now) {
  const sums = await aggregateSales(env, now);
  const states = trackedStates();
  await env.DB.batch(states.map((s) => env.DB.prepare("INSERT OR IGNORE INTO sales_tax_states (state, updated_at) VALUES (?, ?)").bind(s.code, now)));
  const { results: existing } = await env.DB.prepare("SELECT * FROM sales_tax_states").all();
  const have = new Map((existing || []).map((r) => [r.state, r]));
  const stmts = [];
  const alerts = [];
  for (const rule of states) {
    const row = have.get(rule.code) || {};
    const b = sums.get(rule.code) || { r12: { cents: 0, orders: 0 }, cy: { cents: 0, orders: 0 }, py: { cents: 0, orders: 0 } };
    const ev = evaluateState(rule, b);
    const prevRank = STATUS_RANK[row.status] || 0;
    const status = STATUS_RANK[ev.status] > prevRank ? ev.status : (row.status || "ok");
    const moved = STATUS_RANK[status] > prevRank;
    const approachingAt = row.approaching_at || (moved && STATUS_RANK[status] >= 1 ? now : null);
    const crossedAt = row.crossed_at || (moved && status === "crossed" ? now : null);
    const same = Number(row.gross_r12) === b.r12.cents && Number(row.orders_r12) === b.r12.orders && Number(row.gross_cy) === b.cy.cents && Number(row.orders_cy) === b.cy.orders
      && Number(row.gross_py) === b.py.cents && Number(row.orders_py) === b.py.orders && !moved && Math.abs((Number(row.pct) || 0) - ev.pct) < 0.05;
    if (same) continue;
    stmts.push(env.DB.prepare(
      `UPDATE sales_tax_states SET gross_r12 = ?, orders_r12 = ?, gross_cy = ?, orders_cy = ?, gross_py = ?, orders_py = ?, status = ?, pct = ?, basis = ?,
         approaching_at = ?, crossed_at = ?, updated_at = ? WHERE state = ?`
    ).bind(b.r12.cents, b.r12.orders, b.cy.cents, b.cy.orders, b.py.cents, b.py.orders, status, ev.pct, ev.basis, approachingAt, crossedAt, now, rule.code));
    if (moved) {
      // Record the highest level reached. A jump straight to crossed records "crossed" (and "approaching" is implied by approaching_at).
      const kind = status;
      stmts.push(env.DB.prepare(
        "INSERT OR IGNORE INTO sales_tax_alerts (id, state, kind, gross_cents, orders, basis, pct, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(crypto.randomUUID(), rule.code, kind, ev.cents, ev.orders, ev.basis, ev.pct, now));
      if (kind === "crossed" && prevRank === 0) {
        stmts.push(env.DB.prepare(
          "INSERT OR IGNORE INTO sales_tax_alerts (id, state, kind, gross_cents, orders, basis, pct, created_at) VALUES (?, ?, 'approaching', ?, ?, ?, ?, ?)"
        ).bind(crypto.randomUUID(), rule.code, ev.cents, ev.orders, ev.basis, ev.pct, now));
      }
      alerts.push({ state: rule.code, kind });
    }
  }
  for (let i = 0; i < stmts.length; i += 40) await env.DB.batch(stmts.slice(i, i + 40));
  await stampOkNotices(env, now);
  return { updated: stmts.length, alerts };
}

// ------------------------------------------------------------------ switches and public info

export const getStateRows = async (env) => {
  const { results } = await env.DB.prepare("SELECT * FROM sales_tax_states").all();
  return results || [];
};
const getRow = (env, code) => env.DB.prepare("SELECT * FROM sales_tax_states WHERE state = ?").bind(code).first();

/** Is Lot-ly actually adding tax in this state right now? The admin switch AND the Stripe Tax flag with keys. */
export const collectingNow = (env, row) => !!row && !!row.collecting && canCollectIn(row.state) && salesTaxEnabled(env);

/** Set a state's collecting switch. Returns { ok, error?, inert }. Refuses states with no state sales tax. */
export async function setCollecting(env, now, adminId, stateRaw, on) {
  const code = stateCodeOf(stateRaw);
  if (!code) return { ok: false, error: "Unknown state" };
  if (!canCollectIn(code)) {
    const t = thresholdFor(code);
    return { ok: false, error: t && t.kind === "local_only" ? "Alaska has no state sales tax. Local rules are handled through the Alaska Remote Seller Sales Tax Commission." : "That state has no statewide sales tax." };
  }
  await env.DB.prepare("INSERT OR IGNORE INTO sales_tax_states (state, updated_at) VALUES (?, ?)").bind(code, now).run();
  await env.DB.prepare("UPDATE sales_tax_states SET collecting = ?, collecting_changed_at = ?, collecting_changed_by = ?, updated_at = ? WHERE state = ?").bind(on ? 1 : 0, now, adminId || null, now, code).run();
  return { ok: true, state: code, collecting: !!on, inert: !salesTaxEnabled(env) };
}

let publicMemo = { at: 0, value: null };
export const _resetPublicMemo = () => { publicMemo = { at: 0, value: null }; };

/** What checkout needs to know, for everyone: which states get the Oklahoma-style notice, which add tax. Memoised for a minute. */
export async function publicSalesTax(env, now) {
  if (publicMemo.value && Date.now() - publicMemo.at < 60_000) return publicMemo.value;
  let rows = [];
  try { rows = await getStateRows(env); } catch (_e) { rows = []; }
  const ok = rows.find((r) => r.state === OK_CODE);
  const value = {
    notice_states: ok && okNoticeApplies(ok, OK_CODE, collectingNow(env, ok)) ? [OK_CODE] : [],
    collecting_states: rows.filter((r) => collectingNow(env, r)).map((r) => r.state),
    notice_text: OK_NOTICE_TEXT,
    notice_more: OK_NOTICE_MORE,
  };
  publicMemo = { at: Date.now(), value };
  return value;
}

// ------------------------------------------------------------------ Oklahoma notice stamping and reports

/** Mark Oklahoma orders placed since the threshold was crossed as "notice given". They are the orders in the yearly reports. */
export async function stampOkNotices(env, now) {
  const ok = await getRow(env, OK_CODE);
  if (!ok || !okNoticeApplies(ok, OK_CODE, collectingNow(env, ok)) || !ok.crossed_at) return 0;
  const r = await env.DB.prepare(
    `UPDATE orders SET tax_notice = 1 WHERE tax_notice = 0 AND UPPER(TRIM(ship_state)) = 'OK' AND status NOT IN ('awaiting_checkout', 'cancelled') AND COALESCE(checkout_completed_at, created_at) >= ?`
  ).bind(ok.crossed_at).run();
  return (r.meta && r.meta.changes) || 0;
}

const reportYear = (raw, now) => {
  const y = parseInt(raw, 10);
  return y >= 2024 && y <= 2100 ? y : yearStarts(now).year - 1;
};

/** Orders that got the notice in a calendar year (UTC), with purchaser and seller details. Cancelled and refunded orders are left out. */
async function okReportOrders(env, now, year) {
  await stampOkNotices(env, now);
  const from = Date.UTC(year, 0, 1) / 1000;
  const to = Date.UTC(year + 1, 0, 1) / 1000;
  const { results } = await env.DB.prepare(
    `SELECT o.id, o.created_at, o.amount, o.fee, o.shipping, o.total, o.buyer_id, o.seller_id, o.item_count,
        o.ship_name, o.ship_line1, o.ship_line2, o.ship_city, o.ship_state, o.ship_zip,
        bu.name AS buyer_name, bu.email AS buyer_email, su.name AS seller_name, su.username AS seller_username, l.title, l.category
       FROM orders o JOIN users bu ON bu.id = o.buyer_id JOIN users su ON su.id = o.seller_id JOIN lots l ON l.id = o.lot_id
      WHERE o.tax_notice = 1 AND o.created_at >= ? AND o.created_at < ? AND o.status IN ${IN_COUNTED}
      ORDER BY o.buyer_id, o.created_at LIMIT 20000`
  ).bind(from, to).all();
  return results || [];
}

const dateOf = (t) => new Date(Number(t) * 1000).toISOString().slice(0, 10);
const addr = (o) => [o.ship_line1, o.ship_line2, o.ship_city, o.ship_state, o.ship_zip].filter(Boolean).join(", ");

/**
 * kind "buyers": one row per Oklahoma purchaser, the data the yearly Tax Commission report (68 O.S. 1395) asks for.
 * kind "lines": one row per order, the by-date list each purchaser gets by January 31 (68 O.S. 1394).
 */
export async function okReportCsv(env, now, { year, kind }) {
  const y = reportYear(year, now);
  const rows = await okReportOrders(env, now, y);
  if (kind === "lines") {
    return { year: y, rows: rows.length, csv: toCsv(
      ["purchaser_name", "purchaser_email", "delivery_address", "order_date", "order_id", "item", "category", "item_price_usd", "buyer_protection_fee_usd", "shipping_usd", "total_usd", "seller"],
      rows.map((o) => [o.buyer_name || o.ship_name, o.buyer_email, addr(o), dateOf(o.created_at), o.id, o.title, o.category, money(o.amount), money(o.fee), money(o.shipping), money(o.total), o.seller_name || o.seller_username]) ) };
  }
  const by = new Map();
  for (const o of rows) {
    const cur = by.get(o.buyer_id) || { o, total: 0, orders: 0, sellers: new Set() };
    cur.total += Number(o.total) || 0; cur.orders += 1; cur.sellers.add(o.seller_name || o.seller_username || "");
    by.set(o.buyer_id, cur);
  }
  return { year: y, rows: by.size, csv: toCsv(
    ["purchaser_name", "billing_address", "mailing_address", "oklahoma_delivery_address", "purchaser_email", "orders", "aggregate_purchases_usd", "sellers"],
    [...by.values()].map(({ o, total, orders, sellers }) => [o.buyer_name || o.ship_name, "", "", addr(o), o.buyer_email, orders, money(total), [...sellers].filter(Boolean).join("; ")]) ) };
}

// ------------------------------------------------------------------ checkout hook (Stripe Tax)

/**
 * Called when a card payment page is about to be created. When the buyer's state is switched to collecting and Stripe Tax is on,
 * asks Stripe for the tax, stores it on the order and adds it to the total. Everything else (no keys, flag off, state not
 * collecting, pickup, no address) returns the order untouched.
 * Seller payouts are untouched: the transfer is item + shipping only, so the tax stays with the platform.
 * Returns { ok: true, order } or { ok: false, error } (we refuse to take payment without tax when it should be collected).
 */
export async function applyOrderSalesTax(env, now, order, deps = {}) {
  if (!salesTaxEnabled(env)) return { ok: true, order };
  const code = stateCodeOf(order.ship_state);
  const row = code && canCollectIn(code) ? await getRow(env, code) : null;
  const base = Number(order.total) - (Number(order.tax) || 0);
  if (!code || !order.ship_line1 || !row || !collectingNow(env, row)) {
    if (Number(order.tax) > 0) { // the switch was turned off after an earlier attempt: drop the old tax
      await env.DB.prepare("UPDATE orders SET tax = 0, total = ?, tax_calc_id = NULL, tax_state = NULL, updated_at = ? WHERE id = ? AND status = 'awaiting_payment'").bind(base, now, order.id).run();
      return { ok: true, order: { ...order, tax: 0, total: base } };
    }
    return { ok: true, order };
  }
  const calc = await createTaxCalculation(env, {
    orderId: order.id, amount: order.amount, fee: order.fee, shipping: order.shipping,
    address: { line1: order.ship_line1, line2: order.ship_line2, city: order.ship_city, state: code, zip: order.ship_zip, country: order.ship_country || "US" },
  }, deps.stripeOpts || {});
  if (!calc.ok || !calc.data || typeof calc.data.tax_amount_exclusive !== "number") return { ok: false, error: "We couldn't work out sales tax for your address just now. Please try again in a moment." };
  const tax = Math.max(0, Math.round(calc.data.tax_amount_exclusive));
  const total = base + tax;
  const upd = await env.DB.prepare(
    "UPDATE orders SET tax = ?, tax_state = ?, tax_calc_id = ?, total = ?, updated_at = ? WHERE id = ? AND status = 'awaiting_payment' AND COALESCE(payment_status, '') != 'paid'"
  ).bind(tax, code, calc.data.id || null, total, now, order.id).run();
  if (!upd.meta.changes) return { ok: false, error: "This order can't take a payment right now." };
  return { ok: true, order: { ...order, tax, total, tax_state: code, tax_calc_id: calc.data.id || null } };
}

/** After payment: give Stripe the transaction so its tax reports and filing see it. Best effort; a retry is safe (idempotent). */
export async function recordTaxTransaction(env, now, order, deps = {}) {
  if (!salesTaxEnabled(env) || !(Number(order.tax) > 0) || !order.tax_calc_id || order.tax_txn_id) return false;
  const r = await createTaxTransaction(env, { orderId: order.id, calculationId: order.tax_calc_id }, deps.stripeOpts || {});
  if (!r.ok || !r.data || !r.data.id) return false;
  await env.DB.prepare("UPDATE orders SET tax_txn_id = ?, updated_at = ? WHERE id = ?").bind(r.data.id, now, order.id).run();
  return true;
}

/** After a refund: reverse the whole Stripe Tax transaction. Best effort. */
export async function reverseTaxTransaction(env, order, deps = {}) {
  if (!salesTaxEnabled(env) || !order || !order.tax_txn_id) return false;
  const r = await createTaxReversal(env, { orderId: order.id, transactionId: order.tax_txn_id }, deps.stripeOpts || {});
  return !!r.ok;
}

// ------------------------------------------------------------------ admin overview and routes

const shapeState = (rule, row) => ({
  state: rule.code, name: rule.name, kind: rule.kind,
  threshold: rule.kind === "no_tax" ? null : { dollars: rule.dollars, transactions: rule.txns, logic: rule.logic, period: rule.period },
  confidence: rule.confidence, source: rule.source, note: rule.note,
  status: (row && row.status) || "ok", pct: Number(row && row.pct) || 0, basis: (row && row.basis) || null,
  gross_r12: Number(row && row.gross_r12) || 0, orders_r12: Number(row && row.orders_r12) || 0,
  gross_cy: Number(row && row.gross_cy) || 0, orders_cy: Number(row && row.orders_cy) || 0,
  gross_py: Number(row && row.gross_py) || 0, orders_py: Number(row && row.orders_py) || 0,
  approaching_at: (row && row.approaching_at) || null, crossed_at: (row && row.crossed_at) || null,
  collecting: !!(row && row.collecting), can_collect: canCollectIn(rule.code),
  mode: rule.code === OK_CODE ? ((row && row.collecting) ? "collect" : "notice_and_reporting") : null,
  updated_at: (row && row.updated_at) || null,
});

export async function adminOverview(env, now) {
  const rows = await getStateRows(env);
  const by = new Map(rows.map((r) => [r.state, r]));
  const { results: alerts } = await env.DB.prepare("SELECT * FROM sales_tax_alerts ORDER BY (acked_at IS NOT NULL), created_at DESC LIMIT 60").all();
  const states = STATE_THRESHOLDS.map((t) => shapeState(t, by.get(t.code)));
  const order = { crossed: 0, approaching: 1, ok: 2 };
  states.sort((a, b) => (order[a.status] - order[b.status]) || (b.pct - a.pct) || a.name.localeCompare(b.name));
  return {
    sales_tax_enabled: salesTaxEnabled(env),
    note: salesTaxEnabled(env) ? null : "Sales-tax collection is off (it needs Stripe keys and SALES_TAX_ENABLED). Tracking and alerts still run.",
    ok_notice_active: okNoticeApplies(by.get(OK_CODE), OK_CODE, collectingNow(env, by.get(OK_CODE))),
    states, alerts: (alerts || []).map((a) => ({ id: a.id, state: a.state, kind: a.kind, gross_cents: a.gross_cents, orders: a.orders, pct: a.pct, created_at: a.created_at, acked_at: a.acked_at })),
    generated_at: now,
  };
}

/** Routes: GET /api/sales-tax/public; admin: GET /api/admin/sales-tax, POST .../state, POST .../alerts/ack, GET .../ok-report. */
export async function handleSalesTaxRoutes({ path, request, url, env, now, userIdFromRequest, isAdmin, json, cors }) {
  if (path === "/api/sales-tax/public" && request.method === "GET") return json(await publicSalesTax(env, now), 200, { "Cache-Control": "public, max-age=60" });
  if (!path.startsWith("/api/admin/sales-tax")) return null;
  const userId = await userIdFromRequest();
  if (!userId || !(await isAdmin(userId))) return json({ error: "Admin only" }, 403);
  if (path === "/api/admin/sales-tax" && request.method === "GET") return json(await adminOverview(env, now));
  if (path === "/api/admin/sales-tax/refresh" && request.method === "POST") { const r = await refreshSalesTax(env, now); _resetPublicMemo(); return json({ ok: true, ...r }); }
  if (path === "/api/admin/sales-tax/state" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    if (typeof body.collecting !== "boolean") return json({ error: "Send collecting: true or false" }, 400);
    const r = await setCollecting(env, now, userId, body.state, body.collecting);
    if (!r.ok) return json({ error: r.error }, 400);
    _resetPublicMemo();
    return json({ ...r, note: r.inert && r.collecting ? "Saved. Nothing is collected until Stripe keys are set and sales-tax collection is turned on." : null });
  }
  if (path === "/api/admin/sales-tax/alerts/ack" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    if (body.id) await env.DB.prepare("UPDATE sales_tax_alerts SET acked_at = ?, acked_by = ? WHERE id = ? AND acked_at IS NULL").bind(now, userId, String(body.id)).run();
    else await env.DB.prepare("UPDATE sales_tax_alerts SET acked_at = ?, acked_by = ? WHERE acked_at IS NULL").bind(now, userId).run();
    return json({ ok: true });
  }
  if (path === "/api/admin/sales-tax/ok-report" && request.method === "GET") {
    const kind = url.searchParams.get("kind") === "lines" ? "lines" : "buyers";
    const out = await okReportCsv(env, now, { year: url.searchParams.get("year"), kind });
    return new Response(out.csv, { status: 200, headers: { ...cors, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="oklahoma-${kind}-${out.year}.csv"`, "Cache-Control": "private, no-store", "X-Report-Rows": String(out.rows) } });
  }
  return json({ error: "Not found" }, 404);
}
