// USPS home pickup through EasyPost (mocked fetch; no real calls). Off without a key, free pickups only, one per order.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { makeD1 } from "./helpers/d1-shim.mjs";
import { pickupDates, cleanPhone, schedulePickup, cancelPickup, attachPickups, handlePickupRoutes } from "../src/ship-pickup.js";
import { EasyPostProvider } from "../src/easypost.js";

const MIG = readFileSync(new URL("../migrations/0074_usps_pickups.sql", import.meta.url), "utf8");
// Tuesday Dec 8 2026, 10:00 Central
const NOW = Math.floor(Date.UTC(2026, 11, 8, 16, 0) / 1000);

function setup({ label = "purchased", carrier = "USPS", status = "pending", seller = true } = {}) {
  const d = new DatabaseSync(":memory:");
  d.exec(`CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, ship_from_name TEXT, ship_from_line1 TEXT, ship_from_line2 TEXT, ship_from_city TEXT, ship_from_state TEXT, ship_from_zip TEXT);
    CREATE TABLE orders (id TEXT PRIMARY KEY, seller_id TEXT, status TEXT, shipping_type TEXT, label_status TEXT, label_shipment_id TEXT, label_provider TEXT, carrier TEXT, usps_accepted_at INTEGER);`);
  d.exec(MIG);
  if (seller) d.prepare("INSERT INTO users VALUES ('s1','Sam','Sam Seller','1 Main St','','Tulsa','OK','74103')").run();
  else d.prepare("INSERT INTO users (id, name) VALUES ('s1','Sam')").run();
  d.prepare("INSERT INTO orders VALUES ('o1','s1',?,'flat',?, 'shp_1','easypost',?,NULL)").run(status, label, carrier);
  return { raw: d, DB: makeD1(d), EASYPOST_API_KEY: "EZTK_test" };
}

/** A fake EasyPost. `rate` is the USPS pickup rate string. */
function fakeEasyPost({ rate = "0.00", noRates = false, buyStatus = "scheduled", cancelStatus = "canceled", createFails = false } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const path = new URL(url).pathname;
    const body = init && init.body ? JSON.parse(init.body) : null;
    calls.push({ method: init.method, path, body });
    const ok = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
    if (path === "/v2/pickups" && init.method === "POST") {
      if (createFails) return ok({ error: { message: "Address phone is required" } }, 422);
      return ok({ id: "pickup_1", status: "unknown", messages: noRates ? [{ message: "No pickup on that date" }] : [], pickup_rates: noRates ? [] : [{ id: "pr_1", carrier: "USPS", service: "NextDay", rate, currency: "USD" }] });
    }
    if (path === "/v2/pickups/pickup_1/buy") return ok({ id: "pickup_1", status: buyStatus, confirmation: "WTC123456", pickup_rates: [{ carrier: "USPS", service: "NextDay", rate }] });
    if (path === "/v2/pickups/pickup_1/cancel") return ok({ id: "pickup_1", status: cancelStatus });
    return ok({ error: { message: "unexpected " + path } }, 404);
  };
  return { fetchImpl, calls };
}

const good = { orderId: "o1", userId: "s1", date: "2026-12-09", phone: "(918) 555-0142", instructions: "Behind the gate" };

test("pickup days: tomorrow onward, no Sundays, no federal holidays", () => {
  assert.deepEqual(pickupDates(NOW), ["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-14", "2026-12-15", "2026-12-16"]);
  // Dec 21 + 4 days spans Christmas (Fri Dec 25) and Sunday Dec 27.
  const d = pickupDates(Math.floor(Date.UTC(2026, 11, 22, 16) / 1000));
  assert.equal(d.includes("2026-12-25"), false);
  assert.equal(d.includes("2026-12-27"), false);
  assert.equal(d[0], "2026-12-23");
  // 11 pm Central Dec 8 is already Dec 9 in UTC; "tomorrow" is still Dec 9 Central.
  assert.equal(pickupDates(Math.floor(Date.UTC(2026, 11, 9, 5) / 1000))[0], "2026-12-09");
});

test("phone numbers", () => {
  assert.equal(cleanPhone("(918) 555-0142"), "9185550142");
  assert.equal(cleanPhone("+1 918 555 0142"), "9185550142");
  for (const bad of ["", "555", "1234567890", "0185550142", null, "918-555-014"]) assert.equal(cleanPhone(bad), null, String(bad));
});

test("a free USPS pickup is booked: one create call, one buy call, the phone is sent but never stored", async () => {
  const env = setup(); const fp = fakeEasyPost();
  const r = await schedulePickup(env, NOW, good, { fetchImpl: fp.fetchImpl });
  assert.equal(r.ok, true);
  assert.deepEqual(r.pickup, { status: "scheduled", date: "2026-12-09", confirmation: "WTC123456", instructions: "Behind the gate", error: null });
  const create = fp.calls.find((c) => c.path === "/v2/pickups");
  assert.equal(create.body.pickup.shipment.id, "shp_1");
  assert.equal(create.body.pickup.address.phone, "9185550142");
  assert.equal(create.body.pickup.address.street1, "1 Main St");
  assert.equal(create.body.pickup.min_datetime, "2026-12-09 09:00:00");
  assert.equal(create.body.pickup.max_datetime, "2026-12-09 17:00:00");
  assert.deepEqual(fp.calls.find((c) => c.path.endsWith("/buy")).body, { carrier: "USPS", service: "NextDay" });
  const dump = JSON.stringify(env.raw.prepare("SELECT * FROM order_pickups").all());
  assert.equal(dump.includes("9185550142"), false, "phone is not stored");
  assert.equal(env.raw.prepare("SELECT cost_cents FROM order_pickups").get().cost_cents, 0);
  // Second booking while one is live is refused and never reaches EasyPost.
  const again = await schedulePickup(env, NOW, good, { fetchImpl: fp.fetchImpl });
  assert.equal(again.ok, false); assert.equal(again.status, 409);
  assert.equal(fp.calls.filter((c) => c.path === "/v2/pickups").length, 1);
});

test("a paid pickup is never bought; no rates and provider errors are shown plainly and can be retried", async () => {
  let env = setup(); let fp = fakeEasyPost({ rate: "2.10" });
  let r = await schedulePickup(env, NOW, good, { fetchImpl: fp.fetchImpl });
  assert.equal(r.ok, false); assert.match(r.error, /charge/);
  assert.equal(fp.calls.some((c) => c.path.endsWith("/buy")), false, "never buys a paid pickup");
  assert.equal(env.raw.prepare("SELECT status FROM order_pickups").get().status, "failed");
  fp = fakeEasyPost();
  r = await schedulePickup(env, NOW, good, { fetchImpl: fp.fetchImpl });          // failed rows do not block a retry
  assert.equal(r.ok, true);
  env = setup(); fp = fakeEasyPost({ noRates: true });
  r = await schedulePickup(env, NOW, good, { fetchImpl: fp.fetchImpl });
  assert.equal(r.ok, false); assert.match(r.error, /No pickup on that date/);
  env = setup(); fp = fakeEasyPost({ createFails: true });
  r = await schedulePickup(env, NOW, good, { fetchImpl: fp.fetchImpl });
  assert.equal(r.ok, false); assert.match(r.error, /phone/i);
  env = setup(); fp = fakeEasyPost({ buyStatus: "unknown" });
  r = await schedulePickup(env, NOW, good, { fetchImpl: fp.fetchImpl });
  assert.equal(r.ok, false); assert.equal(env.raw.prepare("SELECT status FROM order_pickups").get().status, "failed");
});

test("checks before anything is sent: label, USPS, order state, day, phone, address, owner", async () => {
  const f = fakeEasyPost();
  const run = (envOpts, over = {}) => schedulePickup(setup(envOpts), NOW, { ...good, ...over }, { fetchImpl: f.fetchImpl });
  assert.equal((await run({ label: null })).status, 409);
  assert.equal((await run({ carrier: "UPS" })).status, 409);
  assert.equal((await run({ status: "shipped" })).status, 409);
  assert.equal((await run({}, { date: "2026-12-13" })).status, 400, "Sunday");
  assert.equal((await run({}, { date: "2026-12-08" })).status, 400, "today");
  assert.equal((await run({}, { date: "2027-01-30" })).status, 400, "too far");
  assert.equal((await run({}, { phone: "12" })).status, 400);
  assert.equal((await run({ seller: false })).status, 409, "no ship-from street address");
  assert.equal((await run({}, { userId: "someone-else" })).status, 403);
  assert.equal((await schedulePickup(setup(), NOW, { ...good, orderId: "nope" }, { fetchImpl: f.fetchImpl })).status, 404);
  assert.equal(f.calls.length, 0, "nothing reached EasyPost");
});

test("off without an EasyPost key: every pickup action is skipped", async () => {
  const env = setup(); delete env.EASYPOST_API_KEY;
  assert.equal((await schedulePickup(env, NOW, good)).status, 404);
  assert.equal((await cancelPickup(env, NOW, { orderId: "o1", userId: "s1" })).status, 404);
  const json = (b, s = 200) => ({ b, s });
  const dates = await handlePickupRoutes({ path: "/api/shipping/pickup-dates", request: new Request("https://x/api/shipping/pickup-dates"), env, now: NOW, userIdFromRequest: async () => "s1", json });
  assert.deepEqual(dates.b, { enabled: false, dates: [] });
  const post = await handlePickupRoutes({ path: "/api/orders/o1/usps-pickup", request: new Request("https://x/api/orders/o1/usps-pickup", { method: "POST", body: "{}" }), env, now: NOW, userIdFromRequest: async () => "s1", json });
  assert.equal(post.s, 404);
  assert.equal(await handlePickupRoutes({ path: "/api/orders/o1/pickup", request: new Request("https://x/api/orders/o1/pickup", { method: "POST" }), env, now: NOW, userIdFromRequest: async () => "s1", json }), null, "the local pickup action is untouched");
});

test("cancel: tells the carrier, then frees the order; a carrier refusal keeps the pickup", async () => {
  const env = setup(); let fp = fakeEasyPost();
  await schedulePickup(env, NOW, good, { fetchImpl: fp.fetchImpl });
  assert.equal((await cancelPickup(env, NOW, { orderId: "o1", userId: "other" }, { fetchImpl: fp.fetchImpl })).status, 403);
  fp = fakeEasyPost({ cancelStatus: "scheduled" });
  assert.equal((await cancelPickup(env, NOW, { orderId: "o1", userId: "s1" }, { fetchImpl: fp.fetchImpl })).ok, false);
  assert.equal(env.raw.prepare("SELECT status FROM order_pickups").get().status, "scheduled");
  fp = fakeEasyPost();
  const c = await cancelPickup(env, NOW, { orderId: "o1", userId: "s1" }, { fetchImpl: fp.fetchImpl });
  assert.equal(c.ok, true);
  assert.equal(env.raw.prepare("SELECT status FROM order_pickups").get().status, "canceled");
  assert.equal((await cancelPickup(env, NOW, { orderId: "o1", userId: "s1" }, { fetchImpl: fp.fetchImpl })).status, 404);
  const r = await schedulePickup(env, NOW, { ...good, date: "2026-12-10" }, { fetchImpl: fp.fetchImpl });
  assert.equal(r.ok, true, "can book again after cancelling");
});

test("attachPickups adds the newest pickup to label orders only", async () => {
  const env = setup(); const fp = fakeEasyPost();
  await schedulePickup(env, NOW, good, { fetchImpl: fp.fetchImpl });
  const out = await attachPickups(env, [{ id: "o1", label_status: "purchased" }, { id: "o2", label_status: null }]);
  assert.equal(out[0].usps_pickup.status, "scheduled");
  assert.equal(out[1].usps_pickup, undefined);
  const off = { ...env }; delete off.EASYPOST_API_KEY;
  assert.equal((await attachPickups(off, [{ id: "o1", label_status: "purchased" }]))[0].usps_pickup, undefined);
});

test("EasyPostProvider pickup calls use the documented endpoints", async () => {
  const fp = fakeEasyPost();
  const p = new EasyPostProvider({ EASYPOST_API_KEY: "EZTK_x" }, { fetchImpl: fp.fetchImpl });
  const made = await p.createPickup({ shipment_id: "shp_9", address: { line1: "1 A St", city: "Tulsa", state: "OK", zip: "74103", phone: "9185550142" }, date: "2026-12-09" });
  assert.equal(made.ok, true); assert.deepEqual(made.rates, [{ carrier: "USPS", service: "NextDay", cents: 0 }]);
  assert.equal((await p.buyPickup({ pickup_id: "pickup_1", carrier: "USPS", service: "NextDay" })).confirmation, "WTC123456");
  assert.equal((await p.cancelPickup("pickup_1")).ok, true);
  assert.deepEqual(fp.calls.map((c) => c.method + " " + c.path), ["POST /v2/pickups", "POST /v2/pickups/pickup_1/buy", "POST /v2/pickups/pickup_1/cancel"]);
});
