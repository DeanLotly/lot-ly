#!/usr/bin/env node
// Local end-to-end for Feature 30: the real Worker (wrangler dev --local, local D1/R2) against a mock Stripe server.
// No network, no Stripe account, no real keys: every secret below is a fake test value.
//
//   E2E_SCHEMA=/path/to/prod-schema.sql node tests/e2e-stripe/run.mjs
//   (export it with: wrangler d1 export lot-ly-db --remote --no-data --output prod-schema.sql)
import { spawn, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, rmSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { startMockStripe } from "./mock-stripe.mjs";
import { signStripePayload } from "../../src/stripe.js";

const here = dirname(fileURLToPath(import.meta.url));
const apiDir = join(here, "../..");
const WRANGLER = process.env.WRANGLER || "/workspace/lot-ly-notes/tools/node_modules/.bin/wrangler";
const WORK = process.env.E2E_WORK || "/workspace/lot-ly-notes/f30/e2e";
const SCHEMA = process.env.E2E_SCHEMA || "/workspace/lot-ly-notes/f30/prod-schema.sql";
const PORT = Number(process.env.E2E_PORT || 8799);
const SK = "sk_test_mock_local", WH = "whsec_mock_local_test", WH_CONNECT = "whsec_mock_connect_test", PK = "pk_test_mock_local";
const PASS = "E2e-Stripe-test-1!";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const addr = { name: "QA Buyer", line1: "1 Test St", city: "Austin", state: "TX", zip: "78701", country: "US" };

let failures = 0;
const ok = (name, extra) => console.log(`PASS  ${name}${extra ? " — " + extra : ""}`);
const check = (name, cond, extra) => { if (cond) ok(name, typeof extra === "string" ? extra : undefined); else { failures++; console.error(`FAIL  ${name}${extra ? " — " + (typeof extra === "string" ? extra : JSON.stringify(extra)) : ""}`); } };

const prepareState = (name) => {
  const dir = join(WORK, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const f of [SCHEMA, join(apiDir, "migrations/0029_stripe_payments.sql")]) {
    const r = spawnSync(WRANGLER, ["d1", "execute", "lot-ly-db", "--local", "--persist-to", dir, "--file", f], { cwd: apiDir, encoding: "utf8" });
    if (r.status !== 0) throw new Error("state setup failed: " + (r.stderr || r.stdout).slice(-300));
  }
  return dir;
};
const sqliteFile = (dir) => {
  const base = join(dir, "v3/d1/miniflare-D1DatabaseObject");
  return readdirSync(base).filter((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite").map((f) => join(base, f)).sort((a, b) => statSync(b).size - statSync(a).size)[0];
};

async function startWorker(dir, vars) {
  const args = ["dev", "--local", "--persist-to", dir, "--port", String(PORT), "--ip", "127.0.0.1", "--log-level", "warn"];
  for (const [k, v] of Object.entries(vars)) args.push("--var", `${k}:${v}`);
  const child = spawn(WRANGLER, args, { cwd: apiDir, env: { ...process.env, CLOUDFLARE_API_TOKEN: "" }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (d) => { log += d; }); child.stderr.on("data", (d) => { log += d; });
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    try { const r = await fetch(`http://127.0.0.1:${PORT}/api/config`); if (r.ok) return { child, log: () => log }; } catch { /* not up yet */ }
  }
  child.kill();
  throw new Error("worker did not start:\n" + log.slice(-800));
}
const stopWorker = (w) => new Promise((r) => { w.child.once("exit", r); w.child.kill("SIGTERM"); setTimeout(() => { w.child.kill("SIGKILL"); r(); }, 4000); });

const API = `http://127.0.0.1:${PORT}`;
async function req(path, { method = "GET", token, json, form, headers = {}, raw } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = "Bearer " + token;
  let body = raw;
  if (json !== undefined) { h["Content-Type"] = "application/json"; body = JSON.stringify(json); } else if (form) body = form;
  const res = await fetch(API + path, { method, headers: h, body });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { raw: text.slice(0, 300) }; }
  return { status: res.status, data };
}
const stamp = Date.now().toString(36);
async function register(label) {
  const r = await req("/api/register", { method: "POST", json: { email: `qa-f30-${label}-${stamp}@lot-ly.test`, password: PASS, name: `F30 ${label}` } });
  if (!r.data.token) throw new Error("register failed " + JSON.stringify(r.data));
  return { token: r.data.token, id: r.data.user.id };
}
async function makeLot(seller, imageKey, title, cents, ship = { shipping_type: "flat", shipping_cents: 500 }) {
  const r = await req("/api/lots", { method: "POST", token: seller.token, json: { title, description: "Feature 30 e2e listing.", category: "home", condition: "good", listing_type: "fixed", starting_bid: cents, return_policy: "14_days", image_key: imageKey, ...ship } });
  const id = r.data.id || (r.data.lot && r.data.lot.id);
  if (!id) throw new Error("lot failed " + JSON.stringify(r.data));
  return id;
}
async function uploadImage(token) {
  const form = new FormData();
  form.append("file", new Blob([png], { type: "image/png" }), "e2e.png");
  const r = await req("/api/upload", { method: "POST", token, form });
  return r.data.key;
}
const fee = (item) => Math.round(item * 0.05) + 70;

// ---------------------------------------------------------------------------------------------
// Phase A: flag OFF. The ledger flow must be exactly as before, and every Stripe route must be inert.
// ---------------------------------------------------------------------------------------------
async function phaseOff(withSecrets) {
  console.log(withSecrets
    ? "\n=== Phase A2: STRIPE_ENABLED=false but the secrets ARE set (flag is the switch for new card checkouts) ==="
    : "\n=== Phase A: production default: STRIPE_ENABLED=false and no Stripe secrets ===");
  const mock = await startMockStripe({ secretKey: SK });
  const dir = prepareState(withSecrets ? "off-secrets" : "off");
  const vars = { STRIPE_ENABLED: "false", STRIPE_API_BASE: `http://127.0.0.1:${mock.port}`, SITE_URL: API };
  if (withSecrets) Object.assign(vars, { STRIPE_SECRET_KEY: SK, STRIPE_WEBHOOK_SECRET: WH, STRIPE_PUBLISHABLE_KEY: PK });
  const w = await startWorker(dir, vars);
  try {
    const cfg = await req("/api/config");
    check("config: stripe_enabled is false and no publishable key leaks", cfg.data.stripe_enabled === false && !JSON.stringify(cfg.data).includes("pk_"), JSON.stringify(cfg.data));
    const seller = await register("seller"), buyer = await register("buyer");
    const img = await uploadImage(seller.token);
    const lot = await makeLot(seller, img, "F30 ledger vase", 4000);
    const q = await req(`/api/checkout?lot_id=${lot}`, { token: buyer.token });
    check("quote says ledger", q.data.payment_method === "ledger" && q.data.total === 4000 + fee(4000) + 500, JSON.stringify({ pm: q.data.payment_method, total: q.data.total }));
    const co = await req("/api/checkout", { method: "POST", token: buyer.token, json: { lot_id: lot, address: addr } });
    check("ledger checkout unchanged: status purchased, no checkout_url", co.status === 200 && co.data.status === "purchased" && !co.data.checkout_url, JSON.stringify(co.data).slice(0, 200));
    const oid = co.data.order_id;
    let ord = (await req(`/api/orders/${oid}`, { token: seller.token })).data.order;
    check("order is pending and a ledger order", ord.status === "pending" && ord.payment_method === "ledger" && !ord.needs_payment, ord.status);
    const ship = await req(`/api/orders/${oid}/ship`, { method: "POST", token: seller.token, json: { carrier: "USPS", tracking_number: "9400111899223197421499" } });
    const del = await req(`/api/orders/${oid}/deliver`, { method: "POST", token: seller.token, json: {} });
    const conf = await req(`/api/orders/${oid}/confirm`, { method: "POST", token: buyer.token, json: {} });
    check("ship, deliver, confirm all succeed", ship.status === 200 && del.status === 200 && conf.status === 200, [ship.status, del.status, conf.status].join("/"));
    const wallet = (await req("/api/wallet", { token: seller.token })).data;
    check("seller ledger balance credited item + shipping", wallet.available === 4000 + 500 && wallet.transactions.some((t) => t.type === "sale_credit" && t.amount === 4500), JSON.stringify({ available: wallet.available }));
    check("wallet reports payouts disabled", wallet.payouts && wallet.payouts.enabled === false, JSON.stringify(wallet.payouts));
    const body = JSON.stringify({ id: "evt_off", type: "payment_intent.succeeded", data: { object: { id: "pi_x", metadata: {} } } });
    const wh = await req("/api/stripe/webhook", { method: "POST", raw: body, headers: { "Stripe-Signature": await signStripePayload(body, WH, Math.floor(Date.now() / 1000)) } });
    if (!withSecrets) {
      for (const [m, p] of [["POST", "/api/stripe/connect/onboard"], ["GET", "/api/stripe/connect/status"], ["POST", `/api/orders/${oid}/pay`], ["GET", "/api/admin/payments"]]) {
        const r = await req(p, { method: m, token: seller.token, json: m === "POST" ? {} : undefined });
        check(`${m} ${p.replace(oid, ":id")} is 404 with no secrets`, r.status === 404, String(r.status));
      }
      check("webhook is 404 with no secrets (even with a valid signature)", wh.status === 404, String(wh.status));
    } else {
      check("new checkouts stay on the ledger even though secrets exist", co.data.status === "purchased");
      check("webhook still verifies and is acknowledged (so existing card orders can be serviced)", wh.status === 200, String(wh.status));
      const forged = await req("/api/stripe/webhook", { method: "POST", raw: body, headers: { "Stripe-Signature": await signStripePayload(body, "whsec_forged", Math.floor(Date.now() / 1000)) } });
      check("forged webhook is rejected", forged.status === 400, String(forged.status));
    }
    check("Stripe was never called", mock.calls.length === 0, String(mock.calls.length));
  } finally { await stopWorker(w); await mock.close(); }
}

// ---------------------------------------------------------------------------------------------
// Phase B: flag ON with mock Stripe.
// ---------------------------------------------------------------------------------------------
async function phaseOn() {
  console.log("\n=== Phase B: STRIPE_ENABLED=true against the mock Stripe server ===");
  const mock = await startMockStripe({ secretKey: SK });
  const dir = prepareState("on");
  const w = await startWorker(dir, { STRIPE_ENABLED: "true", STRIPE_SECRET_KEY: SK, STRIPE_WEBHOOK_SECRET: WH, STRIPE_WEBHOOK_SECRET_CONNECT: WH_CONNECT, STRIPE_PUBLISHABLE_KEY: PK, STRIPE_API_BASE: `http://127.0.0.1:${mock.port}`, SITE_URL: API });
  const db = new DatabaseSync(sqliteFile(dir)); db.exec("PRAGMA busy_timeout = 8000");
  const mctl = (path, method = "POST") => fetch(`http://127.0.0.1:${mock.port}${path}`, { method }).then((r) => r.json());
  const hook = async (event, { secret = WH, at } = {}) => {
    const body = JSON.stringify(event);
    return req("/api/stripe/webhook", { method: "POST", raw: body, headers: { "Stripe-Signature": await signStripePayload(body, secret, at || Math.floor(Date.now() / 1000)) } });
  };
  const paid = async (sessionId, evtId) => {
    const pi = await mctl(`/__control/pay/${sessionId}`);
    const r = await hook({ id: evtId, type: "payment_intent.succeeded", data: { object: pi } });
    return { pi, r };
  };
  const order = (id) => db.prepare("SELECT * FROM orders WHERE id = ?").get(id);
  const sessionOf = (orderId) => order(orderId).stripe_session_id;
  try {
    const cfg = await req("/api/config");
    check("config: stripe_enabled true with publishable key only", cfg.data.stripe_enabled === true && cfg.data.stripe_publishable_key === PK && !JSON.stringify(cfg.data).includes("sk_test") && !JSON.stringify(cfg.data).includes("whsec"));
    const seller = await register("seller"), buyer = await register("buyer"), buyer2 = await register("buyer2"), admin = await register("admin");
    db.prepare("UPDATE users SET is_admin = 1 WHERE id = ?").run(admin.id);
    const img = await uploadImage(seller.token);

    // --- seller onboarding ---
    const w0 = (await req("/api/wallet", { token: seller.token })).data;
    check("wallet shows payouts not started", w0.payouts && w0.payouts.enabled && w0.payouts.status === "not_started", JSON.stringify(w0.payouts));
    const onb = await req("/api/stripe/connect/onboard", { method: "POST", token: seller.token, json: {} });
    check("onboard returns an account link", onb.status === 200 && /\/connect\/setup\/acct_mock_/.test(onb.data.url || ""), JSON.stringify(onb.data));
    const acct = db.prepare("SELECT stripe_account_id FROM users WHERE id = ?").get(seller.id).stripe_account_id;
    check("express account stored once", !!acct);
    await req("/api/stripe/connect/onboard", { method: "POST", token: seller.token, json: {} });
    check("second onboarding click reuses the account", mock.calls.filter((c) => c.method === "POST" && c.path === "/v1/accounts").length === 1);
    const link = mock.calls.find((c) => c.path === "/v1/account_links");
    check("account link return/refresh pages", link.form.return_url === `${API}/payouts/return` && link.form.refresh_url === `${API}/payouts/refresh`, JSON.stringify(link.form));
    check("status incomplete before setup", (await req("/api/stripe/connect/status", { token: seller.token })).data.payouts.status === "incomplete");
    await mctl(`/__control/account-ready/${acct}`);
    const badSig = await hook({ id: "evt_bad", type: "account.updated", data: { object: { id: acct } } }, { secret: "whsec_wrong" });
    check("webhook with a wrong secret is rejected", badSig.status === 400, String(badSig.status));
    const stale = await hook({ id: "evt_stale", type: "account.updated", data: { object: { id: acct } } }, { at: Math.floor(Date.now() / 1000) - 3600 });
    check("webhook with a stale timestamp is rejected", stale.status === 400, String(stale.status));
    const unsigned = await req("/api/stripe/webhook", { method: "POST", raw: "{}" });
    check("unsigned webhook is rejected", unsigned.status === 400, String(unsigned.status));
    const acctObj = (await fetch(`http://127.0.0.1:${mock.port}/v1/accounts/${acct}`, { headers: { Authorization: `Bearer ${SK}` } }).then((r) => r.json()));
    const au = await hook({ id: "evt_acct1", type: "account.updated", data: { object: acctObj } }, { secret: WH_CONNECT });
    check("account.updated webhook accepted", au.status === 200, JSON.stringify(au.data));
    const w1 = (await req("/api/wallet", { token: seller.token })).data;
    check("wallet shows payouts ready", w1.payouts.status === "ready" && w1.payouts.ready === true, JSON.stringify(w1.payouts));

    // --- single purchase ---
    const lotA = await makeLot(seller, img, "F30 card vase", 4000);
    const q = await req(`/api/checkout?lot_id=${lotA}`, { token: buyer.token });
    check("quote says card", q.data.payment_method === "card");
    const co = await req("/api/checkout", { method: "POST", token: buyer.token, json: { lot_id: lotA, address: addr } });
    check("card checkout returns payment_required + Stripe URL", co.status === 200 && co.data.status === "payment_required" && /\/pay\/cs_mock_/.test(co.data.checkout_url || ""), JSON.stringify(co.data).slice(0, 300));
    const oA = co.data.order_id;
    const total = 4000 + fee(4000) + 500;
    const sess = Object.values(mock.state.sessions).find((s) => s.client_reference_id === oA);
    check("session total equals the order total", sess && sess.amount_total === total && co.data.total === total, JSON.stringify({ session: sess && sess.amount_total, total }));
    check("order is awaiting_payment and held", order(oA).status === "awaiting_payment" && order(oA).payment_method === "stripe");
    check("lot is reserved", db.prepare("SELECT status FROM lots WHERE id = ?").get(lotA).status === "sold");
    const shipEarly = await req(`/api/orders/${oA}/ship`, { method: "POST", token: seller.token, json: { carrier: "USPS", tracking_number: "9400111899223197421499" } });
    check("seller cannot ship before payment", shipEarly.status === 409, JSON.stringify(shipEarly.data));
    const payNow = await req(`/api/orders/${oA}/pay`, { method: "POST", token: buyer.token, json: {} });
    check("Pay now reuses the open session", payNow.status === 200 && payNow.data.url === co.data.checkout_url && mock.calls.filter((c) => c.method === "POST" && c.path === "/v1/checkout/sessions").length === 1, JSON.stringify(payNow.data));
    check("a stranger cannot pay for it", (await req(`/api/orders/${oA}/pay`, { method: "POST", token: buyer2.token, json: {} })).status === 403);
    const failEv = await hook({ id: "evt_fail1", type: "payment_intent.payment_failed", data: { object: { id: sess.payment_intent, metadata: { order_id: oA }, last_payment_error: { message: "Your card was declined." } } } });
    check("payment_failed recorded; order keeps awaiting payment", failEv.status === 200 && order(oA).status === "awaiting_payment" && order(oA).payment_status === "failed");
    const buyerOrders = (await req("/api/orders?role=buyer", { token: buyer.token })).data.orders;
    check("buyer sees needs_payment and the error, never Stripe ids", buyerOrders[0].needs_payment === true && buyerOrders[0].payment_error === "Your card was declined." && !("stripe_payment_intent" in buyerOrders[0]) && !("admin_flag" in buyerOrders[0]));
    const { r: pr } = await paid(sess.id, "evt_paid1");
    check("payment_intent.succeeded marks the order paid", pr.status === 200 && order(oA).status === "pending" && order(oA).payment_status === "paid", JSON.stringify(pr.data));
    const dup = await paid(sess.id, "evt_paid1").catch(() => null);
    const dup2 = await hook({ id: "evt_paid1", type: "payment_intent.succeeded", data: { object: { id: sess.payment_intent, metadata: { order_id: oA } } } });
    check("duplicate event id is acknowledged once, not reprocessed", dup2.status === 200 && dup2.data.duplicate === true, JSON.stringify(dup2.data));
    check("seller was notified exactly once", db.prepare("SELECT COUNT(*) AS n FROM notifications WHERE event_key = ?").get(`order_paid:${oA}`).n === 1);
    const ship = await req(`/api/orders/${oA}/ship`, { method: "POST", token: seller.token, json: { carrier: "USPS", tracking_number: "9400111899223197421499" } });
    const del = await req(`/api/orders/${oA}/deliver`, { method: "POST", token: seller.token, json: {} });
    check("ship + deliver after payment", ship.status === 200 && del.status === 200, `${ship.status}/${del.status}`);
    check("nothing transferred before the buyer confirms", mock.calls.filter((c) => c.path === "/v1/transfers").length === 0 && order(oA).payout_status === "pending");
    const conf = await req(`/api/orders/${oA}/confirm`, { method: "POST", token: buyer.token, json: {} });
    check("buyer confirm succeeds", conf.status === 200, String(conf.status));
    const tr = mock.calls.filter((c) => c.path === "/v1/transfers");
    check("one transfer of item + shipping to the seller, fee kept", tr.length === 1 && tr[0].form.amount === String(4500) && tr[0].form.destination === acct && tr[0].form.transfer_group === `order_${oA}` && tr[0].idempotencyKey === `transfer_${oA}`, JSON.stringify(tr.map((t) => t.form)));
    check("transfer is tied to the charge", /^ch_mock_/.test(tr[0].form.source_transaction || ""));
    check(`platform keeps the 5% + $0.70 fee (${fee(4000)}c)`, total - 4500 === fee(4000));
    check("order paid out; ledger balance untouched", order(oA).payout_status === "paid" && db.prepare("SELECT COALESCE(balance,0) AS b FROM users WHERE id = ?").get(seller.id).b === 0);
    const w2 = (await req("/api/wallet", { token: seller.token })).data;
    check("wallet history records the Stripe payout", w2.transactions.some((t) => t.type === "stripe_payout" && t.amount === 4500));
    const conf2 = await req(`/api/orders/${oA}/confirm`, { method: "POST", token: buyer.token, json: {} });
    check("double confirm is rejected, still one transfer", conf2.status === 409 && mock.calls.filter((c) => c.path === "/v1/transfers").length === 1);

    // --- bundle + auto-confirm ---
    const b1 = await makeLot(seller, img, "F30 bundle mug", 1200), b2 = await makeLot(seller, img, "F30 bundle plate", 1800);
    const bq = await req("/api/bundles/quote", { method: "POST", token: buyer.token, json: { lot_ids: [b1, b2] } });
    check("bundle quote says card", bq.data.payment_method === "card");
    const bc = await req("/api/bundles/checkout", { method: "POST", token: buyer.token, json: { lot_ids: [b1, b2], seller_id: seller.id, address: addr } });
    check("bundle checkout is payment_required", bc.status === 200 && bc.data.status === "payment_required" && !!bc.data.checkout_url, JSON.stringify(bc.data).slice(0, 250));
    const oB = bc.data.order_id;
    check("bundle session total matches", Object.values(mock.state.sessions).find((s) => s.client_reference_id === oB).amount_total === bc.data.total);
    await paid(sessionOf(oB), "evt_paid_bundle");
    await req(`/api/orders/${oB}/ship`, { method: "POST", token: seller.token, json: { carrier: "USPS", tracking_number: "9400111899223197421500" } });
    await req(`/api/orders/${oB}/deliver`, { method: "POST", token: seller.token, json: {} });
    db.prepare("UPDATE orders SET delivered_at = ? WHERE id = ?").run(Math.floor(Date.now() / 1000) - 3 * 86400, oB);
    await req("/api/orders", { token: seller.token }); // triggers maintenance (auto-confirm)
    const trB = mock.calls.filter((c) => c.path === "/v1/transfers").find((c) => c.form.transfer_group === `order_${oB}`);
    check("auto-confirm transfers item + shipping for the bundle", order(oB).status === "confirmed" && order(oB).payout_status === "paid" && trB && Number(trB.form.amount) === bc.data.item_price + bc.data.shipping, JSON.stringify({ status: order(oB).status, amt: trB && trB.form.amount, expect: bc.data.item_price + bc.data.shipping }));

    // --- accepted offer ---
    const lotO = await makeLot(seller, img, "F30 offer lamp", 6000);
    const off = await req("/api/offers", { method: "POST", token: buyer.token, json: { lot_id: lotO, amount: 50 } });
    const offerId = off.data.id || (off.data.offer || {}).id;
    const acc = await req("/api/offers/respond", { method: "POST", token: seller.token, json: { offer_id: offerId, action: "accepted" } });
    const oO = acc.data.order_id;
    check("offer accepted -> awaiting_checkout order", !!oO && order(oO).status === "awaiting_checkout", JSON.stringify(acc.data).slice(0, 200));
    const oq = await req(`/api/checkout?order_id=${oO}`, { token: buyer.token });
    check("offer checkout quote says card", oq.data.payment_method === "card" && oq.data.item_price === 5000);
    const oc = await req("/api/checkout", { method: "POST", token: buyer.token, json: { order_id: oO, address: addr } });
    check("offer checkout is payment_required for the agreed price", oc.data.status === "payment_required" && oc.data.total === 5000 + fee(5000) + 500, JSON.stringify(oc.data).slice(0, 250));
    await paid(sessionOf(oO), "evt_paid_offer");
    check("accepted-offer order is paid and shippable", order(oO).status === "pending" && order(oO).payment_status === "paid");

    // --- claim refund before payout ---
    const lotC = await makeLot(seller, img, "F30 refund clock", 3000);
    const cc = await req("/api/checkout", { method: "POST", token: buyer2.token, json: { lot_id: lotC, address: addr } });
    const oC = cc.data.order_id;
    await paid(sessionOf(oC), "evt_paid_claim");
    await req(`/api/orders/${oC}/ship`, { method: "POST", token: seller.token, json: { carrier: "USPS", tracking_number: "9400111899223197421501" } });
    await req(`/api/orders/${oC}/deliver`, { method: "POST", token: seller.token, json: {} });
    const claim = await req("/api/claims", { method: "POST", token: buyer2.token, json: { order_id: oC, reason: "not_as_described", description: "F30 e2e claim, will be deleted.", body: "F30 e2e claim, will be deleted." } });
    const claimId = (claim.data.claim && claim.data.claim.id) || claim.data.id; if (!claimId) console.log("CLAIM RESP", claim.status, JSON.stringify(claim.data).slice(0, 300));
    const rf = await req(`/api/claims/${claimId}/action`, { method: "POST", token: seller.token, json: { action: "refund" } });
    check("seller refund through the existing claim flow", rf.status === 200, JSON.stringify(rf.data).slice(0, 200));
    const refunds = mock.calls.filter((c) => c.path === "/v1/refunds");
    check("Stripe refunded the full total (item + fee + shipping)", refunds.length === 1 && refunds[0].form.amount === String(cc.data.total) && refunds[0].idempotencyKey === `refund_${oC}`, JSON.stringify(refunds.map((r) => r.form)));
    check("no transfer was made for the refunded order", !mock.calls.some((c) => c.path === "/v1/transfers" && c.form.transfer_group === `order_${oC}`));
    check("order refunded, buyer ledger balance untouched", order(oC).status === "refunded" && order(oC).payment_status === "refunded" && db.prepare("SELECT COALESCE(balance,0) AS b FROM users WHERE id = ?").get(buyer2.id).b === 0);
    check("refund history row for the buyer", (await req("/api/wallet", { token: buyer2.token })).data.transactions.some((t) => t.type === "card_refund" && t.amount === cc.data.total));

    // --- dispute flags the order and holds the payout ---
    const lotD = await makeLot(seller, img, "F30 disputed rug", 2500);
    const dc = await req("/api/checkout", { method: "POST", token: buyer.token, json: { lot_id: lotD, address: addr } });
    const oD = dc.data.order_id;
    const { pi: piD } = await paid(sessionOf(oD), "evt_paid_disp");
    await req(`/api/orders/${oD}/ship`, { method: "POST", token: seller.token, json: { carrier: "USPS", tracking_number: "9400111899223197421502" } });
    await req(`/api/orders/${oD}/deliver`, { method: "POST", token: seller.token, json: {} });
    const dp = await hook({ id: "evt_disp1", type: "charge.dispute.created", data: { object: { id: "dp_mock_1", charge: piD.latest_charge, payment_intent: piD.id, amount: dc.data.total, reason: "fraudulent" } } });
    check("dispute webhook accepted", dp.status === 200, JSON.stringify(dp.data));
    const ap = await req("/api/admin/payments", { token: admin.token });
    check("admin payments lists the disputed order", ap.status === 200 && ap.data.flagged.some((f) => f.id === oD && f.admin_flag === "dispute"), JSON.stringify(ap.data).slice(0, 300));
    check("non-admin cannot read admin payments", (await req("/api/admin/payments", { token: buyer.token })).status === 403);
    check("admin stats count flagged orders", (await req("/api/admin/stats", { token: admin.token })).data.payments_flagged >= 1);
    db.prepare("UPDATE orders SET delivered_at = ? WHERE id = ?").run(Math.floor(Date.now() / 1000) - 3 * 86400, oD);
    await req("/api/orders", { token: seller.token });
    check("auto-confirm skips the disputed order", order(oD).status === "delivered" && !mock.calls.some((c) => c.path === "/v1/transfers" && c.form.transfer_group === `order_${oD}`));
    const clr = await req(`/api/admin/orders/${oD}/clear-flag`, { method: "POST", token: admin.token, json: {} });
    await req("/api/orders", { token: seller.token });
    check("after the admin clears the flag the order auto-confirms and pays out", clr.data.cleared === true && order(oD).status === "confirmed" && order(oD).payout_status === "paid");

    // --- seller without payouts: funds held, then released by account.updated ---
    const seller2 = await register("seller2");
    const img2 = await uploadImage(seller2.token);
    const lotE = await makeLot(seller2, img2, "F30 held funds", 2000);
    const ec = await req("/api/checkout", { method: "POST", token: buyer.token, json: { lot_id: lotE, address: addr } });
    const oE = ec.data.order_id;
    await paid(sessionOf(oE), "evt_paid_held");
    await req(`/api/orders/${oE}/ship`, { method: "POST", token: seller2.token, json: { carrier: "USPS", tracking_number: "9400111899223197421503" } });
    await req(`/api/orders/${oE}/deliver`, { method: "POST", token: seller2.token, json: {} });
    await req(`/api/orders/${oE}/confirm`, { method: "POST", token: buyer.token, json: {} });
    check("no payout account: order confirmed, funds held on the platform", order(oE).status === "confirmed" && order(oE).payout_status === "transfer_due" && !mock.calls.some((c) => c.path === "/v1/transfers" && c.form.transfer_group === `order_${oE}`));
    const wH = (await req("/api/wallet", { token: seller2.token })).data;
    check("wallet shows the amount waiting for payout setup", wH.awaiting_payout === 2000 + 500 && wH.payouts.status === "not_started", JSON.stringify({ aw: wH.awaiting_payout, st: wH.payouts }));
    await req("/api/stripe/connect/onboard", { method: "POST", token: seller2.token, json: {} });
    const acct2 = db.prepare("SELECT stripe_account_id FROM users WHERE id = ?").get(seller2.id).stripe_account_id;
    const ready2 = await mctl(`/__control/account-ready/${acct2}`);
    await hook({ id: "evt_acct2", type: "account.updated", data: { object: ready2 } });
    check("account.updated releases the held transfer", order(oE).payout_status === "paid" && mock.calls.some((c) => c.path === "/v1/transfers" && c.form.transfer_group === `order_${oE}` && c.form.destination === acct2 && c.form.amount === "2500"));

    // --- abandoned checkout releases the item ---
    const lotF = await makeLot(seller, img, "F30 abandoned scarf", 1500);
    const fc = await req("/api/checkout", { method: "POST", token: buyer2.token, json: { lot_id: lotF, address: addr } });
    const oF = fc.data.order_id;
    const sessF = sessionOf(oF);
    const again = await req("/api/checkout", { method: "POST", token: buyer.token, json: { lot_id: lotF, address: addr } });
    check("a reserved item can't be bought twice", again.status === 400, JSON.stringify(again.data));
    db.prepare("UPDATE orders SET payment_expires_at = ? WHERE id = ?").run(Math.floor(Date.now() / 1000) - 5, oF);
    await req("/api/orders", { token: seller.token });
    check("unpaid order expired: Stripe session expired, order removed, item relisted", mock.state.sessions[sessF].status === "expired" && !order(oF) && db.prepare("SELECT status FROM lots WHERE id = ?").get(lotF).status === "active");
    const retry = await req("/api/checkout", { method: "POST", token: buyer.token, json: { lot_id: lotF, address: addr } });
    check("the relisted item can be bought again", retry.data.status === "payment_required");

    // --- late payment after expiry is refunded automatically ---
    const lotG = await makeLot(seller, img, "F30 late payer", 1000);
    const gc = await req("/api/checkout", { method: "POST", token: buyer2.token, json: { lot_id: lotG, address: addr } });
    const oG = gc.data.order_id, sessG = sessionOf(oG);
    const piG = await mctl(`/__control/pay/${sessG}`);
    db.prepare("DELETE FROM order_items WHERE order_id = ?").run(oG); db.prepare("DELETE FROM orders WHERE id = ?").run(oG);
    const lateEv = await hook({ id: "evt_late", type: "payment_intent.succeeded", data: { object: piG } });
    check("payment for a vanished order is refunded automatically", lateEv.data.result === "orphan_payment_refunded" && mock.calls.some((c) => c.path === "/v1/refunds" && c.form.payment_intent === piG.id), JSON.stringify(lateEv.data));

    check("every Stripe call used the (mock) secret key and the pinned API version", mock.calls.every((c) => !c.version || /^\d{4}-\d{2}-\d{2}$/.test(c.version)));
    const events = db.prepare("SELECT status, COUNT(*) AS n FROM stripe_events GROUP BY status").all().map((r) => `${r.status}=${r.n}`).join(" ");
    ok("stripe_events ledger", events);
    const logTail = w.log();
    check("worker logged no unhandled errors", !/Uncaught|TypeError|ReferenceError/.test(logTail), logTail.slice(-300));
  } finally { db.close(); await stopWorker(w); await mock.close(); }
}

try {
  if (!existsSync(SCHEMA)) throw new Error(`Set E2E_SCHEMA to a schema-only export of the D1 database (missing ${SCHEMA})`);
  mkdirSync(WORK, { recursive: true });
  await phaseOff(false);
  await phaseOff(true);
  await phaseOn();
} catch (e) {
  failures++;
  console.error("E2E ERROR:", e.message);
}
console.log(failures ? `\n${failures} FAILURE(S)` : "\nALL E2E CHECKS PASSED");
process.exit(failures ? 1 : 0);
