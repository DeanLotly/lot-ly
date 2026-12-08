import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import { PARCEL_SIZES, parcelForLines, sizeForWeight, fitSize, weightBucket } from "../src/ship-parcel.js";
import { EasyPostProvider, toEasyPostAddress, hmacHex } from "../src/easypost.js";
import { getShipProvider, shipProviderName, chooseRate, shipLabelsEnabled } from "../src/ship-provider.js";
import {
  quoteLotShipping, liveShipOverride, buyLabelForOrder, buyDueLabels, voidOrderLabel, mapTrackerStatus, handleEasyPostWebhook, handleShipRoutes, labelView,
} from "../src/ship-labels.js";
import { announceCancellation } from "../src/cancel.js";

const NOW = Math.floor(Date.UTC(2026, 11, 8, 18) / 1000);
const KEY = "EZTK_unit_test_key";
const SECRET = "whsec_unit_secret";
const ENV_ON = { EASYPOST_API_KEY: KEY, EASYPOST_WEBHOOK_SECRET: SECRET };

const rate = (id, service, dollars, extra = {}) => ({ id, carrier: "USPS", service, rate: dollars, delivery_days: 3, ...extra });
const RATES = [rate("rate_exp", "Express", "28.00"), rate("rate_pri", "Priority", "8.41"), rate("rate_ga", "GroundAdvantage", "5.12"), rate("rate_ups", "Ground", "4.00", { carrier: "UPS" })];

/** A fake EasyPost. `script` can override any route; every call is recorded. */
const fakeEasyPost = (script = {}) => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method: init.method, path: u.pathname, body, auth: init.headers && init.headers.Authorization });
    const key = `${init.method} ${u.pathname.replace(/shp_[a-z0-9]+/, "shp_X")}`;
    const handler = script[key];
    const out = handler ? await handler(body) : (() => {
      if (key === "POST /v2/addresses") return { status: 201, json: { id: "adr_1", street1: body.address.street1.toUpperCase(), city: body.address.city, state: body.address.state, zip: body.address.zip + "-1234", country: "US", residential: true, verifications: { delivery: { success: true, errors: [] } } } };
      if (key === "POST /v2/shipments") return { status: 201, json: { id: "shp_abc", rates: RATES, messages: [] } };
      if (key === "POST /v2/shipments/shp_X/buy") return { status: 200, json: { id: "shp_abc", tracking_code: "9400111899223197428490", tracker: { id: "trk_1" }, selected_rate: { carrier: "USPS", service: "GroundAdvantage", rate: "5.12" }, postage_label: { label_pdf_url: "https://easypost-files.s3.example/label.pdf", label_url: "https://easypost-files.s3.example/label.png" } } };
      if (key === "POST /v2/shipments/shp_X/forms") return { status: 200, json: { forms: [{ form_type: "label_qr_code", form_url: "https://easypost-files.s3.example/qr.png" }] } };
      if (key === "POST /v2/shipments/shp_X/refund") return { status: 200, json: { refund_status: "submitted" } };
      return { status: 404, json: { error: { message: "not found" } } };
    })();
    return { ok: out.status < 400, status: out.status, json: async () => out.json };
  };
  return { fetchImpl, calls };
};

const memory = () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, is_demo INTEGER DEFAULT 0, is_qa INTEGER DEFAULT 0, ship_from_name TEXT, ship_from_line1 TEXT, ship_from_line2 TEXT, ship_from_city TEXT, ship_from_state TEXT, ship_from_zip TEXT);
    CREATE TABLE lots (id TEXT PRIMARY KEY, seller_id TEXT, title TEXT, shipping_type TEXT, shipping_cents INTEGER, shipping_calc TEXT, ship_from_zip TEXT, shipping_preset_id TEXT, handling_days INTEGER,
      package_preset TEXT, package_length_in REAL, package_width_in REAL, package_height_in REAL, package_weight_oz REAL);
    CREATE TABLE orders (id TEXT PRIMARY KEY, lot_id TEXT, buyer_id TEXT, seller_id TEXT, status TEXT, shipping_type TEXT, shipping INTEGER DEFAULT 0, checkout_completed_at INTEGER,
      ship_name TEXT, ship_line1 TEXT, ship_line2 TEXT, ship_city TEXT, ship_state TEXT, ship_zip TEXT, ship_country TEXT, payment_method TEXT DEFAULT 'ledger', payment_status TEXT,
      carrier TEXT, tracking_number TEXT, updated_at INTEGER, shipped_at INTEGER, delivered_at INTEGER, confirmed_at INTEGER);
    CREATE TABLE order_items (id TEXT PRIMARY KEY, order_id TEXT, lot_id TEXT, position INTEGER DEFAULT 0, quantity INTEGER DEFAULT 1);
  `);
  raw.exec(readFileSync(new URL("../migrations/0021_usps_shipping.sql", import.meta.url), "utf8").replace(/ALTER TABLE lots[^;]*;/g, ""));
  raw.exec(readFileSync(new URL("../migrations/0072_ship_labels.sql", import.meta.url), "utf8"));
  raw.prepare("INSERT INTO users (id, name, ship_from_name, ship_from_line1, ship_from_city, ship_from_state, ship_from_zip) VALUES ('s1','Sally','Sally Seller','5 Elm St','Tulsa','OK','74104')").run();
  raw.prepare("INSERT INTO users (id, name) VALUES ('b1','Pat Buyer')").run();
  raw.prepare("INSERT INTO lots (id, seller_id, title, shipping_type, shipping_cents, shipping_calc, package_preset, package_length_in, package_width_in, package_height_in, package_weight_oz) VALUES ('l1','s1','Blue jacket','flat',500,'placeholder','small',8,6,4,12)").run();
  const addOrder = (o = {}) => {
    const id = o.id || "o" + Math.random().toString(36).slice(2, 8);
    raw.prepare(`INSERT INTO orders (id, lot_id, buyer_id, seller_id, status, shipping_type, shipping, checkout_completed_at, ship_name, ship_line1, ship_city, ship_state, ship_zip, ship_country, payment_method, payment_status)
      VALUES (?, 'l1', ?, 's1', ?, ?, ?, ?, 'Pat Buyer', '1 Main St', 'Portland', 'OR', '97201', 'US', ?, ?)`)
      .run(id, o.buyer || "b1", o.status || "pending", o.type || "flat", o.shipping == null ? 500 : o.shipping, o.paid === false ? null : NOW - 600, o.pm || "ledger", o.ps || null);
    raw.prepare("INSERT INTO order_items (id, order_id, lot_id) VALUES (?, ?, 'l1')").run("oi" + id, id);
    return id;
  };
  const env = { DB: makeD1(raw), ...ENV_ON };
  const notes = [];
  const deps = { notify: async (_e, _n, rec) => { notes.push(rec); return true; }, postOrderThreadEvent: async () => {} };
  const order = (id) => raw.prepare("SELECT * FROM orders WHERE id = ?").get(id);
  return { raw, env, addOrder, deps, notes, order };
};

// ------------------------------------------------------------------ parcel sizes

test("parcel sizes: small, medium and large have weight limits and a too-light choice is bumped up", () => {
  assert.deepEqual(Object.keys(PARCEL_SIZES), ["small", "medium", "large"]);
  assert.equal(PARCEL_SIZES.small.max_weight_oz, 16);
  assert.equal(PARCEL_SIZES.large.max_weight_oz, 160);
  assert.equal(sizeForWeight(10), "small");
  assert.equal(sizeForWeight(17), "medium");
  assert.equal(sizeForWeight(100), "large");
  assert.equal(sizeForWeight(200), null);
  assert.equal(fitSize("small", 30), "medium");
  assert.equal(fitSize("large", 5), "large");
  const p = parcelForLines([{ weight_oz: 20, package_preset: "small" }]);
  assert.equal(p.size_class, "medium");
  assert.equal(p.weight_oz, 20);
  assert.equal(parcelForLines([]).size_class, "small");
  const two = parcelForLines([{ weight_oz: 10, quantity: 2 }]);
  assert.equal(two.weight_oz, 20);
  assert.ok(parcelForLines([{ weight_oz: 1200 }]).error);
  assert.equal(weightBucket(5), 5);
  assert.equal(weightBucket(17), 20);
});

// ------------------------------------------------------------------ provider off

test("no EASYPOST_API_KEY: nothing is enabled and every entry point is a no-op", async () => {
  const m = memory();
  const env = { DB: m.env.DB };
  assert.equal(getShipProvider(env), null);
  assert.equal(shipLabelsEnabled(env), false);
  assert.equal(shipProviderName(env), null);
  assert.equal(shipProviderName({ SHIPPO_API_KEY: "shippo_test_x" }), null);
  const id = m.addOrder();
  assert.deepEqual(await buyLabelForOrder(env, NOW, id, { deps: m.deps }), { skipped: true, reason: "disabled" });
  assert.equal((await buyDueLabels(env, NOW, { deps: m.deps })).skipped, true);
  assert.equal(await liveShipOverride(env, NOW, { shipping_calc: "placeholder", seller_id: "s1" }, { zip: "97201" }), null);
  assert.equal((await voidOrderLabel(env, NOW, { id })).skipped, true);
  const hook = await handleEasyPostWebhook(env, new Request("https://x/api/easypost/webhook", { method: "POST", body: "{}" }), NOW, m.deps);
  assert.equal(hook.status, 404);
  assert.equal(m.order(id).label_status, null);
  assert.equal(m.order(id).tracking_number, null);
  const res = await handleShipRoutes({ path: "/api/shipping/quote", request: new Request("https://x/api/shipping/quote", { method: "POST", body: "{}" }), env, now: NOW, userIdFromRequest: async () => "b1", json: (b, s = 200) => new Response(JSON.stringify(b), { status: s }), deps: m.deps });
  assert.deepEqual(await res.json(), { enabled: false });
});

test("EASYPOST_API_KEY alone picks EasyPost; USPS-direct stays its own path", () => {
  assert.equal(shipProviderName({ EASYPOST_API_KEY: KEY }), "easypost");
  assert.equal(shipProviderName({ USPS_ENABLED: "true", USPS_CLIENT_ID: "a", USPS_CLIENT_SECRET: "b", USPS_LABELS_ENABLED: "true", USPS_CRID: "1", USPS_MID: "2", USPS_EPS_ACCOUNT: "3" }), "usps");
});

// ------------------------------------------------------------------ rates and quotes

test("chooseRate takes the cheapest Ground Advantage or Priority rate and ignores Express and UPS by default", () => {
  const rs = RATES.map((r) => ({ id: r.id, carrier: r.carrier, service: r.service, cents: Math.round(parseFloat(r.rate) * 100) }));
  assert.equal(chooseRate(rs, {}).id, "rate_ga");
  assert.equal(chooseRate(rs.filter((r) => r.id !== "rate_ga"), {}).id, "rate_pri");
  assert.equal(chooseRate(rs, { SHIP_CARRIERS: "USPS,UPS" }).id, "rate_ups");
  assert.equal(chooseRate([rs[0]], {}), null);
});

test("EasyPost adapter: rates are normalized, sorted, and sent with Basic auth and a PDF label option", async () => {
  const { fetchImpl, calls } = fakeEasyPost();
  const p = new EasyPostProvider({ EASYPOST_API_KEY: KEY }, { fetchImpl });
  const r = await p.rates({ from: { line1: "5 Elm", city: "Tulsa", state: "OK", zip: "74104" }, to: { line1: "1 Main", city: "Portland", state: "OR", zip: "97201" }, parcel: { length_in: 8, width_in: 6, height_in: 4, weight_oz: 12 } });
  assert.equal(r.ok, true);
  assert.equal(r.rates[0].cents, 400);
  assert.equal(r.shipment_id, "shp_abc");
  assert.equal(calls[0].auth, "Basic " + btoa(KEY + ":"));
  assert.equal(calls[0].body.shipment.options.label_format, "PDF");
  assert.equal(calls[0].body.shipment.parcel.weight, 12);
  assert.equal(calls[0].body.shipment.to_address.street1, "1 Main");
  assert.equal(toEasyPostAddress({ line1: "a", country: "United States" }).country, "US");
});

test("quote: live rate for a buyer ZIP, cached for the next buyer, markup added", async () => {
  const m = memory();
  const { fetchImpl, calls } = fakeEasyPost();
  const env = { ...m.env, SHIP_MARKUP_CENTS: "25" };
  const lot = m.raw.prepare("SELECT * FROM lots WHERE id='l1'").get();
  const seller = m.raw.prepare("SELECT * FROM users WHERE id='s1'").get();
  const to = { name: "Pat", line1: "1 Main St", city: "Portland", state: "OR", zip: "97201", country: "US" };
  const a = await quoteLotShipping(env, { lot, seller, to }, { fetchImpl, now: NOW });
  assert.equal(a.ok, true);
  assert.equal(a.cents, 537);
  assert.equal(a.service, "GroundAdvantage");
  assert.equal(a.cached, false);
  const b = await quoteLotShipping(env, { lot, seller, to }, { fetchImpl, now: NOW + 60 });
  assert.equal(b.cached, true);
  assert.equal(b.cents, 537);
  assert.equal(calls.filter((c) => c.path === "/v2/shipments").length, 1);
  const c = await quoteLotShipping(env, { lot, seller, to }, { fetchImpl, now: NOW + 3600 });
  assert.equal(c.cached, false);
  const ov = await liveShipOverride(env, NOW, lot, to, { fetchImpl });
  assert.equal(ov.cents, 537);
  assert.equal(await liveShipOverride(env, NOW, { ...lot, shipping_calc: null }, to, { fetchImpl }), null);
  assert.equal(await liveShipOverride(env, NOW, { ...lot, shipping_type: "pickup" }, to, { fetchImpl }), null);
});

test("quote: a provider failure falls back (null override), never throws", async () => {
  const m = memory();
  const { fetchImpl } = fakeEasyPost({ "POST /v2/shipments": async () => ({ status: 422, json: { error: { message: "bad zip" } } }) });
  const lot = m.raw.prepare("SELECT * FROM lots WHERE id='l1'").get();
  const q = await quoteLotShipping(m.env, { lot, seller: m.raw.prepare("SELECT * FROM users WHERE id='s1'").get(), to: { zip: "00000", line1: "x", city: "y", state: "OR" } }, { fetchImpl, now: NOW });
  assert.equal(q.ok, false);
  assert.equal(await liveShipOverride(m.env, NOW, lot, { zip: "00000" }, { fetchImpl }), null);
});

// ------------------------------------------------------------------ buying labels

test("buy label: verifies both addresses, buys the cheapest USPS rate, stores PDF + QR + tracking, tells the seller", async () => {
  const m = memory();
  const { fetchImpl, calls } = fakeEasyPost();
  const id = m.addOrder({ shipping: 537 });
  const r = await buyLabelForOrder(m.env, NOW, id, { deps: m.deps, fetchImpl });
  assert.equal(r.ok, true);
  assert.equal(r.cost_cents, 512);
  assert.equal(r.shortfall_cents, 0);
  const o = m.order(id);
  assert.equal(o.label_status, "purchased");
  assert.equal(o.label_pdf_url, "https://easypost-files.s3.example/label.pdf");
  assert.equal(o.label_qr_url, "https://easypost-files.s3.example/qr.png");
  assert.equal(o.tracking_number, "9400111899223197428490");
  assert.equal(o.carrier, "USPS");
  assert.equal(o.status, "pending", "the order only becomes shipped when the carrier scans it");
  assert.equal(o.label_cost_cents, 512);
  assert.equal(calls.filter((c) => c.path === "/v2/addresses").length, 2);
  const buy = calls.find((c) => c.path.endsWith("/buy"));
  assert.equal(buy.body.rate.id, "rate_ga");
  assert.ok(m.notes.some((n) => n.eventKey === `label_ready:${id}`));
  const again = await buyLabelForOrder(m.env, NOW + 5, id, { deps: m.deps, fetchImpl });
  assert.equal(again.already, true);
  assert.equal(calls.filter((c) => c.path.endsWith("/buy")).length, 1, "never bought twice");
  const v = labelView(o);
  assert.equal(v.pdf_url, o.label_pdf_url);
});

test("buy label: the label costs more than the buyer paid -> the shortfall is reported", async () => {
  const m = memory();
  const { fetchImpl } = fakeEasyPost();
  const id = m.addOrder({ shipping: 300 });
  const r = await buyLabelForOrder(m.env, NOW, id, { deps: m.deps, fetchImpl });
  assert.equal(r.shortfall_cents, 212);
});

test("buy label: two buyers at once only buy one label", async () => {
  const m = memory();
  const { fetchImpl, calls } = fakeEasyPost();
  const id = m.addOrder();
  const [a, b] = await Promise.all([buyLabelForOrder(m.env, NOW, id, { deps: m.deps, fetchImpl }), buyLabelForOrder(m.env, NOW, id, { deps: m.deps, fetchImpl })]);
  assert.equal([a, b].filter((x) => x.ok).length >= 1, true);
  assert.equal(calls.filter((c) => c.path.endsWith("/buy")).length, 1);
});

test("buy label: refuses unpaid, pickup, shipped and card-unpaid orders", async () => {
  const m = memory();
  const { fetchImpl, calls } = fakeEasyPost();
  for (const o of [{ paid: false }, { type: "pickup" }, { status: "shipped" }, { pm: "stripe", ps: "unpaid" }]) {
    const r = await buyLabelForOrder(m.env, NOW, m.addOrder(o), { deps: m.deps, fetchImpl });
    assert.ok(r.skipped || r.ok === false);
  }
  assert.equal(calls.length, 0);
});

test("buy label: a seller with no street address is asked for it, no money spent", async () => {
  const m = memory();
  m.raw.prepare("UPDATE users SET ship_from_line1 = NULL WHERE id = 's1'").run();
  const { fetchImpl, calls } = fakeEasyPost();
  const id = m.addOrder();
  const r = await buyLabelForOrder(m.env, NOW, id, { deps: m.deps, fetchImpl });
  assert.equal(r.ok, false);
  assert.equal(r.label_status, "needs_address");
  assert.equal(m.order(id).label_status, "needs_address");
  assert.equal(calls.length, 0);
  assert.ok(m.notes.some((n) => n.eventKey === `label_problem:${id}:needs_address`));
  // after the seller adds the address, the button works
  m.raw.prepare("UPDATE users SET ship_from_line1 = '5 Elm St' WHERE id = 's1'").run();
  const ok = await buyLabelForOrder(m.env, NOW + 10, id, { deps: m.deps, fetchImpl, manual: true });
  assert.equal(ok.ok, true);
});

test("buy label: a buyer address that fails the delivery check asks first; 'make it anyway' goes ahead", async () => {
  const m = memory();
  const bad = async (body) => (body.address.zip === "97201"
    ? { status: 201, json: { street1: "1 MAIN ST", city: "Portland", state: "OR", zip: "97201", verifications: { delivery: { success: false, errors: [{ message: "Address not found" }] } } } }
    : { status: 201, json: { street1: "5 ELM ST", city: "Tulsa", state: "OK", zip: "74104-1111", verifications: { delivery: { success: true, errors: [] } } } });
  const { fetchImpl, calls } = fakeEasyPost({ "POST /v2/addresses": bad });
  const id = m.addOrder();
  const r = await buyLabelForOrder(m.env, NOW, id, { deps: m.deps, fetchImpl });
  assert.equal(r.label_status, "address_problem");
  assert.match(r.error, /Address not found/);
  assert.equal(calls.some((c) => c.path.endsWith("/buy")), false);
  const forced = await buyLabelForOrder(m.env, NOW + 5, id, { deps: m.deps, fetchImpl, manual: true, force: true });
  assert.equal(forced.ok, true);
});

test("buy label: an address-check outage never blocks a label", async () => {
  const m = memory();
  const { fetchImpl } = fakeEasyPost({ "POST /v2/addresses": async () => ({ status: 503, json: { error: { message: "down" } } }) });
  const r = await buyLabelForOrder(m.env, NOW, m.addOrder(), { deps: m.deps, fetchImpl });
  assert.equal(r.ok, true);
});

test("buy label: carrier errors retry with a back-off, then give up and tell the seller", async () => {
  const m = memory();
  const { fetchImpl } = fakeEasyPost({ "POST /v2/shipments/shp_X/buy": async () => ({ status: 422, json: { error: { message: "Insufficient funds" } } }) });
  const id = m.addOrder();
  let t = NOW;
  for (let i = 0; i < 4; i++) {
    const r = await buyLabelForOrder(m.env, t, id, { deps: m.deps, fetchImpl });
    assert.equal(r.ok, false);
    if (i < 3) { assert.equal(m.order(id).label_status, null); assert.ok(m.order(id).label_next_attempt_at > t); }
    t += 6 * 3600;
  }
  assert.equal(m.order(id).label_status, "failed");
  assert.match(m.order(id).label_error, /Insufficient funds/);
  assert.ok(m.notes.some((n) => n.eventKey === `label_problem:${id}:failed`));
});

test("cron sweep buys labels for paid orders only, skips demo/QA users on a live key, allows them on a test key", async () => {
  const m = memory();
  m.raw.prepare("INSERT INTO users (id, name, is_qa) VALUES ('qa1','QA',1)").run();
  const { fetchImpl, calls } = fakeEasyPost();
  const good = m.addOrder();
  const qa = m.addOrder({ buyer: "qa1" });
  const unpaid = m.addOrder({ pm: "stripe", ps: "unpaid" });
  const live = { ...m.env, EASYPOST_API_KEY: "EZAK_live_key" };
  const out = await buyDueLabels(live, NOW, { deps: m.deps, fetchImpl });
  assert.equal(out.bought, 1);
  assert.equal(m.order(good).label_status, "purchased");
  assert.equal(m.order(qa).label_status, null);
  assert.equal(m.order(unpaid).label_status, null);
  assert.equal(calls.filter((c) => c.path.endsWith("/buy")).length, 1);
  const out2 = await buyDueLabels(m.env, NOW + 60, { deps: m.deps, fetchImpl });
  assert.equal(out2.bought, 1);
  assert.equal(m.order(qa).label_status, "purchased");
});

// ------------------------------------------------------------------ voiding

test("cancelling an order refunds its unused label", async () => {
  const m = memory();
  const { fetchImpl, calls } = fakeEasyPost();
  const id = m.addOrder();
  await buyLabelForOrder(m.env, NOW, id, { deps: m.deps, fetchImpl });
  m.raw.prepare("UPDATE orders SET status = 'refunded' WHERE id = ?").run(id);
  const r = await voidOrderLabel(m.env, NOW + 100, m.order(id), { fetchImpl });
  assert.equal(r.ok, true);
  const o = m.order(id);
  assert.equal(o.label_status, "void_requested");
  assert.equal(o.label_pdf_url, null);
  assert.equal(o.label_qr_url, null);
  assert.equal(calls.filter((c) => c.path.endsWith("/refund")).length, 1);
  assert.equal((await voidOrderLabel(m.env, NOW + 200, m.order(id), { fetchImpl })).skipped, true, "not voided twice");
});

test("announceCancellation hands the order to deps.voidLabel", async () => {
  const seen = [];
  const deps = { notify: async () => true, postOrderThreadEvent: async () => {}, voidLabel: async (_e, _n, o) => { seen.push(o.id); } };
  await announceCancellation({}, NOW, { id: "o9", buyer_id: "b1", seller_id: "s1", title: "Jacket", total: 1000, payment_method: "ledger" }, { by: "buyer", reason: "changed_mind", note: "", actorId: "b1" }, deps);
  assert.deepEqual(seen, ["o9"]);
});

test("void: a scanned package is not refunded; a service error is retried later; a carrier rejection is final", async () => {
  const m = memory();
  const { fetchImpl } = fakeEasyPost();
  const a = m.addOrder();
  await buyLabelForOrder(m.env, NOW, a, { deps: m.deps, fetchImpl });
  m.raw.prepare("UPDATE orders SET usps_accepted_at = ? WHERE id = ?").run(NOW + 5, a);
  assert.equal((await voidOrderLabel(m.env, NOW + 10, m.order(a), { fetchImpl })).reason, "in_use");
  assert.equal(m.order(a).label_status, "void_rejected");

  const b = m.addOrder();
  await buyLabelForOrder(m.env, NOW, b, { deps: m.deps, fetchImpl });
  const down = fakeEasyPost({ "POST /v2/shipments/shp_X/refund": async () => ({ status: 503, json: { error: { message: "down" } } }) });
  assert.equal((await voidOrderLabel(m.env, NOW + 10, m.order(b), { fetchImpl: down.fetchImpl })).reason, "provider");
  assert.equal(m.order(b).label_status, "void_failed");
  const sweep = await buyDueLabels(m.env, NOW + 2000, { deps: m.deps, fetchImpl });
  assert.equal(sweep.voided, 1);
  assert.equal(m.order(b).label_status, "void_requested");

  const c = m.addOrder();
  await buyLabelForOrder(m.env, NOW, c, { deps: m.deps, fetchImpl });
  const rej = fakeEasyPost({ "POST /v2/shipments/shp_X/refund": async () => ({ status: 200, json: { refund_status: "rejected" } }) });
  assert.equal((await voidOrderLabel(m.env, NOW + 10, m.order(c), { fetchImpl: rej.fetchImpl })).reason, "rejected");
  assert.equal(m.order(c).label_status, "void_rejected");
});

// ------------------------------------------------------------------ webhooks

const event = (status, extra = {}, id = "evt_" + Math.random().toString(36).slice(2, 9)) => ({
  id, object: "Event", description: "tracker.updated", mode: "test",
  result: {
    object: "Tracker", tracking_code: "9400111899223197428490", shipment_id: "shp_abc", status, status_detail: extra.detail || status, mode: "test",
    tracking_details: [{ datetime: new Date((NOW + 60) * 1000).toISOString(), message: "Update " + status, status, tracking_location: { city: "Tulsa", state: "OK", zip: "74104", country: "US" } }],
  },
});
const signedRequest = async (ev, { secret = SECRET, at = NOW, path = "/api/easypost/webhook", v2 = true } = {}) => {
  const body = JSON.stringify(ev);
  const ts = new Date(at * 1000).toUTCString().replace("GMT", "-0000");
  const headers = { "content-type": "application/json" };
  if (v2) { headers["x-timestamp"] = ts; headers["x-path"] = path; headers["x-hmac-signature-v2"] = "hmac-sha256-hex=" + createHmac("sha256", secret).update(ts + "POST" + path + body).digest("hex"); }
  else headers["x-hmac-signature"] = "hmac-sha256-hex=" + createHmac("sha256", secret.normalize("NFKD")).update(body).digest("hex");
  return new Request("https://lot-ly.com" + path, { method: "POST", headers, body });
};

test("webhook status mapping: out for delivery is still shipped, only delivered starts the buyer window", () => {
  assert.equal(mapTrackerStatus("pre_transit").orderStatus, null);
  assert.equal(mapTrackerStatus("in_transit").orderStatus, "shipped");
  assert.equal(mapTrackerStatus("out_for_delivery").orderStatus, "shipped");
  assert.equal(mapTrackerStatus("delivered").orderStatus, "delivered");
  assert.equal(mapTrackerStatus("return_to_sender").flag, "return_to_sender");
  assert.equal(mapTrackerStatus("failure").flag, "exception");
  assert.equal(mapTrackerStatus("unknown").kind, "other");
});

test("webhook: signatures are verified (V2, legacy, wrong secret, stale, unsigned, no secret configured)", async () => {
  const p = new EasyPostProvider({ EASYPOST_API_KEY: KEY, EASYPOST_WEBHOOK_SECRET: SECRET });
  const ev = event("in_transit");
  const raw = JSON.stringify(ev);
  const good = await signedRequest(ev);
  assert.equal((await p.verifyWebhook(raw, good.headers, { now: NOW })).ok, true);
  assert.equal((await p.verifyWebhook(raw, (await signedRequest(ev, { v2: false })).headers, { now: NOW })).ok, true);
  assert.equal((await p.verifyWebhook(raw, (await signedRequest(ev, { secret: "other" })).headers, { now: NOW })).reason, "bad_signature");
  assert.equal((await p.verifyWebhook(raw + " ", good.headers, { now: NOW })).reason, "bad_signature");
  assert.equal((await p.verifyWebhook(raw, (await signedRequest(ev, { at: NOW - 3600 })).headers, { now: NOW })).reason, "stale");
  assert.equal((await p.verifyWebhook(raw, new Headers(), { now: NOW })).reason, "unsigned");
  const none = new EasyPostProvider({ EASYPOST_API_KEY: KEY });
  assert.equal((await none.verifyWebhook(raw, good.headers, { now: NOW })).reason, "no_secret");
  assert.equal(await hmacHex("k", "d"), createHmac("sha256", "k").update("d").digest("hex"));
});

test("webhook: unsigned or badly signed requests are refused with 401 and change nothing", async () => {
  const m = memory();
  const { fetchImpl } = fakeEasyPost();
  const id = m.addOrder();
  await buyLabelForOrder(m.env, NOW, id, { deps: m.deps, fetchImpl });
  const bad = await handleEasyPostWebhook(m.env, await signedRequest(event("delivered"), { secret: "nope" }), NOW, m.deps);
  assert.equal(bad.status, 401);
  const unsigned = await handleEasyPostWebhook(m.env, new Request("https://x/api/easypost/webhook", { method: "POST", body: JSON.stringify(event("delivered")) }), NOW, m.deps);
  assert.equal(unsigned.status, 401);
  assert.equal(m.order(id).status, "pending");
});

test("webhook: pre-transit, in transit, out for delivery, delivered drive the order, then auto-confirm timing starts at delivery", async () => {
  const m = memory();
  const { fetchImpl } = fakeEasyPost();
  const id = m.addOrder();
  await buyLabelForOrder(m.env, NOW, id, { deps: m.deps, fetchImpl });
  const run = async (ev, at) => handleEasyPostWebhook(m.env, await signedRequest(ev, { at }), at, m.deps);

  let r = await run(event("pre_transit"), NOW + 100);
  assert.equal(r.status, 200);
  assert.equal(m.order(id).status, "pending", "label created is not shipped");

  r = await run(event("in_transit"), NOW + 200);
  assert.equal(m.order(id).status, "shipped");
  assert.ok(m.order(id).shipped_at);
  assert.ok(m.order(id).usps_accepted_at);

  r = await run(event("out_for_delivery"), NOW + 300);
  assert.equal(m.order(id).status, "shipped");

  r = await run(event("delivered"), NOW + 400);
  assert.equal(r.body.delivered, true);
  const o = m.order(id);
  assert.equal(o.status, "delivered");
  assert.equal(o.delivered_at, NOW + 400);
  assert.equal(o.confirmed_at, null, "the buyer accepts, or it auto-confirms after the hold, as before");
  assert.ok(m.notes.some((n) => n.type === "order_delivered" && n.userId === "b1"));
  const events = m.raw.prepare("SELECT COUNT(*) AS n FROM shipment_events WHERE order_id = ?").get(id).n;
  assert.ok(events >= 3);

  // a late "in transit" never walks a delivered order back
  await run(event("in_transit"), NOW + 500);
  assert.equal(m.order(id).status, "delivered");
});

test("webhook: the same event twice is applied once; events for other orders and test/live mismatches are ignored", async () => {
  const m = memory();
  const { fetchImpl } = fakeEasyPost();
  const id = m.addOrder();
  await buyLabelForOrder(m.env, NOW, id, { deps: m.deps, fetchImpl });
  const ev = event("in_transit", {}, "evt_dup");
  assert.equal((await handleEasyPostWebhook(m.env, await signedRequest(ev), NOW, m.deps)).body.note, "applied");
  assert.equal((await handleEasyPostWebhook(m.env, await signedRequest(ev), NOW, m.deps)).body.duplicate, true);
  const other = event("in_transit", {}, "evt_other");
  other.result.tracking_code = "9400000000000000000000"; other.result.shipment_id = "shp_nope";
  assert.equal((await handleEasyPostWebhook(m.env, await signedRequest(other), NOW, m.deps)).body.note, "no_order");
  const live = event("delivered", {}, "evt_live"); live.mode = "production";
  assert.equal((await handleEasyPostWebhook(m.env, await signedRequest(live), NOW, m.deps)).body.ignored, "live_event");
  assert.equal(m.order(id).status, "shipped");
  const notTracker = { id: "evt_b", description: "batch.created", mode: "test", result: { object: "Batch" } };
  assert.equal((await handleEasyPostWebhook(m.env, await signedRequest(notTracker), NOW, m.deps)).body.ignored, true);
});

test("webhook: return to sender flags the order for both people and does not change its status", async () => {
  const m = memory();
  const { fetchImpl } = fakeEasyPost();
  const id = m.addOrder();
  await buyLabelForOrder(m.env, NOW, id, { deps: m.deps, fetchImpl });
  await handleEasyPostWebhook(m.env, await signedRequest(event("in_transit")), NOW, m.deps);
  await handleEasyPostWebhook(m.env, await signedRequest(event("return_to_sender")), NOW + 50, m.deps);
  const o = m.order(id);
  assert.equal(o.status, "shipped");
  assert.equal(o.usps_flag_reason, "return_to_sender");
  assert.equal(m.notes.filter((n) => n.type === "shipping_exception" && /sender/.test(n.body)).length, 2);
});

test("webhook: a voided label's stray events never move the order", async () => {
  const m = memory();
  const { fetchImpl } = fakeEasyPost();
  const id = m.addOrder();
  await buyLabelForOrder(m.env, NOW, id, { deps: m.deps, fetchImpl });
  await voidOrderLabel(m.env, NOW + 1, m.order(id), { fetchImpl });
  const r = await handleEasyPostWebhook(m.env, await signedRequest(event("in_transit")), NOW + 5, m.deps);
  assert.equal(r.body.note, "label_voided");
  assert.equal(m.order(id).status, "pending");
});

// ------------------------------------------------------------------ routes

test("routes: quote and address check answer for a signed-in user", async () => {
  const m = memory();
  const { fetchImpl } = fakeEasyPost();
  const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s });
  const call = async (path, body, user = "b1") => handleShipRoutes({ path, request: new Request("https://x" + path, { method: "POST", body: JSON.stringify(body) }), env: m.env, now: NOW, userIdFromRequest: async () => user, json, deps: m.deps, fetchImpl });
  const q = await call("/api/shipping/quote", { lot_id: "l1", address: { name: "Pat", line1: "1 Main St", city: "Portland", state: "OR", zip: "97201" } });
  const qb = await q.json();
  assert.equal(qb.ok, true);
  assert.equal(qb.cents, 512);
  assert.equal(qb.service, "USPS Ground Advantage");
  assert.equal((await call("/api/shipping/quote", { lot_id: "l1" })).status, 400);
  assert.equal((await call("/api/shipping/quote", { lot_id: "l1" }, null)).status, 401);
  const v = await (await call("/api/shipping/validate-address", { address: { line1: "1 Main St", city: "Portland", state: "OR", zip: "97201" } })).json();
  assert.equal(v.deliverable, true);
  assert.equal(v.suggestion.zip, "97201-1234");
});
