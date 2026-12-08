import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import {
  STATE_THRESHOLDS, thresholdFor, trackedStates, canCollectIn, collectByChoice, stateCodeOf, progressPct, evaluateState, statusForPct, yearStarts,
  okNoticeApplies, OK_NOTICE_TEXT, toCsv, COUNTED_STATUSES,
} from "../../shared/sales-tax.js";
import { quoteSalesTax, refreshRegistrations, TAX_FAIL_MESSAGE, refreshSalesTax, setCollecting, publicSalesTax, _resetPublicMemo, applyOrderSalesTax, okReportCsv, adminOverview, collectingNow } from "../src/sales-tax.js";
import { checkoutSessionParams, salesTaxEnabled } from "../src/stripe.js";

const NOW = Math.floor(Date.UTC(2026, 11, 8, 18) / 1000); // Dec 8, 2026
const DAY = 86400;
const KEYS = { STRIPE_SECRET_KEY: "sk_test_unit", STRIPE_WEBHOOK_SECRET: "whsec_unit", STRIPE_PUBLISHABLE_KEY: "pk_test_unit" };

const memory = (extraEnv = {}) => {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, username TEXT, email TEXT, is_demo INTEGER DEFAULT 0, is_qa INTEGER DEFAULT 0);
    CREATE TABLE lots (id TEXT PRIMARY KEY, title TEXT, category TEXT);
    CREATE TABLE orders (id TEXT PRIMARY KEY, lot_id TEXT, buyer_id TEXT, seller_id TEXT, amount INTEGER, fee INTEGER DEFAULT 0, shipping INTEGER DEFAULT 0, total INTEGER,
      status TEXT, created_at INTEGER, checkout_completed_at INTEGER, item_count INTEGER DEFAULT 1, payment_status TEXT, updated_at INTEGER,
      ship_name TEXT, ship_line1 TEXT, ship_line2 TEXT, ship_city TEXT, ship_state TEXT, ship_zip TEXT, ship_country TEXT);
  `);
  raw.exec(readFileSync(new URL("../migrations/0063_sales_tax.sql", import.meta.url), "utf8"));
  raw.exec(readFileSync(new URL("../migrations/0068_sales_tax_always.sql", import.meta.url), "utf8"));
  raw.exec("ALTER TABLE users ADD COLUMN ship_from_line1 TEXT; ALTER TABLE users ADD COLUMN ship_from_line2 TEXT; ALTER TABLE users ADD COLUMN ship_from_city TEXT; ALTER TABLE users ADD COLUMN ship_from_state TEXT; ALTER TABLE users ADD COLUMN ship_from_zip TEXT; ALTER TABLE orders ADD COLUMN shipping_type TEXT;");
  for (const [id, nm, extra] of [["b1", "Pat Buyer", {}], ["b2", "Sam Buyer", {}], ["s1", "Sally", {}], ["demo", "Demo", { is_demo: 1 }], ["qa", "QA", { is_qa: 1 }]]) {
    raw.prepare("INSERT INTO users (id, name, username, email, is_demo, is_qa) VALUES (?, ?, ?, ?, ?, ?)").run(id, nm, id, `${id}@x.test`, extra.is_demo || 0, extra.is_qa || 0);
  }
  raw.prepare("INSERT INTO lots (id, title, category) VALUES ('l1', 'Blue jacket', 'Clothing')").run();
  let n = 0;
  const addOrder = (o) => {
    const total = o.total != null ? o.total : (o.amount || 0) + (o.fee || 0) + (o.shipping || 0);
    raw.prepare(`INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, fee, shipping, total, status, created_at, checkout_completed_at, ship_name, ship_line1, ship_city, ship_state, ship_zip, ship_country)
      VALUES (?, 'l1', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pat Buyer', '1 Main St', 'Tulsa', ?, '74101', 'US')`)
      .run(`o${++n}`, o.buyer || "b1", o.seller || "s1", o.amount || 0, o.fee || 0, o.shipping || 0, total, o.status || "pending", o.at || NOW - DAY, o.at || NOW - DAY, o.state || "OK");
    return `o${n}`;
  };
  return { raw, env: { DB: makeD1(raw), ...extraEnv }, addOrder };
};
const stateRow = (raw, code) => raw.prepare("SELECT * FROM sales_tax_states WHERE state = ?").get(code);

test("threshold table covers every state and DC, with the no-tax states and Alaska marked", () => {
  const codes = STATE_THRESHOLDS.map((s) => s.code);
  assert.equal(new Set(codes).size, codes.length, "no duplicates");
  assert.equal(codes.length, 51, "50 states + DC");
  const all = "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" ");
  assert.deepEqual([...codes].sort(), [...all].sort());
});

test("threshold table: kinds, Oklahoma, Connecticut, New York, rolling vs calendar", () => {
  for (const c of ["OR", "MT", "NH", "DE"]) assert.equal(thresholdFor(c).kind, "no_tax", c);
  assert.equal(thresholdFor("AK").kind, "local_only");
  assert.match(thresholdFor("AK").note, /local|cities/i);
  assert.equal(trackedStates().some((s) => s.kind === "no_tax"), false);
  assert.equal(canCollectIn("AK"), true, "Alaska: local taxes are collected when Stripe returns them");
  assert.equal(canCollectIn("OR"), false);
  assert.equal(canCollectIn("TX"), true);
  const ok = thresholdFor("OK");
  assert.equal(ok.dollars, 10000);
  assert.equal(ok.period, "r12");
  assert.match(ok.source, /1392/);
  assert.deepEqual([thresholdFor("NY").dollars, thresholdFor("NY").txns, thresholdFor("NY").logic], [500000, 100, "and"]);
  assert.equal(thresholdFor("CA").dollars, 500000);
  assert.equal(thresholdFor("TX").dollars, 500000);
  assert.equal(thresholdFor("AL").dollars, 250000);
  assert.equal(thresholdFor("MS").dollars, 250000);
  assert.equal(thresholdFor("CT").dollars, 250000);
  assert.equal(thresholdFor("CT").confidence, "medium");
  assert.equal(thresholdFor("GA").logic, "or");
  assert.equal(thresholdFor("WA").txns, null);
  for (const s of trackedStates()) {
    assert.ok(s.dollars > 0, s.code);
    assert.ok(["calendar", "r12"].includes(s.period), s.code);
    assert.equal(!!s.txns, !!s.logic, `${s.code}: a count needs a logic`);
    assert.ok(s.source && s.confidence, s.code);
  }
});

test("stateCodeOf accepts codes and names", () => {
  assert.equal(stateCodeOf("ok"), "OK");
  assert.equal(stateCodeOf(" Oklahoma "), "OK");
  assert.equal(stateCodeOf("New York"), "NY");
  assert.equal(stateCodeOf("ZZ"), null);
  assert.equal(stateCodeOf(""), null);
});

test("progress: 'or' takes the higher, 'and' the lower; thresholds at 80% and 100%", () => {
  const ga = thresholdFor("GA"); // $100,000 or 200
  assert.equal(progressPct(ga, { cents: 8_000_000, orders: 10 }), 80);
  assert.equal(progressPct(ga, { cents: 100, orders: 200 }), 100);
  const ny = thresholdFor("NY"); // $500,000 and 100
  assert.equal(progressPct(ny, { cents: 60_000_000, orders: 50 }), 50, "lower of 120% and 50%");
  assert.equal(progressPct(ny, { cents: 60_000_000, orders: 100 }), 100);
  assert.equal(statusForPct(79.9), "ok");
  assert.equal(statusForPct(80), "approaching");
  assert.equal(statusForPct(99.99), "approaching");
  assert.equal(statusForPct(100), "crossed");
  assert.equal(progressPct(thresholdFor("OR"), { cents: 9e9, orders: 9e9 }), 0);
});

test("evaluateState: calendar states use the better of this year and last; rolling states use the last 12 months", () => {
  const fl = thresholdFor("FL");
  const e = evaluateState(fl, { r12: { cents: 0, orders: 0 }, cy: { cents: 1_000_000, orders: 5 }, py: { cents: 8_500_000, orders: 90 } });
  assert.deepEqual([e.status, e.basis, e.pct], ["approaching", "py", 85]);
  const tx = thresholdFor("TX");
  assert.equal(evaluateState(tx, { r12: { cents: 50_000_000, orders: 1 }, cy: { cents: 0, orders: 0 }, py: { cents: 0, orders: 0 } }).status, "crossed");
  assert.equal(evaluateState(tx, { r12: { cents: 0, orders: 0 }, cy: { cents: 99_999_999, orders: 9999 }, py: { cents: 0, orders: 0 } }).status, "ok", "rolling ignores the calendar buckets");
  assert.equal(evaluateState(thresholdFor("DE"), {}).status, "ok");
});

test("collectByChoice: collect by default everywhere there is sales tax, including Oklahoma and Alaska; never in no-tax states", () => {
  for (const c of ["OK", "TX", "CA", "AK", "NY"]) assert.equal(collectByChoice(c, null), true, c);
  assert.equal(collectByChoice("OK", 0), false);
  assert.equal(collectByChoice("TX", 0), false);
  assert.equal(collectByChoice("TX", 1), true);
  for (const c of ["OR", "MT", "NH", "DE"]) { assert.equal(collectByChoice(c, null), false, c); assert.equal(collectByChoice(c, 1), false, c); }
  assert.equal(canCollectIn("AK"), true, "Alaska can be switched (local tax)");
  assert.equal(canCollectIn("OR"), false);
});

test("Oklahoma notice: only when an admin switched Oklahoma to notice and reporting, and only past the threshold", () => {
  assert.equal(okNoticeApplies({ status: "crossed" }, "OK"), false, "default is collect, so no notice");
  assert.equal(okNoticeApplies({ status: "crossed", notice_mode: false }, "OK"), false);
  assert.equal(okNoticeApplies({ status: "ok", notice_mode: true }, "OK"), false);
  assert.equal(okNoticeApplies({ status: "crossed", notice_mode: true }, "OK"), true);
  assert.equal(okNoticeApplies({ status: "crossed", notice_mode: true }, "TX"), false);
  assert.equal(okNoticeApplies({ status: "crossed", notice_mode: true }, "OK", true), false);
  assert.equal(OK_NOTICE_TEXT, "Lot-ly does not collect Oklahoma sales or use tax on this order. You may owe use tax to the Oklahoma Tax Commission.");
});

test("refreshSalesTax counts per ship-to state, skips demo, QA, unpaid and cancelled, and flags 80% and 100% once", async () => {
  const { raw, env, addOrder } = memory();
  addOrder({ amount: 7_000 * 100 }); // $7,000 = 70% of Oklahoma's $10,000
  addOrder({ amount: 9_000 * 100, buyer: "demo" });
  addOrder({ amount: 9_000 * 100, buyer: "qa" });
  addOrder({ amount: 9_000 * 100, status: "awaiting_payment" });
  addOrder({ amount: 9_000 * 100, status: "cancelled" });
  addOrder({ amount: 9_000 * 100, status: "refunded" });
  addOrder({ amount: 3_000_000, state: "TX" });
  addOrder({ amount: 1_000_000, state: "OR" }); // no sales tax: ignored
  let r = await refreshSalesTax(env, NOW);
  assert.deepEqual(r.alerts, []);
  assert.equal(stateRow(raw, "OK").gross_r12, 700_000);
  assert.equal(stateRow(raw, "OK").orders_r12, 1);
  assert.equal(stateRow(raw, "OK").status, "ok");
  assert.equal(stateRow(raw, "TX").status, "ok");
  assert.equal(stateRow(raw, "OR"), undefined);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM sales_tax_states").get().n, trackedStates().length);

  addOrder({ amount: 1_000 * 100 }); // $8,000 total = 80%
  r = await refreshSalesTax(env, NOW + 60);
  assert.deepEqual(r.alerts, [{ state: "OK", kind: "approaching" }]);
  assert.equal(stateRow(raw, "OK").status, "approaching");
  assert.ok(stateRow(raw, "OK").approaching_at);

  r = await refreshSalesTax(env, NOW + 120); // nothing changed: no new alert
  assert.deepEqual(r.alerts, []);

  addOrder({ amount: 2_000 * 100 }); // $10,000 = 100%
  r = await refreshSalesTax(env, NOW + 180);
  assert.deepEqual(r.alerts, [{ state: "OK", kind: "crossed" }]);
  assert.equal(stateRow(raw, "OK").status, "crossed");
  assert.equal(stateRow(raw, "OK").crossed_at, NOW + 180);
  await refreshSalesTax(env, NOW + 240);
  const kinds = raw.prepare("SELECT kind FROM sales_tax_alerts WHERE state = 'OK' ORDER BY kind").all().map((x) => x.kind);
  assert.deepEqual(kinds, ["approaching", "crossed"], "one record of each");
});

test("a state that jumps straight past the threshold records crossed (and approaching), and stays crossed when sales age out", async () => {
  const { raw, env, addOrder } = memory();
  addOrder({ amount: 60_000_000, state: "CA", at: NOW - 200 * DAY });
  let r = await refreshSalesTax(env, NOW);
  assert.deepEqual(r.alerts, [{ state: "CA", kind: "crossed" }]);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM sales_tax_alerts WHERE state = 'CA'").get().n, 2);
  // 400 days later the sale is outside every window, but the state stays crossed.
  r = await refreshSalesTax(env, NOW + 200 * DAY);
  assert.equal(stateRow(raw, "CA").status, "crossed");
  assert.equal(stateRow(raw, "CA").gross_r12, 0);
});

test("calendar year buckets split at Jan 1 UTC", async () => {
  const { raw, env, addOrder } = memory();
  const { cy, py } = yearStarts(NOW);
  addOrder({ amount: 100 * 100, state: "FL", at: cy + DAY });
  addOrder({ amount: 200 * 100, state: "FL", at: py + DAY });
  await refreshSalesTax(env, NOW);
  const fl = stateRow(raw, "FL");
  assert.deepEqual([fl.gross_cy, fl.orders_cy, fl.gross_py, fl.orders_py], [10_000, 1, 20_000, 1]);
});


// ---------------------------------------------------------------- sales tax on every order (Dec 8)

const LIVE = { ...KEYS, STRIPE_ENABLED: "true", SALES_TAX_ENABLED: "true" };
const taxOk = (cents, id = "taxcalc_1") => ({ fetchImpl: async () => new Response(JSON.stringify({ id, tax_amount_exclusive: cents }), { status: 200 }) });
const taxFail = { fetchImpl: async () => new Response(JSON.stringify({ error: { message: "nope" } }), { status: 500 }) };
const rowOf = (raw, id) => ({ ...raw.prepare("SELECT * FROM orders WHERE id = ?").get(id) });

test("salesTaxEnabled needs the flag AND card payments on (STRIPE_ENABLED + 3 secrets); the pre-Stripe site is untouched", () => {
  assert.equal(salesTaxEnabled({}), false);
  assert.equal(salesTaxEnabled({ SALES_TAX_ENABLED: "true" }), false, "flag but no keys");
  assert.equal(salesTaxEnabled({ ...KEYS, SALES_TAX_ENABLED: "true" }), false, "keys but card payments off");
  assert.equal(salesTaxEnabled({ ...KEYS, STRIPE_ENABLED: "true" }), false, "card payments on but sales-tax flag off");
  assert.equal(salesTaxEnabled(LIVE), true);
});

test("applyOrderSalesTax: flag off or no card payments = order untouched, even with no keys (pre-Stripe checkout unchanged)", async () => {
  const { raw, env, addOrder } = memory();
  const id = addOrder({ amount: 2000, fee: 170, shipping: 500, state: "TX", status: "awaiting_payment" });
  let calls = 0;
  const spy = { fetchImpl: async () => { calls++; return new Response("{}"); } };
  assert.deepEqual(await applyOrderSalesTax(env, NOW, rowOf(raw, id), { stripeOpts: spy }), { ok: true, order: rowOf(raw, id) });
  const keysNoCard = { ...env, ...KEYS, SALES_TAX_ENABLED: "true" };
  assert.equal((await applyOrderSalesTax(keysNoCard, NOW, rowOf(raw, id), { stripeOpts: spy })).ok, true);
  assert.equal(calls, 0);
});

test("applyOrderSalesTax: flag on but no Stripe keys = no card payment can start, so the order is untouched (never charged without tax)", async () => {
  const { raw, env, addOrder } = memory();
  const id = addOrder({ amount: 2000, fee: 170, shipping: 500, state: "TX", status: "awaiting_payment" });
  const out = await applyOrderSalesTax({ ...env, SALES_TAX_ENABLED: "true" }, NOW, rowOf(raw, id), { stripeOpts: taxFail });
  assert.equal(out.ok, true);
  assert.equal(raw.prepare("SELECT tax FROM orders WHERE id = ?").get(id).tax, 0);
});

test("applyOrderSalesTax collects by default in a taxable state (no admin switch needed), keeps the seller's amount, and fails closed on Stripe errors", async () => {
  const { raw, env, addOrder } = memory();
  const id = addOrder({ amount: 2000, fee: 170, shipping: 500, state: "TX", status: "awaiting_payment" });
  const live = { ...env, ...LIVE };
  let seen = null;
  const ok = { fetchImpl: async (url, init) => { seen = { url, body: String(init.body) }; return new Response(JSON.stringify({ id: "taxcalc_1", tax_amount_exclusive: 220 }), { status: 200 }); } };
  const out = await applyOrderSalesTax(live, NOW, rowOf(raw, id), { stripeOpts: ok });
  assert.equal(out.ok, true);
  assert.match(seen.url, /\/v1\/tax\/calculations$/);
  assert.match(seen.body, /customer_details%5Baddress%5D%5Bstate%5D=TX/);
  const saved = raw.prepare("SELECT amount, fee, shipping, tax, tax_state, tax_mode, total FROM orders WHERE id = ?").get(id);
  assert.deepEqual({ ...saved }, { amount: 2000, fee: 170, shipping: 500, tax: 220, tax_state: "TX", tax_mode: "collected", total: 2890 });
  assert.equal(saved.amount + saved.shipping, 2500, "seller payout = item + shipping, unchanged");
  const params = checkoutSessionParams(out.order, { siteUrl: "https://lot-ly.com", title: "Blue jacket", expiresAt: NOW + 1900 });
  assert.deepEqual(params.line_items.map((l) => l.price_data.product_data.name), ["Blue jacket", "Buyer Protection fee", "Shipping", "Sales tax"]);
  assert.equal(params.line_items.reduce((s, l) => s + l.price_data.unit_amount, 0), out.order.total);
  const again = await applyOrderSalesTax(live, NOW + 5, rowOf(raw, id), { stripeOpts: ok });
  assert.equal(again.order.total, 2890, "a second attempt doesn't stack tax");
  const bad = await applyOrderSalesTax(live, NOW + 6, rowOf(raw, id), { stripeOpts: taxFail });
  assert.equal(bad.ok, false);
  assert.equal(bad.error, TAX_FAIL_MESSAGE);
});

test("applyOrderSalesTax: Oklahoma collects by default; an admin can switch a state off; no-tax states never collect", async () => {
  const { raw, env, addOrder } = memory();
  const live = { ...env, ...LIVE };
  const ok = addOrder({ amount: 2000, fee: 170, shipping: 500, state: "OK", status: "awaiting_payment" });
  assert.equal((await applyOrderSalesTax(live, NOW, rowOf(raw, ok), { stripeOpts: taxOk(180) })).order.tax, 180);
  // admin switches Oklahoma to notice and reporting
  const sw = await setCollecting(env, NOW, "admin", "OK", false);
  assert.deepEqual([sw.ok, sw.collecting, sw.notice_mode], [true, false, true]);
  const off = await applyOrderSalesTax(live, NOW + 1, rowOf(raw, ok), { stripeOpts: taxOk(180) });
  assert.deepEqual([off.order.tax, off.order.total], [0, 2670], "old tax removed when switched off");
  await setCollecting(env, NOW, "admin", "OK", true, { default: true });
  assert.equal((await applyOrderSalesTax(live, NOW + 2, rowOf(raw, ok), { stripeOpts: taxOk(180) })).order.tax, 180, "back to the default");
  const or = addOrder({ amount: 2000, fee: 170, shipping: 500, state: "OR", status: "awaiting_payment" });
  let calls = 0;
  const spy = { fetchImpl: async () => { calls++; return new Response("{}"); } };
  const out = await applyOrderSalesTax(live, NOW, rowOf(raw, or), { stripeOpts: spy });
  assert.equal(out.order.tax || 0, 0);
  assert.equal(calls, 0, "no Stripe call for a state with no sales tax");
  assert.equal((await setCollecting(env, NOW, "admin", "OR", true)).ok, false);
});

test("applyOrderSalesTax: Alaska uses whatever Stripe Tax returns (local tax, or $0)", async () => {
  const { raw, env, addOrder } = memory();
  const live = { ...env, ...LIVE };
  const a = addOrder({ amount: 2000, fee: 170, shipping: 0, state: "AK", status: "awaiting_payment" });
  const zero = await applyOrderSalesTax(live, NOW, rowOf(raw, a), { stripeOpts: taxOk(0) });
  assert.deepEqual([zero.ok, zero.order.tax, zero.order.total, zero.order.tax_mode], [true, 0, 2170, "collected"]);
  const b = addOrder({ amount: 2000, fee: 170, shipping: 0, state: "AK", status: "awaiting_payment" });
  assert.equal((await applyOrderSalesTax(live, NOW, rowOf(raw, b), { stripeOpts: taxOk(105) })).order.tax, 105);
});

test("applyOrderSalesTax: local pickup uses the seller's ship-from state when known, otherwise no tax (existing behaviour)", async () => {
  const { raw, env, addOrder } = memory();
  const live = { ...env, ...LIVE };
  const id = addOrder({ amount: 2000, fee: 170, shipping: 0, status: "awaiting_payment" });
  raw.prepare("UPDATE orders SET shipping_type = 'pickup', ship_state = NULL, ship_line1 = NULL WHERE id = ?").run(id);
  let calls = 0;
  const spy = { fetchImpl: async () => { calls++; return new Response(JSON.stringify({ id: "c", tax_amount_exclusive: 150 }), { status: 200 }); } };
  const unknown = await applyOrderSalesTax(live, NOW, rowOf(raw, id), { stripeOpts: spy });
  assert.equal(unknown.ok, true);
  assert.equal(calls, 0);
  raw.prepare("UPDATE users SET ship_from_line1 = '9 Oak', ship_from_city = 'Tulsa', ship_from_state = 'OK', ship_from_zip = '74101' WHERE id = 's1'").run();
  const known = await applyOrderSalesTax(live, NOW, rowOf(raw, id), { stripeOpts: spy });
  assert.equal(calls, 1);
  assert.deepEqual([known.order.tax, known.order.tax_state], [150, "OK"]);
});

test("applyOrderSalesTax: a shipped order with no delivery address asks Stripe with the state and ZIP it has; a Stripe failure refuses payment", async () => {
  const { raw, env, addOrder } = memory();
  const id = addOrder({ amount: 2000, fee: 170, shipping: 0, state: "TX", status: "awaiting_payment" });
  raw.prepare("UPDATE orders SET ship_line1 = NULL WHERE id = ?").run(id);
  const ok = await applyOrderSalesTax({ ...env, ...LIVE }, NOW, rowOf(raw, id), { stripeOpts: taxOk(100) });
  assert.equal(ok.ok, true);
  const bad = await applyOrderSalesTax({ ...env, ...LIVE }, NOW, rowOf(raw, id), { stripeOpts: taxFail });
  assert.equal(bad.ok, false);
});

test("quoteSalesTax (checkout preview): inactive without keys, needs_address before an address, calculated after, none in no-tax states", async () => {
  const { env } = memory();
  assert.deepEqual(await quoteSalesTax(env, NOW, "b1", { amount: 1000, state: "TX", zip: "75001" }), { status: "inactive" });
  const live = { ...env, ...LIVE };
  assert.equal((await quoteSalesTax(live, NOW, "b1", { amount: 1000 })).status, "needs_address");
  assert.equal((await quoteSalesTax(live, NOW, "b1", { amount: 1000, state: "TX" })).status, "needs_address", "state without ZIP isn't enough");
  const calc = await quoteSalesTax(live, NOW, "b1", { amount: 1000, fee: 120, shipping: 300, state: "TX", zip: "75001", line1: "1 Main" }, { stripeOpts: taxOk(97) });
  assert.deepEqual(calc, { status: "calculated", state: "TX", tax: 97 });
  assert.equal((await quoteSalesTax(live, NOW, "b1", { amount: 1000, state: "OR", zip: "97201" })).status, "none");
  assert.equal((await quoteSalesTax(live, NOW, "b1", { amount: 1000, state: "TX", zip: "75001" }, { stripeOpts: taxFail })).status, "unavailable");
  await setCollecting(env, NOW, "admin", "TX", false);
  assert.equal((await quoteSalesTax(live, NOW, "b1", { amount: 1000, state: "TX", zip: "75001" })).status, "none");
});

test("public info: active only when live; lists the collecting states (default all taxable + AK) and the no-tax states", async () => {
  const { env } = memory();
  _resetPublicMemo();
  const off = await publicSalesTax(env, NOW);
  assert.equal(off.active, false);
  assert.deepEqual(off.collecting_states, []);
  _resetPublicMemo();
  const on = await publicSalesTax({ ...env, ...LIVE }, NOW);
  assert.equal(on.active, true);
  assert.ok(on.collecting_states.includes("OK") && on.collecting_states.includes("AK") && on.collecting_states.includes("TX"));
  assert.deepEqual([...on.no_tax_states].sort(), ["DE", "MT", "NH", "OR"]);
  assert.deepEqual(on.notice_states, [], "Oklahoma collects by default, so no notice");
  await setCollecting(env, NOW, "admin", "OK", false);
  await refreshSalesTax(env, NOW); // no OK sales: not crossed
  _resetPublicMemo();
  assert.equal((await publicSalesTax({ ...env, ...LIVE }, NOW)).collecting_states.includes("OK"), false);
});

test("admin overview: collecting status per state, registration checklist, registration warning only after Stripe is checked", async () => {
  const { raw, env } = memory();
  await refreshSalesTax(env, NOW);
  const o = await adminOverview(env, NOW);
  assert.equal(o.sales_tax_enabled, false);
  assert.equal(o.registrations_checked, false);
  assert.deepEqual(o.unregistered_states, []);
  assert.ok(o.registration_steps.length >= 4);
  const tx = o.states.find((s) => s.state === "TX");
  assert.deepEqual([tx.collects, tx.live, tx.stripe_registered], [true, false, null]);
  assert.equal(o.states.find((s) => s.state === "OK").mode, "collect");
  assert.equal(o.states.find((s) => s.state === "OR").can_collect, false);
  // With Stripe live: check registrations; TX registered, others not -> warning for the others.
  const live = { ...env, ...LIVE };
  const regs = { stripeOpts: { fetchImpl: async () => new Response(JSON.stringify({ data: [{ country: "US", status: "active", country_options: { us: { state: "TX" } } }] }), { status: 200 }) } };
  const r = await refreshRegistrations(live, NOW, regs);
  assert.equal(r.checked, true);
  assert.deepEqual(r.registered, ["TX"]);
  const o2 = await adminOverview(live, NOW + 10, regs);
  assert.equal(o2.registrations_checked, true);
  assert.ok(!o2.unregistered_states.includes("TX"));
  assert.ok(o2.unregistered_states.includes("OK") && o2.unregistered_states.includes("AK"));
  assert.ok(!o2.unregistered_states.includes("OR"));
  assert.equal(o2.states.find((s) => s.state === "TX").live, true);
  assert.deepEqual(await refreshRegistrations(env, NOW), { checked: false, reason: "no_keys" });
  assert.equal(raw.prepare("SELECT stripe_registered FROM sales_tax_states WHERE state = 'TX'").get().stripe_registered, 1);
});
