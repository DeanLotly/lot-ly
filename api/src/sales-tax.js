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
  COUNTED_STATUSES, STATE_THRESHOLDS, trackedStates, thresholdFor, canCollectIn, collectByChoice, stateCodeOf, evaluateState, STATUS_RANK,
  yearStarts, ROLLING_SECONDS, OK_CODE, OK_NOTICE_TEXT, OK_NOTICE_MORE, okNoticeApplies, toCsv,
} from "../../shared/sales-tax.js";
import { salesTaxEnabled, stripeConfigured, stripeEnabled, createTaxCalculation, createTaxTransaction, createTaxReversal, listTaxRegistrations } from "./stripe.js";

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

/**
 * Sales tax now applies to every order shipped to a state that has sales tax (Levi, Dec 8), regardless of thresholds.
 * Each state has an admin choice (collect_override): NULL = the default (collect), 1 = collect, 0 = don't collect.
 * Oklahoma with 0 = notice and reporting.
 */
const overrideOf = (row) => (row && row.collect_override !== undefined ? row.collect_override : null);
export const choiceCollects = (code, row) => collectByChoice(code, overrideOf(row));
/** The choice says collect AND Stripe Tax can be used right now (flag on and keys present). */
export const collectingNow = (env, row, code = row && row.state) => !!code && choiceCollects(code, row) && salesTaxEnabled(env);
const noticeModeOf = (code, row) => code === OK_CODE && !choiceCollects(code, row);

/**
 * Set a state's choice. `on` true = collect, false = don't collect (Oklahoma: notice and reporting). Refuses states with no sales tax.
 * opts.default = true puts the state back to the default (collect).
 */
export async function setCollecting(env, now, adminId, stateRaw, on, opts = {}) {
  const code = stateCodeOf(stateRaw);
  if (!code) return { ok: false, error: "Unknown state" };
  if (!canCollectIn(code)) return { ok: false, error: "That state has no statewide or local sales tax." };
  await env.DB.prepare("INSERT OR IGNORE INTO sales_tax_states (state, updated_at) VALUES (?, ?)").bind(code, now).run();
  const value = opts.default ? null : (on ? 1 : 0);
  await env.DB.prepare("UPDATE sales_tax_states SET collect_override = ?, collecting_changed_at = ?, collecting_changed_by = ?, updated_at = ? WHERE state = ?").bind(value, now, adminId || null, now, code).run();
  const collects = collectByChoice(code, value);
  return { ok: true, state: code, collecting: collects, notice_mode: code === OK_CODE && !collects, inert: !salesTaxEnabled(env) };
}

let publicMemo = { at: 0, value: null };
export const _resetPublicMemo = () => { publicMemo = { at: 0, value: null }; };

/**
 * What checkout needs to know, for everyone. `active` is true only when sales tax is really being collected (flag on and Stripe keys
 * present); while false the site behaves exactly as before. Memoised for a minute.
 */
export async function publicSalesTax(env, now) {
  if (publicMemo.value && Date.now() - publicMemo.at < 60_000) return publicMemo.value;
  let rows = [];
  try { rows = await getStateRows(env); } catch (_e) { rows = []; }
  const by = new Map(rows.map((r) => [r.state, r]));
  const active = salesTaxEnabled(env);
  const ok = by.get(OK_CODE);
  const value = {
    active,
    notice_states: active && okNoticeApplies({ ...(ok || {}), notice_mode: noticeModeOf(OK_CODE, ok) }, OK_CODE, collectingNow(env, ok, OK_CODE)) ? [OK_CODE] : [],
    // States that add tax when active: every state with sales tax that the admin hasn't switched off (Alaska included: Stripe returns $0 where no local tax applies).
    collecting_states: active ? STATE_THRESHOLDS.filter((t) => t.kind !== "no_tax" && choiceCollects(t.code, by.get(t.code))).map((t) => t.code) : [],
    no_tax_states: STATE_THRESHOLDS.filter((t) => t.kind === "no_tax").map((t) => t.code),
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
  if (!ok || !okNoticeApplies({ ...ok, notice_mode: noticeModeOf(OK_CODE, ok) }, OK_CODE, collectingNow(env, ok, OK_CODE)) || !ok.crossed_at) return 0;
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

export const TAX_FAIL_MESSAGE = "We couldn't work out sales tax for your address just now, so we didn't start the payment. Please try again in a moment.";
export const TAX_NO_ADDRESS_MESSAGE = "We need the delivery address to work out sales tax. Please add it and try again.";
const flagOn = (env) => ["true", "1", "yes"].includes(String((env && env.SALES_TAX_ENABLED) || "").toLowerCase().trim());

/** Where the tax is worked out for an order: the ship-to address, or for local pickup the seller's ship-from address when it has a state. */
async function taxPlaceFor(env, order) {
  if (order.shipping_type === "pickup") {
    const u = await env.DB.prepare("SELECT ship_from_line1, ship_from_line2, ship_from_city, ship_from_state, ship_from_zip FROM users WHERE id = ?").bind(order.seller_id).first();
    const code = u && stateCodeOf(u.ship_from_state);
    if (!code) return { pickupUnknown: true };
    return { code, pickup: true, address: { line1: u.ship_from_line1 || "", line2: u.ship_from_line2 || "", city: u.ship_from_city || "", state: code, zip: u.ship_from_zip || "", country: "US" } };
  }
  const code = stateCodeOf(order.ship_state);
  if (!code) return { missing: true };
  return { code, address: { line1: order.ship_line1 || "", line2: order.ship_line2 || "", city: order.ship_city || "", state: code, zip: order.ship_zip || "", country: order.ship_country || "US" } };
}

/**
 * Called when a card payment page is about to be created. Tax is collected on every order shipped to a state that has sales tax
 * (the admin can switch a state off). Asks Stripe Tax for the amount, stores it on the order and adds it to the total.
 * Seller payouts are untouched: the transfer is item + shipping only, so the tax stays with the platform.
 * Returns { ok: true, order } or { ok: false, error }: we refuse to take payment without tax when it should be collected.
 *  - flag off: nothing happens (an admin kill switch).
 *  - flag on but no Stripe keys: refuse, with a calm message.
 *  - Stripe Tax fails: refuse, with a calm message.
 *  - no-tax state (OR, MT, NH, DE), or a state switched off, or a pickup with no known pickup state: no tax line.
 */
export async function applyOrderSalesTax(env, now, order, deps = {}) {
  if (!flagOn(env)) return { ok: true, order };            // kill switch
  if (!stripeEnabled(env)) return { ok: true, order };     // pre-Stripe checkout: nothing changes
  const base = Number(order.total) - (Number(order.tax) || 0);
  const clearTax = async () => {
    if (Number(order.tax) > 0 || order.tax_mode) {
      await env.DB.prepare("UPDATE orders SET tax = 0, total = ?, tax_calc_id = NULL, tax_state = NULL, tax_mode = NULL, updated_at = ? WHERE id = ? AND status = 'awaiting_payment'").bind(base, now, order.id).run();
      return { ok: true, order: { ...order, tax: 0, total: base, tax_mode: null } };
    }
    return { ok: true, order };
  };
  const place = await taxPlaceFor(env, order);
  const row = place.code && canCollectIn(place.code) ? await getRow(env, place.code) : null;
  if (!place.code || !choiceCollects(place.code, row)) return clearTax();
  if (place.missing) return { ok: false, error: TAX_NO_ADDRESS_MESSAGE };
  const calc = await createTaxCalculation(env, {
    orderId: order.id, amount: order.amount, fee: order.fee, shipping: order.shipping, address: place.address,
  }, deps.stripeOpts || {});
  if (!calc.ok || !calc.data || typeof calc.data.tax_amount_exclusive !== "number") return { ok: false, error: TAX_FAIL_MESSAGE };
  const tax = Math.max(0, Math.round(calc.data.tax_amount_exclusive));
  const total = base + tax;
  const upd = await env.DB.prepare(
    "UPDATE orders SET tax = ?, tax_state = ?, tax_calc_id = ?, tax_mode = 'collected', total = ?, updated_at = ? WHERE id = ? AND status = 'awaiting_payment' AND COALESCE(payment_status, '') != 'paid'"
  ).bind(tax, place.code, calc.data.id || null, total, now, order.id).run();
  if (!upd.meta.changes) return { ok: false, error: "This order can't take a payment right now." };
  return { ok: true, order: { ...order, tax, total, tax_state: place.code, tax_mode: "collected", tax_calc_id: calc.data.id || null } };
}

/**
 * Checkout preview: the "Sales tax" line before the buyer pays. `input` = { amount, fee, shipping, state, line1, line2, city, zip, pickup, seller_id }.
 * status: "inactive" (tax not live: show nothing new), "needs_address", "none" (no-tax state or switched off), "calculated".
 */
export async function quoteSalesTax(env, now, userId, input, deps = {}) {
  if (!salesTaxEnabled(env)) return { status: "inactive" };
  let place;
  if (input.pickup) {
    const u = input.seller_id ? await env.DB.prepare("SELECT ship_from_line1, ship_from_line2, ship_from_city, ship_from_state, ship_from_zip FROM users WHERE id = ?").bind(input.seller_id).first() : null;
    const code = u && stateCodeOf(u.ship_from_state);
    if (!code) return { status: "none", reason: "pickup_state_unknown" };
    place = { code, address: { line1: u.ship_from_line1 || "", city: u.ship_from_city || "", state: code, zip: u.ship_from_zip || "", country: "US" } };
  } else {
    const code = stateCodeOf(input.state);
    if (!code || !input.zip) return { status: "needs_address" };
    place = { code, address: { line1: input.line1 || "", line2: input.line2 || "", city: input.city || "", state: code, zip: input.zip, country: "US" } };
  }
  const row = canCollectIn(place.code) ? await getRow(env, place.code) : null;
  if (!choiceCollects(place.code, row)) {
    const okNotice = place.code === OK_CODE && row && row.status === "crossed";
    return { status: "none", state: place.code, ok_notice: !!okNotice };
  }
  const calc = await createTaxCalculation(env, { amount: input.amount, fee: input.fee, shipping: input.shipping, address: place.address }, deps.stripeOpts || {});
  if (!calc.ok || !calc.data || typeof calc.data.tax_amount_exclusive !== "number") return { status: "unavailable" };
  return { status: "calculated", state: place.code, tax: Math.max(0, Math.round(calc.data.tax_amount_exclusive)) };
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

// ------------------------------------------------------------------ Stripe registrations (admin warning)

const REG_FRESH_SEC = 6 * 3600;
/**
 * Ask Stripe which US states Lot-ly is registered to collect in, and remember it per state. No-op (and no Stripe call) until Stripe keys
 * and the sales-tax flag are on. Never throws.
 */
export async function refreshRegistrations(env, now, deps = {}) {
  if (!salesTaxEnabled(env)) return { checked: false, reason: "no_keys" };
  const r = await listTaxRegistrations(env, deps.stripeOpts || {});
  if (!r.ok || !r.data || !Array.isArray(r.data.data)) return { checked: false, reason: "stripe_error" };
  const registered = new Set();
  for (const reg of r.data.data) {
    if (String(reg.country || "").toUpperCase() !== "US") continue;
    const st = reg.country_options && reg.country_options.us && reg.country_options.us.state;
    if (st && (reg.status || "active") === "active") registered.add(String(st).toUpperCase());
  }
  const stmts = STATE_THRESHOLDS.filter((t) => t.kind !== "no_tax").map((t) => env.DB.prepare(
    "INSERT INTO sales_tax_states (state, stripe_registered, stripe_checked_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(state) DO UPDATE SET stripe_registered = excluded.stripe_registered, stripe_checked_at = excluded.stripe_checked_at"
  ).bind(t.code, registered.has(t.code) ? 1 : 0, now, now));
  for (let i = 0; i < stmts.length; i += 40) await env.DB.batch(stmts.slice(i, i + 40));
  return { checked: true, registered: [...registered].sort() };
}

const REGISTRATION_STEPS = [
  "Add your Stripe keys and turn on card payments.",
  "In Stripe, open Tax and turn on Stripe Tax (it needs a business address on file).",
  "Register with each state that has sales tax, then add that registration in Stripe Tax. Registrations take days to weeks, so start early.",
  "Check this tab: any state that collects but isn't registered in Stripe shows a warning.",
  "Test one order in each state with Stripe's test mode before real buyers pay.",
];

const shapeState = (rule, row, env) => {
  const collects = choiceCollects(rule.code, row);
  const checked = !!(row && row.stripe_checked_at);
  const registered = checked ? !!row.stripe_registered : null;
  return {
    state: rule.code, name: rule.name, kind: rule.kind,
    threshold: rule.kind === "no_tax" ? null : { dollars: rule.dollars, transactions: rule.txns, logic: rule.logic, period: rule.period },
    confidence: rule.confidence, source: rule.source, note: rule.note,
    status: (row && row.status) || "ok", pct: Number(row && row.pct) || 0, basis: (row && row.basis) || null,
    gross_r12: Number(row && row.gross_r12) || 0, orders_r12: Number(row && row.orders_r12) || 0,
    gross_cy: Number(row && row.gross_cy) || 0, orders_cy: Number(row && row.orders_cy) || 0,
    gross_py: Number(row && row.gross_py) || 0, orders_py: Number(row && row.orders_py) || 0,
    approaching_at: (row && row.approaching_at) || null, crossed_at: (row && row.crossed_at) || null,
    collects,                                   // the admin's choice (default: collect)
    collecting: collects,                       // old name, same meaning
    is_default: overrideOf(row) === null || overrideOf(row) === undefined,
    can_collect: canCollectIn(rule.code),
    live: collectingNow(env, row, rule.code),   // collecting right now (needs Stripe keys)
    stripe_registered: registered,              // null = not checked yet
    stripe_checked_at: (row && row.stripe_checked_at) || null,
    warn_unregistered: collects && rule.kind !== "no_tax" && registered === false,
    mode: rule.code === OK_CODE ? (collects ? "collect" : "notice_and_reporting") : null,
    updated_at: (row && row.updated_at) || null,
  };
};

export async function adminOverview(env, now, deps = {}) {
  let rows = await getStateRows(env);
  if (salesTaxEnabled(env)) {
    const newest = Math.max(0, ...rows.map((r) => Number(r.stripe_checked_at) || 0));
    if (now - newest > REG_FRESH_SEC) { try { await refreshRegistrations(env, now, deps); rows = await getStateRows(env); } catch (_e) { /* keep what we have */ } }
  }
  const by = new Map(rows.map((r) => [r.state, r]));
  const { results: alerts } = await env.DB.prepare("SELECT * FROM sales_tax_alerts ORDER BY (acked_at IS NOT NULL), created_at DESC LIMIT 60").all();
  const states = STATE_THRESHOLDS.map((t) => shapeState(t, by.get(t.code), env));
  const order = { crossed: 0, approaching: 1, ok: 2 };
  states.sort((a, b) => (order[a.status] - order[b.status]) || (b.pct - a.pct) || a.name.localeCompare(b.name));
  const ok = by.get(OK_CODE);
  const warn = states.filter((s) => s.warn_unregistered).map((s) => s.state);
  return {
    sales_tax_enabled: salesTaxEnabled(env),
    flag_on: flagOn(env),
    stripe_keys_present: stripeConfigured(env),
    note: salesTaxEnabled(env) ? null : "Sales tax is not being collected yet (Stripe keys aren't set). Checkout works as it does today. Threshold tracking is for information only.",
    registrations_checked: states.some((s) => s.stripe_checked_at),
    unregistered_states: warn,
    registration_steps: REGISTRATION_STEPS,
    ok_notice_active: okNoticeApplies({ ...(ok || {}), notice_mode: noticeModeOf(OK_CODE, ok) }, OK_CODE, collectingNow(env, ok, OK_CODE)),
    states, alerts: (alerts || []).map((a) => ({ id: a.id, state: a.state, kind: a.kind, gross_cents: a.gross_cents, orders: a.orders, pct: a.pct, created_at: a.created_at, acked_at: a.acked_at })),
    generated_at: now,
  };
}

/** Routes: GET /api/sales-tax/public, POST /api/sales-tax/quote (signed in); admin: GET /api/admin/sales-tax, POST .../state, POST .../alerts/ack, GET .../ok-report. */
export async function handleSalesTaxRoutes({ path, request, url, env, now, userIdFromRequest, isAdmin, json, cors, rateAllow }) {
  if (path === "/api/sales-tax/public" && request.method === "GET") return json(await publicSalesTax(env, now), 200, { "Cache-Control": "public, max-age=60" });
  if (path === "/api/sales-tax/quote" && request.method === "POST") {
    // Checkout preview of the Sales tax line. Cheap and quiet while tax isn't live: no Stripe call, no database read.
    if (!salesTaxEnabled(env)) return json({ status: "inactive" });
    const userId = await userIdFromRequest();
    if (!userId) return json({ error: "Sign in to check out" }, 401);
    if (rateAllow && !(await rateAllow(env, `saltaxquote:${userId}`, 40, 600, now))) return json({ error: "Too many tries. Wait a moment." }, 429);
    const body = await request.json().catch(() => ({}));
    const cents = (v) => Math.max(0, Math.min(10_000_000, Math.round(Number(v) || 0)));
    return json(await quoteSalesTax(env, now, userId, {
      amount: cents(body.amount), fee: cents(body.fee), shipping: cents(body.shipping),
      state: String(body.state || "").slice(0, 40), line1: String(body.line1 || "").slice(0, 120), line2: String(body.line2 || "").slice(0, 120),
      city: String(body.city || "").slice(0, 80), zip: String(body.zip || "").slice(0, 10),
      pickup: !!body.pickup, seller_id: body.seller_id ? String(body.seller_id).slice(0, 64) : null,
    }));
  }
  if (!path.startsWith("/api/admin/sales-tax")) return null;
  const userId = await userIdFromRequest();
  if (!userId || !(await isAdmin(userId))) return json({ error: "Admin only" }, 403);
  if (path === "/api/admin/sales-tax" && request.method === "GET") return json(await adminOverview(env, now));
  if (path === "/api/admin/sales-tax/refresh" && request.method === "POST") { const r = await refreshSalesTax(env, now); const reg = await refreshRegistrations(env, now); _resetPublicMemo(); return json({ ok: true, ...r, registrations: reg }); }
  if (path === "/api/admin/sales-tax/state" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    if (typeof body.collecting !== "boolean" && body.default !== true) return json({ error: "Send collecting: true or false" }, 400);
    const r = await setCollecting(env, now, userId, body.state, body.collecting, { default: body.default === true });
    if (!r.ok) return json({ error: r.error }, 400);
    _resetPublicMemo();
    return json({ ...r, note: r.inert ? "Saved. Nothing is collected until Stripe keys are set." : null });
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
