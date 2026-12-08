import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import {
  STATE_THRESHOLDS, thresholdFor, trackedStates, canCollectIn, stateCodeOf, progressPct, evaluateState, statusForPct, yearStarts,
  okNoticeApplies, OK_NOTICE_TEXT, toCsv, COUNTED_STATUSES,
} from "../../shared/sales-tax.js";
import { refreshSalesTax, setCollecting, publicSalesTax, _resetPublicMemo, applyOrderSalesTax, okReportCsv, adminOverview, collectingNow } from "../src/sales-tax.js";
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
  assert.equal(canCollectIn("AK"), false);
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

test("Oklahoma notice applies only past the threshold, for Oklahoma buyers, while not collecting", () => {
  assert.equal(okNoticeApplies({ status: "ok" }, "OK"), false);
  assert.equal(okNoticeApplies({ status: "approaching" }, "OK"), false);
  assert.equal(okNoticeApplies({ status: "crossed" }, "OK"), true);
  assert.equal(okNoticeApplies({ status: "crossed" }, "Oklahoma"), true);
  assert.equal(okNoticeApplies({ status: "crossed" }, "TX"), false);
  assert.equal(okNoticeApplies({ status: "crossed" }, "OK", true), false, "when Lot-ly collects, no 'not collected' note");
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

test("collecting switch: off by default, refused for no-tax states and Alaska, inert without keys", async () => {
  const { raw, env } = memory();
  await refreshSalesTax(env, NOW);
  assert.equal(stateRow(raw, "TX").collecting, 0);
  assert.equal((await setCollecting(env, NOW, "admin", "OR", true)).ok, false);
  const ak = await setCollecting(env, NOW, "admin", "AK", true);
  assert.equal(ak.ok, false);
  assert.match(ak.error, /Alaska/);
  assert.equal((await setCollecting(env, NOW, "admin", "ZZ", true)).ok, false);
  const on = await setCollecting(env, NOW, "admin", "tx", true);
  assert.deepEqual([on.ok, on.collecting, on.inert], [true, true, true]);
  assert.equal(stateRow(raw, "TX").collecting, 1);
  assert.equal(salesTaxEnabled(env), false);
  assert.equal(collectingNow(env, stateRow(raw, "TX")), false, "switch on but no keys: nothing is collected");
  _resetPublicMemo();
  assert.deepEqual((await publicSalesTax(env, NOW)).collecting_states, []);
  const live = { ...env, ...KEYS, SALES_TAX_ENABLED: "true" };
  assert.equal(salesTaxEnabled(live), true);
  assert.equal(salesTaxEnabled({ ...env, ...KEYS }), false, "keys without the flag stay off");
  assert.equal(salesTaxEnabled({ ...env, SALES_TAX_ENABLED: "true" }), false, "flag without keys stays off");
  _resetPublicMemo();
  assert.deepEqual((await publicSalesTax(live, NOW)).collecting_states, ["TX"]);
});

test("public info shows the Oklahoma notice only after the threshold, and keeps it while collection is inert", async () => {
  const { env, addOrder } = memory();
  _resetPublicMemo();
  await refreshSalesTax(env, NOW);
  assert.deepEqual((await publicSalesTax(env, NOW)).notice_states, []);
  addOrder({ amount: 12_000 * 100 });
  await refreshSalesTax(env, NOW + 60);
  _resetPublicMemo();
  const p = await publicSalesTax(env, NOW + 60);
  assert.deepEqual(p.notice_states, ["OK"]);
  assert.equal(p.notice_text, OK_NOTICE_TEXT);
  await setCollecting(env, NOW, "admin", "OK", true); // elected to collect, but there are no keys: tax is not actually collected, so keep the note
  _resetPublicMemo();
  assert.deepEqual((await publicSalesTax(env, NOW + 61)).notice_states, ["OK"]);
  _resetPublicMemo();
  assert.deepEqual((await publicSalesTax({ ...env, ...KEYS, SALES_TAX_ENABLED: "true" }, NOW + 62)).notice_states, [], "really collecting: no 'not collected' note");
});

test("Oklahoma orders from the crossing onward are stamped for the yearly reports; earlier ones are not", async () => {
  const { raw, env, addOrder } = memory();
  const early = addOrder({ amount: 9_000 * 100, at: NOW - 3 * DAY });
  const late = addOrder({ amount: 2_000 * 100, at: NOW - 60 });
  await refreshSalesTax(env, NOW); // crossed at NOW; the early order is before, the late one is before too (placed at NOW-60)
  const after = addOrder({ amount: 500 * 100, buyer: "b2", at: NOW + 120 });
  const tx = addOrder({ amount: 500 * 100, state: "TX", at: NOW + 120 });
  await refreshSalesTax(env, NOW + 3600);
  const flag = (id) => raw.prepare("SELECT tax_notice FROM orders WHERE id = ?").get(id).tax_notice;
  assert.deepEqual([flag(early), flag(late), flag(after), flag(tx)], [0, 0, 1, 0]);
});

test("Oklahoma CSV exports: per-purchaser (state report) and per-order (buyer letters), spreadsheet-safe", async () => {
  const { raw, env, addOrder } = memory();
  await refreshSalesTax(env, NOW);
  raw.prepare("UPDATE sales_tax_states SET status = 'crossed', crossed_at = ? WHERE state = 'OK'").run(NOW - 10 * DAY);
  raw.prepare("UPDATE users SET name = '=Pat Buyer' WHERE id = 'b1'").run();
  addOrder({ amount: 2_000, fee: 170, shipping: 500, at: NOW - 5 * DAY });
  addOrder({ amount: 3_000, fee: 220, shipping: 0, at: NOW - 4 * DAY });
  addOrder({ amount: 1_000, buyer: "b2", at: NOW - 3 * DAY });
  addOrder({ amount: 1_000, state: "TX", at: NOW - 3 * DAY });
  const year = new Date(NOW * 1000).getUTCFullYear();
  const buyers = await okReportCsv(env, NOW, { year, kind: "buyers" });
  assert.equal(buyers.rows, 2);
  const lines = buyers.csv.trim().split("\r\n");
  assert.equal(lines[0], "purchaser_name,billing_address,mailing_address,oklahoma_delivery_address,purchaser_email,orders,aggregate_purchases_usd,sellers");
  assert.match(lines[1], /^'=Pat Buyer,,,"1 Main St, Tulsa, OK, 74101",b1@x\.test,2,58\.90,Sally$/);
  const perOrder = await okReportCsv(env, NOW, { year, kind: "lines" });
  assert.equal(perOrder.rows, 3);
  assert.match(perOrder.csv, /Blue jacket,Clothing,20\.00,1\.70,5\.00,26\.70,Sally/);
  const prior = await okReportCsv(env, NOW, { year: year - 1, kind: "buyers" });
  assert.equal(prior.rows, 0);
  assert.equal(toCsv(["a"], [["x,y"], ['q"r']]), 'a\r\n"x,y"\r\n"q""r"\r\n');
});

test("applyOrderSalesTax is inert with no keys, off flag, or a state that isn't collecting (no Stripe call)", async () => {
  const { raw, env, addOrder } = memory();
  const id = addOrder({ amount: 2000, fee: 170, shipping: 500, state: "TX", status: "awaiting_payment" });
  const order = { ...raw.prepare("SELECT * FROM orders WHERE id = ?").get(id) };
  let calls = 0;
  const stripeOpts = { fetchImpl: async () => { calls++; return new Response("{}"); } };
  await refreshSalesTax(env, NOW);
  await setCollecting(env, NOW, "admin", "TX", true);
  assert.deepEqual(await applyOrderSalesTax(env, NOW, order, { stripeOpts }), { ok: true, order });
  const keysNoFlag = { ...env, ...KEYS };
  assert.deepEqual(await applyOrderSalesTax(keysNoFlag, NOW, order, { stripeOpts }), { ok: true, order });
  const live = { ...env, ...KEYS, SALES_TAX_ENABLED: "true" };
  await setCollecting(env, NOW, "admin", "TX", false);
  assert.deepEqual(await applyOrderSalesTax(live, NOW, order, { stripeOpts }), { ok: true, order });
  assert.equal(calls, 0);
});

test("applyOrderSalesTax adds a Sales tax line to the total, leaves the seller's amount alone, and fails closed", async () => {
  const { raw, env, addOrder } = memory();
  const id = addOrder({ amount: 2000, fee: 170, shipping: 500, state: "TX", status: "awaiting_payment" });
  const row = () => ({ ...raw.prepare("SELECT * FROM orders WHERE id = ?").get(id) });
  await refreshSalesTax(env, NOW);
  await setCollecting(env, NOW, "admin", "TX", true);
  const live = { ...env, ...KEYS, SALES_TAX_ENABLED: "true" };
  let seen = null;
  const ok = { fetchImpl: async (url, init) => { seen = { url, body: String(init.body) }; return new Response(JSON.stringify({ id: "taxcalc_1", tax_amount_exclusive: 220 }), { status: 200 }); } };
  const out = await applyOrderSalesTax(live, NOW, row(), { stripeOpts: ok });
  assert.equal(out.ok, true);
  assert.match(seen.url, /\/v1\/tax\/calculations$/);
  assert.match(seen.body, /line_items%5B0%5D%5Bamount%5D=2000/);
  assert.match(seen.body, /shipping_cost%5Bamount%5D=500/);
  assert.match(seen.body, /customer_details%5Baddress%5D%5Bstate%5D=TX/);
  const saved = raw.prepare("SELECT amount, fee, shipping, tax, tax_state, tax_calc_id, total FROM orders WHERE id = ?").get(id);
  assert.deepEqual({ ...saved }, { amount: 2000, fee: 170, shipping: 500, tax: 220, tax_state: "TX", tax_calc_id: "taxcalc_1", total: 2890 });
  // The payment page lines add up to the new total, with tax as its own line.
  const params = checkoutSessionParams(out.order, { siteUrl: "https://lot-ly.com", title: "Blue jacket", expiresAt: NOW + 1900 });
  const names = params.line_items.map((l) => l.price_data.product_data.name);
  assert.deepEqual(names, ["Blue jacket", "Buyer Protection fee", "Shipping", "Sales tax"]);
  assert.equal(params.line_items.reduce((s, l) => s + l.price_data.unit_amount, 0), out.order.total);
  // Seller payout (item + shipping) is the same with or without tax.
  assert.equal(saved.amount + saved.shipping, 2500);
  // A second attempt does not stack tax on top of tax.
  const again = await applyOrderSalesTax(live, NOW + 5, row(), { stripeOpts: ok });
  assert.equal(again.order.total, 2890);
  // Stripe failing means no payment page without tax.
  const bad = await applyOrderSalesTax(live, NOW + 6, row(), { stripeOpts: { fetchImpl: async () => new Response(JSON.stringify({ error: { message: "nope" } }), { status: 500 }) } });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /sales tax/i);
  // Switch turned off later: the old tax is removed from the total.
  await setCollecting(env, NOW, "admin", "TX", false);
  const off = await applyOrderSalesTax(live, NOW + 7, row(), { stripeOpts: ok });
  assert.deepEqual([off.order.tax, off.order.total], [0, 2670]);
  assert.equal(raw.prepare("SELECT total FROM orders WHERE id = ?").get(id).total, 2670);
});

test("checkoutSessionParams has no Sales tax line when there is no tax (today's behaviour)", () => {
  const p = checkoutSessionParams({ id: "o1", amount: 1000, fee: 120, shipping: 400, buyer_id: "b", seller_id: "s" }, { siteUrl: "https://lot-ly.com", title: "X", expiresAt: 1 });
  assert.deepEqual(p.line_items.map((l) => l.price_data.product_data.name), ["X", "Buyer Protection fee", "Shipping"]);
});

test("admin overview lists every state, sorted with crossed first, and says collection is off", async () => {
  const { env, addOrder } = memory();
  addOrder({ amount: 12_000 * 100 });
  addOrder({ amount: 9_000 * 100 * 100, state: "TX" });
  await refreshSalesTax(env, NOW);
  const o = await adminOverview(env, NOW);
  assert.equal(o.sales_tax_enabled, false);
  assert.match(o.note, /off/);
  assert.equal(o.states.length, STATE_THRESHOLDS.length);
  assert.deepEqual(o.states.slice(0, 2).map((s) => s.state).sort(), ["OK", "TX"]);
  assert.equal(o.ok_notice_active, true);
  const okS = o.states.find((s) => s.state === "OK");
  assert.equal(okS.mode, "notice_and_reporting");
  assert.equal(okS.collecting, false);
  assert.equal(o.states.find((s) => s.state === "OR").can_collect, false);
  assert.equal(o.alerts.length, 4, "approaching + crossed for each of the two states");
  assert.deepEqual(COUNTED_STATUSES.includes("refunded"), false);
});
