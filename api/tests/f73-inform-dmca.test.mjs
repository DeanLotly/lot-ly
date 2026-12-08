import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import {
  INFORM_MIN_SALES, INFORM_MIN_REVENUE_CENTS, monthsBefore, evaluateHighVolume, needsDisclosure, nextInformStep, certificationDue,
  validateContact, validateDisclosure, buyerDisclosure, validPhone, INFORM_REPORT_PHONE,
} from "../../shared/inform.js";
import {
  DMCA_AGENT, dmcaAgentRegistered, STRIKE_LIMIT, strikeDecision, addBusinessDays, counterWindow, federalHolidays, isFederalHoliday, validateTakedown, validateCounter, extractLotRefs,
} from "../../shared/dmca.js";
import { refreshInform, outstandingFor, informSalesBlock, informListingInfo, sellerView, reportSeller, adminOverview, informEnforced } from "../src/inform.js";
import { fileNotice, removeItem, restoreItem, sweepDmca, mineView, adminQueue } from "../src/dmca.js";

const DAY = 86400;
const NOW = Math.floor(Date.UTC(2026, 11, 8, 18) / 1000);
const mkOrders = (n, cents, endAt, spacing = 3600) => Array.from({ length: n }, (_, i) => ({ t: endAt - (n - 1 - i) * spacing, cents }));

// ---------------------------------------------------------------- threshold maths
test("200 sales and $5,000 qualifies; one short on either does not", () => {
  assert.equal(evaluateHighVolume(mkOrders(200, 2500, NOW - DAY), NOW).qualifies, true);
  assert.equal(evaluateHighVolume(mkOrders(199, 2600, NOW - DAY), NOW).qualifies, false);          // 199 sales, $5,174
  assert.equal(evaluateHighVolume(mkOrders(200, 2499, NOW - DAY), NOW).qualifies, false);          // $4,998
  assert.equal(evaluateHighVolume(mkOrders(300, 1700, NOW - DAY), NOW).qualifies, true);
  assert.equal(INFORM_MIN_SALES, 200); assert.equal(INFORM_MIN_REVENUE_CENTS, 500000);
});
test("both thresholds must be met in the SAME 12-month window", () => {
  // 200 cheap sales a year and a half ago, plus a few big ones this year: no single window has both.
  const old = mkOrders(200, 100, monthsBefore(NOW, 18));
  const recent = mkOrders(5, 100000, NOW - DAY);
  assert.equal(evaluateHighVolume([...old, ...recent], NOW).qualifies, false);
  // Spread over 13+ months so no 12-month window holds all 200.
  const spread = Array.from({ length: 200 }, (_, i) => ({ t: NOW - i * 2.2 * DAY, cents: 2600 }));
  assert.equal(evaluateHighVolume(spread, NOW).qualifies, false);
  const tight = Array.from({ length: 200 }, (_, i) => ({ t: NOW - i * 1.7 * DAY, cents: 2600 }));
  assert.equal(evaluateHighVolume(tight, NOW).qualifies, true);
});
test("a qualifying window counts for 24 months, then drops off", () => {
  const sold = mkOrders(200, 2500, monthsBefore(NOW, 14));         // qualified 14 months ago
  const r = evaluateHighVolume(sold, NOW);
  assert.equal(r.qualifies, true);
  assert.equal(r.trailing.sales, 0);
  const old = evaluateHighVolume(mkOrders(200, 2500, monthsBefore(NOW, 26)), NOW);
  assert.equal(old.qualifies, false);
});
test("qualifiedAt is the order that completed both thresholds", () => {
  const list = mkOrders(250, 2500, NOW - DAY, 7200);
  const r = evaluateHighVolume(list, NOW);
  assert.equal(r.qualifiedAt, list[199].t);
});
test("$20,000 disclosure test needs high-volume status first", () => {
  assert.equal(needsDisclosure(evaluateHighVolume(mkOrders(200, 2500, NOW - DAY), NOW)), false);
  assert.equal(needsDisclosure(evaluateHighVolume(mkOrders(200, 10000, NOW - DAY), NOW)), true);       // $20,000 exactly
  assert.equal(needsDisclosure(evaluateHighVolume(mkOrders(100, 50000, NOW - DAY), NOW)), false);      // $50,000 but only 100 sales: not high-volume
  assert.equal(needsDisclosure(evaluateHighVolume(mkOrders(200, 9999, NOW - DAY), NOW)), false);
});
test("future and negative rows are ignored; months arithmetic clamps month ends", () => {
  assert.equal(evaluateHighVolume([{ t: NOW + 5, cents: 1e9 }], NOW).best.sales, 0);
  assert.equal(new Date(monthsBefore(Date.UTC(2026, 2, 31) / 1000, 1) * 1000).toISOString().slice(0, 10), "2026-02-28");
});

// ---------------------------------------------------------------- notice / deadline path
test("notice path: start, remind, final notice (10 more days), suspend, clear", () => {
  const base = { enforce: true, outstanding: 2 };
  assert.equal(nextInformStep({ ...base, now: NOW }), "start");
  assert.equal(nextInformStep({ ...base, enforce: false, now: NOW }), "idle");
  assert.equal(nextInformStep({ ...base, now: NOW, dueAt: NOW + 3 * DAY }), "remind");
  assert.equal(nextInformStep({ ...base, now: NOW, dueAt: NOW + 3 * DAY, remindedAt: NOW - 1 }), "none");
  assert.equal(nextInformStep({ ...base, now: NOW, dueAt: NOW + 8 * DAY }), "none");
  assert.equal(nextInformStep({ ...base, now: NOW, dueAt: NOW - 1 }), "final_notice");
  assert.equal(nextInformStep({ ...base, now: NOW, dueAt: NOW - 3 * DAY, finalNoticeAt: NOW - DAY, suspendAfterAt: NOW + 9 * DAY }), "none");
  assert.equal(nextInformStep({ ...base, now: NOW, dueAt: NOW - 12 * DAY, finalNoticeAt: NOW - 10 * DAY, suspendAfterAt: NOW }), "suspend");
  assert.equal(nextInformStep({ ...base, now: NOW, dueAt: 1, suspendedAt: 5 }), "none");
  assert.equal(nextInformStep({ ...base, outstanding: 0, now: NOW, suspendedAt: 5 }), "clear");
});
test("annual re-certification comes due a year after the last one", () => {
  assert.equal(certificationDue({ now: NOW, lastCertifiedAt: NOW - 364 * DAY }), false);
  assert.equal(certificationDue({ now: NOW, lastCertifiedAt: NOW - 365 * DAY }), true);
  assert.equal(certificationDue({ now: NOW }), false);
});

// ---------------------------------------------------------------- forms and buyer disclosure
test("contact and disclosure forms", () => {
  assert.ok(validateContact({ name: "Sam", phone: "9185550123" }).error);
  assert.ok(validateContact({ name: "Sam Seller", phone: "123" }).error);
  assert.deepEqual(validateContact({ name: "Sam  Seller", phone: "1 (918) 555-0123" }).value, { name: "Sam Seller", phone: "(918) 555-0123" });
  assert.equal(validPhone("0185550123"), false);
  assert.ok(validateDisclosure({ name: "Sam", state: "OK" }).error);                                    // needs an address
  const home = validateDisclosure({ name: "Sam Seller", state: "ok", city: "Tulsa", no_business_address: true, phone: "9185550123" });
  assert.equal(home.value.line1, ""); assert.equal(home.value.state, "OK");
});
test("buyer disclosure follows the statute's exceptions", () => {
  const full = buyerDisclosure({ name: "Sam Seller", line1: "1 Main St", city: "Tulsa", state: "OK", zip: "74101", country: "US", phone: "(918) 555-0123" });
  assert.equal(full.address.line1, "1 Main St"); assert.equal(full.contact.phone, "(918) 555-0123"); assert.equal(full.notes.length, 0);
  const home = buyerDisclosure({ name: "Sam Seller", line1: "1 Main St", city: "Tulsa", state: "OK", zip: "74101", no_business_address: true, phone: "(918) 555-0123" });
  assert.deepEqual(home.address, { country: "US", state: "OK" });                                       // country and state only
  assert.ok(home.notes[0].includes("no business address"));
  assert.equal(JSON.stringify(home).includes("Main St"), false);
  const noPhone = buyerDisclosure({ name: "Sam Seller", state: "OK", city: "Tulsa", no_business_address: true, no_business_phone: true });
  assert.equal(noPhone.contact.phone, undefined); assert.ok(noPhone.notes.some((n) => n.includes("no phone number")));
  assert.equal(INFORM_REPORT_PHONE.number, null);                                                       // never invented
});

// ---------------------------------------------------------------- DMCA rules
test("strike policy: warn, final warning, terminate at three, strikes expire and reverse", () => {
  const s = (ago, rev) => ({ at: NOW - ago * DAY, reversedAt: rev ? NOW : null });
  assert.equal(STRIKE_LIMIT, 3);
  assert.equal(strikeDecision([], NOW).action, "none");
  assert.equal(strikeDecision([s(10)], NOW).action, "warn");
  assert.equal(strikeDecision([s(10), s(5)], NOW).action, "final_warning");
  assert.equal(strikeDecision([s(10), s(5), s(1)], NOW).action, "terminate");
  assert.equal(strikeDecision([s(10), s(5), s(1, true)], NOW).action, "final_warning");                // counter-notice honored
  assert.equal(strikeDecision([s(800), s(5), s(1)], NOW).action, "final_warning");                      // older than two years
  assert.equal(strikeDecision([s(800), s(5), s(1)], NOW).active, 2);
});
test("business days and the counter-notice window (10 to 14 business days)", () => {
  const mon = Math.floor(Date.UTC(2026, 11, 7, 12) / 1000);   // Monday Dec 7, 2026
  assert.equal(new Date(addBusinessDays(mon, 5) * 1000).getUTCDay(), 1);                                // next Monday
  const w = counterWindow(mon);
  assert.equal(new Date(w.restoreAfter * 1000).toISOString().slice(0, 10), "2026-12-21");
  assert.equal(new Date(w.restoreBy * 1000).toISOString().slice(0, 10), "2026-12-28");   // Fri Dec 25 is Christmas, so it is skipped
});
test("business days skip U.S. federal holidays, observed days included", () => {
  const day = (iso) => Math.floor(Date.parse(iso + "T12:00:00Z") / 1000);
  const iso = (ts) => new Date(ts * 1000).toISOString().slice(0, 10);
  assert.deepEqual([...federalHolidays(2026)].sort(), ["2026-01-01", "2026-01-19", "2026-02-16", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-10-12", "2026-11-11", "2026-11-26", "2026-12-25"]);
  // Jul 4 2026 is a Saturday: observed Friday Jul 3.
  assert.equal(iso(addBusinessDays(day("2026-07-02"), 1)), "2026-07-06");
  // Thanksgiving week: Wed Nov 25 + 1 business day lands on Fri Nov 27 (Thu Nov 26 skipped).
  assert.equal(iso(addBusinessDays(day("2026-11-25"), 1)), "2026-11-27");
  // 2027: Jun 19 is Saturday (observed Fri Jun 18), Jul 4 is Sunday (observed Mon Jul 5), Dec 25 is Saturday (observed Fri Dec 24),
  // and Jan 1 2028 is a Saturday (observed Fri Dec 31 2027).
  const h27 = federalHolidays(2027);
  for (const d of ["2027-06-18", "2027-07-05", "2027-12-24", "2027-01-01", "2027-01-18", "2027-02-15", "2027-05-31", "2027-09-06", "2027-10-11", "2027-11-11", "2027-11-25"]) assert.equal(h27.has(d), true, d);
  assert.equal(isFederalHoliday(new Date("2027-12-31T10:00:00Z")), true);
  assert.equal(iso(addBusinessDays(day("2027-12-30"), 1)), "2028-01-03");
  // Memorial Day 2026 (last Monday of May) and Labor Day 2027 (first Monday of Sep).
  assert.equal(iso(addBusinessDays(day("2026-05-22"), 1)), "2026-05-26");
  // An ordinary Tuesday is a business day; weekends still are not.
  assert.equal(isFederalHoliday(new Date("2026-12-08T10:00:00Z")), false);
  assert.equal(iso(addBusinessDays(day("2026-12-11"), 1)), "2026-12-14");
  // A counter-notice filed Dec 14 2026: 10 business days is Dec 29 (Dec 25 skipped), 14 business days is Jan 5 (Jan 1 skipped too).
  const w = counterWindow(day("2026-12-14"));
  assert.equal(iso(w.restoreAfter), "2026-12-29");
  assert.equal(iso(w.restoreBy), "2027-01-05");
});
test("designated agent is a placeholder until Levi registers", () => {
  assert.equal(DMCA_AGENT.status, "pending registration");
  assert.equal(DMCA_AGENT.registrationNumber, null);
  assert.equal(dmcaAgentRegistered(), false);
});
test("takedown and counter-notice validation (17 U.S.C. 512(c)(3), 512(g)(3))", () => {
  const good = { claimant_name: "Pat Rights", claimant_address: "5 Elm St, Tulsa OK", claimant_email: "pat@example.com", work: "My photo of a red bicycle, published on my website", material: "https://lot-ly.com/item/abc12345-def", good_faith: true, accurate_authorized: true, signature: "Pat Rights" };
  assert.ok(validateTakedown(good).value);
  assert.deepEqual(validateTakedown(good).refs, ["abc12345-def"]);
  for (const k of ["claimant_name", "claimant_address", "claimant_email", "work", "material", "good_faith", "accurate_authorized", "signature"]) {
    assert.ok(validateTakedown({ ...good, [k]: k === "good_faith" || k === "accurate_authorized" ? false : "" }).error, k);
  }
  assert.ok(validateTakedown({ ...good, material: "my listing" }).error);
  assert.deepEqual(extractLotRefs("see lot-ly.com/item/aaaaaaaa1 and https://www.lot-ly.com/item/bbbbbbbb2 and lot-ly.com/item/aaaaaaaa1"), ["aaaaaaaa1", "bbbbbbbb2"]);
  const c = { name: "Sam Seller", address: "1 Main St", phone: "918-555-0123", mistake: true, consent: true, signature: "Sam Seller" };
  assert.ok(validateCounter(c).value);
  for (const k of ["name", "address", "phone", "mistake", "consent", "signature"]) assert.ok(validateCounter({ ...c, [k]: k === "mistake" || k === "consent" ? false : "" }).error, k);
});

// ---------------------------------------------------------------- database behaviour
const mem = (env = {}) => {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT, name TEXT, username TEXT, is_admin INTEGER DEFAULT 0, is_demo INTEGER DEFAULT 0, is_qa INTEGER DEFAULT 0, deleted_at INTEGER,
      email_verified_at INTEGER, suspended_at INTEGER, suspend_reason TEXT, suspended_by TEXT, stripe_account_id TEXT, stripe_details_submitted INTEGER DEFAULT 0, stripe_payouts_enabled INTEGER DEFAULT 0,
      stripe_transfers_active INTEGER DEFAULT 0, stripe_disabled_reason TEXT);
    CREATE TABLE lots (id TEXT PRIMARY KEY, seller_id TEXT, title TEXT, status TEXT, ends_at INTEGER, created_at INTEGER, review_state TEXT, review_reason TEXT, review_at INTEGER, review_prev_status TEXT);
    CREATE TABLE orders (id TEXT PRIMARY KEY, seller_id TEXT, buyer_id TEXT, amount INTEGER, shipping INTEGER DEFAULT 0, status TEXT, created_at INTEGER, checkout_completed_at INTEGER, refunded_at INTEGER, cancelled_at INTEGER, payment_status TEXT);
    CREATE TABLE notifications (id TEXT PRIMARY KEY, user_id TEXT, type TEXT, title TEXT, body TEXT, link TEXT, entity_type TEXT, entity_id TEXT, event_key TEXT UNIQUE, created_at INTEGER);
    CREATE TABLE reports (id TEXT PRIMARY KEY, reporter_id TEXT, subject_type TEXT, subject_id TEXT, reason TEXT, note TEXT, status TEXT, admin_note TEXT, reviewed_by TEXT, reviewed_at INTEGER, created_at INTEGER);
    CREATE TABLE moderation_flags (id TEXT PRIMARY KEY, kind TEXT, status TEXT, subject_type TEXT, subject_id TEXT, user_id TEXT, signal TEXT, note TEXT, score REAL, source TEXT, report_id TEXT, created_at INTEGER, reviewed_at INTEGER, reviewed_by TEXT, review_note TEXT);
  `);
  raw.exec(readFileSync(new URL("../migrations/0069_inform_dmca.sql", import.meta.url), "utf8"));
  return { raw, env: { DB: makeD1(raw), ...env } };
};
const addUser = (raw, id, extra = {}) => raw.prepare("INSERT INTO users (id, email, name, username, email_verified_at, is_admin) VALUES (?, ?, ?, ?, ?, ?)").run(id, `${id}@x.test`, id, id, extra.verified === false ? null : NOW - 400 * DAY, extra.admin ? 1 : 0);
const addSales = (raw, seller, n, cents, endAt, o = {}) => {
  const st = raw.prepare("INSERT INTO orders (id, seller_id, buyer_id, amount, shipping, status, created_at, refunded_at, cancelled_at, payment_status) VALUES (?, ?, 'buyer', ?, 0, ?, ?, ?, ?, ?)");
  for (let i = 0; i < n; i++) st.run(`${seller}-o${o.tag || ""}${i}`, seller, cents, o.status || "confirmed", endAt - i * 3600, o.refunded ? endAt : null, o.cancelled ? endAt : null, o.payment || null);
};
const addLot = (raw, id, seller, status = "active") => raw.prepare("INSERT INTO lots (id, seller_id, title, status, ends_at, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(id, seller, "Title " + id, status, NOW + 5 * DAY, NOW - DAY);

test("tracking counts only paid, not refunded or cancelled, real orders", async () => {
  const { raw, env } = mem();
  addUser(raw, "s1"); addUser(raw, "s2"); addUser(raw, "s3");
  addSales(raw, "s1", 200, 2500, NOW - DAY);                                           // qualifies
  addSales(raw, "s2", 200, 2500, NOW - DAY, { refunded: true });                       // all refunded
  addSales(raw, "s3", 150, 2500, NOW - DAY); addSales(raw, "s3", 100, 2500, NOW - DAY, { cancelled: true, tag: "c" }); addSales(raw, "s3", 100, 2500, NOW - DAY, { status: "awaiting_payment", tag: "u" });
  raw.prepare("UPDATE users SET is_qa = 1").run(); raw.prepare("UPDATE users SET is_qa = 0 WHERE id IN ('s1','s2','s3')").run();
  const r = await refreshInform(env, NOW);
  assert.equal(r.enforce, false);
  const rows = raw.prepare("SELECT user_id, hv_sales, hv_cents FROM inform_sellers").all();
  assert.deepEqual(rows.map((x) => x.user_id), ["s1"]);
  assert.equal(rows[0].hv_sales, 200); assert.equal(rows[0].hv_cents, 500000);
  // Demo/QA sellers never count.
  addUser(raw, "qa1"); raw.prepare("UPDATE users SET is_qa = 1 WHERE id = 'qa1'").run(); addSales(raw, "qa1", 250, 2500, NOW - DAY);
  await refreshInform(env, NOW);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM inform_sellers").get().n, 1);
});

test("inert while Stripe keys are missing: tracked, but no notices and no suspension", async () => {
  const { raw, env } = mem();
  addUser(raw, "s1"); addSales(raw, "s1", 200, 2500, NOW - 40 * DAY); addLot(raw, "l1", "s1");
  assert.equal(informEnforced(env), false);
  await refreshInform(env, NOW);
  await refreshInform(env, NOW + 30 * DAY);
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM notifications").get().n, 0);
  assert.equal(raw.prepare("SELECT suspended_at FROM inform_sellers").get().suspended_at, null);
  assert.equal(raw.prepare("SELECT status FROM lots WHERE id = 'l1'").get().status, "active");
  assert.equal(await informSalesBlock(env, "s1"), null);
  const v = await sellerView(env, NOW, "s1");
  assert.equal(v.status, "pending"); assert.equal(v.bank, "pending_stripe"); assert.equal(v.due_at, null);
  assert.equal((await adminOverview(env, NOW)).enforced, false);
});

test("enforced: notice, reminder, final notice, suspension hides listings; finishing restores", async () => {
  const { raw, env } = mem({ INFORM_ENFORCE: "true" });
  addUser(raw, "s1"); addSales(raw, "s1", 200, 2500, NOW - DAY); addLot(raw, "l1", "s1"); addLot(raw, "l2", "s1", "draft");
  let t = NOW;
  await refreshInform(env, t);
  let row = raw.prepare("SELECT * FROM inform_sellers WHERE user_id = 's1'").get();
  assert.ok(row.due_at >= t + 9 * DAY && row.due_at <= t + 11 * DAY, "deadline about 10 days out");
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM notifications").get().n, 1);
  assert.deepEqual(outstandingFor(row, { stripe_details_submitted: 0 }, true).sort(), ["bank", "contact", "tax"]);
  await refreshInform(env, t + 6 * DAY);                                                                 // inside the 5-day reminder window
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM notifications").get().n, 2);
  assert.equal(await informSalesBlock(env, "s1"), null);
  t = row.due_at + 60;
  await refreshInform(env, t);                                                                           // deadline passed: written final notice
  row = raw.prepare("SELECT * FROM inform_sellers WHERE user_id = 's1'").get();
  assert.ok(row.final_notice_at); assert.equal(row.suspended_at, null);
  assert.equal(Math.round((row.suspend_after_at - row.final_notice_at) / DAY), 10);
  assert.equal(raw.prepare("SELECT status FROM lots WHERE id = 'l1'").get().status, "active");
  await refreshInform(env, row.suspend_after_at + 5);                                                    // 10 days after notice: suspend
  row = raw.prepare("SELECT * FROM inform_sellers WHERE user_id = 's1'").get();
  assert.ok(row.suspended_at);
  assert.equal(raw.prepare("SELECT status, review_state FROM lots WHERE id = 'l1'").get().status, "hidden");
  assert.equal(raw.prepare("SELECT status FROM lots WHERE id = 'l2'").get().status, "draft");           // drafts untouched
  assert.ok(await informSalesBlock(env, "s1"));
  // The seller finishes: contact + Stripe Express ready -> verified, restored.
  raw.prepare("UPDATE inform_sellers SET contact_name = 'Sam Seller', contact_phone = '(918) 555-0123', contact_provided_at = ? WHERE user_id = 's1'").run(t);
  raw.prepare("UPDATE users SET stripe_account_id = 'acct_x', stripe_details_submitted = 1, stripe_payouts_enabled = 1, stripe_transfers_active = 1 WHERE id = 's1'").run();
  await refreshInform(env, row.suspend_after_at + 600);
  row = raw.prepare("SELECT * FROM inform_sellers WHERE user_id = 's1'").get();
  assert.equal(row.suspended_at, null); assert.equal(row.verification_status, "verified"); assert.ok(row.verified_at);
  assert.equal(row.bank_status, "stripe");
  assert.equal(raw.prepare("SELECT status, review_state FROM lots WHERE id = 'l1'").get().status, "active");
  assert.equal(await informSalesBlock(env, "s1"), null);
});

test("annual re-certification: notice, 10 days, then the normal path", async () => {
  const { raw, env } = mem({ INFORM_ENFORCE: "true" });
  addUser(raw, "s1"); addSales(raw, "s1", 200, 2500, NOW - DAY);
  await refreshInform(env, NOW);
  raw.prepare("UPDATE inform_sellers SET contact_name = 'Sam Seller', contact_phone = '(918) 555-0123', contact_provided_at = ?, due_at = NULL, reminded_at = NULL, need_started_at = NULL WHERE user_id = 's1'").run(NOW);
  raw.prepare("UPDATE users SET stripe_account_id = 'a', stripe_details_submitted = 1, stripe_payouts_enabled = 1, stripe_transfers_active = 1 WHERE id = 's1'").run();
  await refreshInform(env, NOW + 1);
  assert.equal(raw.prepare("SELECT verification_status FROM inform_sellers").get().verification_status, "verified");
  addSales(raw, "s1", 200, 2500, NOW + 366 * DAY - DAY, { tag: "later" });
  await refreshInform(env, NOW + 366 * DAY);
  const row = raw.prepare("SELECT * FROM inform_sellers").get();
  assert.ok(row.cert_notice_at); assert.ok(row.due_at > NOW + 366 * DAY);
  assert.ok(outstandingFor(row, { stripe_details_submitted: 1, stripe_payouts_enabled: 1, stripe_transfers_active: 1, stripe_account_id: "a" }, true).includes("certify"));
  raw.prepare("UPDATE inform_sellers SET last_certified_at = ? WHERE user_id = 's1'").run(NOW + 366 * DAY + 5);
  await refreshInform(env, NOW + 366 * DAY + 10);
  assert.equal(raw.prepare("SELECT due_at FROM inform_sellers").get().due_at, null);
});

test("$20,000 sellers are shown to buyers only once they gave their details", async () => {
  const { raw, env } = mem();
  addUser(raw, "s1"); addSales(raw, "s1", 200, 10000, NOW - DAY);
  await refreshInform(env, NOW);
  let info = await informListingInfo(env, "s1");
  assert.equal(info.high_volume, true); assert.equal(info.disclosure, undefined); assert.equal(info.report.phone, null);
  assert.equal(raw.prepare("SELECT disclosure_required FROM inform_sellers").get().disclosure_required, 1);
  raw.prepare("UPDATE inform_sellers SET disc_name='Sam Seller', disc_city='Tulsa', disc_state='OK', disc_country='US', disc_no_business_address=1, disc_no_business_phone=1, disc_provided_at=? WHERE user_id='s1'").run(NOW);
  info = await informListingInfo(env, "s1");
  assert.deepEqual(info.disclosure.address, { country: "US", state: "OK" });
  addUser(raw, "small"); assert.equal(await informListingInfo(env, "small"), null);
});

test("report this seller lands in the listing review queue", async () => {
  const { raw, env } = mem();
  addUser(raw, "s1"); addUser(raw, "b1"); addLot(raw, "lotA", "s1");
  assert.equal((await reportSeller(env, NOW, "b1", { sellerId: "s1", note: "x" })).status, 400);
  assert.equal((await reportSeller(env, NOW, "s1", { sellerId: "s1", note: "scam seller" })).status, 400);
  const r = await reportSeller(env, NOW, "b1", { sellerId: "s1", note: "Sent me a fake item" });   // from a profile: newest listing
  assert.equal(r.status, 201);
  const flag = raw.prepare("SELECT * FROM moderation_flags").get();
  assert.equal(flag.subject_type, "lot"); assert.equal(flag.subject_id, "lotA"); assert.equal(flag.signal, "suspicious_seller");
  assert.equal((await reportSeller(env, NOW, "b1", { lotId: "lotA", note: "again" })).status, 409);
  addUser(raw, "nolots"); assert.equal((await reportSeller(env, NOW, "b1", { sellerId: "nolots", note: "odd" })).status, 201);
  assert.equal(raw.prepare("SELECT subject_type FROM moderation_flags WHERE user_id = 'nolots'").get().subject_type, "user");
});

test("DMCA: removal, strikes, counter-notice restore, repeat infringer termination", async () => {
  const { raw, env } = mem();
  addUser(raw, "seller"); addUser(raw, "admin", { admin: true });
  for (const id of ["lot00001", "lot00002", "lot00003", "lot00004"]) addLot(raw, id, "seller");
  const notice = { claimant_name: "Pat Rights", claimant_address: "5 Elm", claimant_email: "pat@example.com", work: "My photo of a bicycle", material: "https://lot-ly.com/item/lot00001 https://lot-ly.com/item/lot00002 https://lot-ly.com/item/lot00003 https://lot-ly.com/item/nothere99", good_faith: true, accurate_authorized: true, signature: "Pat Rights" };
  const v = validateTakedown(notice);
  const filed = await fileNotice(env, NOW, { value: v.value, refs: v.refs, userId: null, ip: "1.2.3.4" });
  assert.equal(filed.items, 3);                                                                          // the unknown link is skipped
  assert.equal(raw.prepare("SELECT source FROM dmca_notices").get().source, "public");
  const items = raw.prepare("SELECT id, lot_id FROM dmca_items ORDER BY lot_id").all();
  let r = await removeItem(env, NOW, items[0].id, "admin", "ok");
  assert.equal(r.action, "warn"); assert.equal(raw.prepare("SELECT status FROM lots WHERE id = 'lot00001'").get().status, "hidden");
  assert.equal(raw.prepare("SELECT review_state FROM lots WHERE id = 'lot00001'").get().review_state, "dmca");
  assert.equal((await removeItem(env, NOW, items[0].id, "admin")).status, 409);
  r = await removeItem(env, NOW + 1, items[1].id, "admin");
  assert.equal(r.action, "final_warning");
  assert.equal(raw.prepare("SELECT suspended_at FROM users WHERE id = 'seller'").get().suspended_at, null);
  // Counter-notice on the first listing; not restorable before 10 business days, auto-restored after 14.
  const w = counterWindow(NOW + 2);
  raw.prepare("INSERT INTO dmca_counters (id, item_id, notice_id, seller_id, name, address, phone, signature, status, restore_after, restore_by, created_at) VALUES ('c1', ?, ?, 'seller', 'Sam', 'addr', '555', 'Sam', 'received', ?, ?, ?)").run(items[0].id, filed.id, w.restoreAfter, w.restoreBy, NOW + 2);
  assert.equal(await sweepDmca(env, w.restoreBy - 10), 0);
  assert.equal(await sweepDmca(env, w.restoreBy + 10), 1);
  assert.equal(raw.prepare("SELECT status FROM lots WHERE id = 'lot00001'").get().status, "active");
  assert.equal(raw.prepare("SELECT status FROM dmca_counters").get().status, "restored");
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM dmca_strikes WHERE reversed_at IS NOT NULL").get().n, 1);
  // Strike back to 1, so two more removals are needed for the third strike.
  r = await removeItem(env, NOW + 3, items[2].id, "admin");
  assert.equal(r.action, "final_warning");
  const f2 = await fileNotice(env, NOW + 4, { value: v.value, refs: ["lot00004"], userId: null, ip: "x" });
  const it4 = raw.prepare("SELECT id FROM dmca_items WHERE notice_id = ?").get(f2.id);
  r = await removeItem(env, NOW + 5, it4.id, "admin");
  assert.equal(r.action, "terminate"); assert.equal(r.terminated, true);
  const u = raw.prepare("SELECT suspended_at, suspend_reason FROM users WHERE id = 'seller'").get();
  assert.ok(u.suspended_at); assert.equal(u.suspend_reason, "Repeat copyright infringement");
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM lots WHERE seller_id = 'seller' AND status = 'active'").get().n, 0);
  // Undoing one strike (mistake found) reopens an account that was closed only for strikes.
  await restoreItem(env, NOW + 6, it4.id, "mistaken");
  assert.equal(raw.prepare("SELECT suspended_at FROM users WHERE id = 'seller'").get().suspended_at, null);
  const mine = await mineView(env, NOW + 7, "seller");
  assert.equal(mine.strikes, 2);
  const q = await adminQueue(env, NOW + 7, "all");
  assert.ok(q.notices.length >= 2); assert.equal(q.agent.status, "pending registration");
  assert.ok(raw.prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = 'seller'").get().n >= 4);
});

test("a seller saving details re-runs their path without rescanning orders (and is never dropped by it)", async () => {
  const { raw, env } = mem({ INFORM_ENFORCE: "true" });
  addUser(raw, "s1");
  const { processSeller } = await import("../src/inform.js");
  raw.prepare("INSERT INTO inform_sellers (user_id, qualified_at, first_seen_at, hv_sales, hv_cents, created_at, updated_at) VALUES ('s1', ?, ?, 210, 600000, ?, ?)").run(NOW - DAY, NOW - DAY, NOW, NOW);
  raw.prepare("UPDATE inform_sellers SET contact_name = 'Sam Seller', contact_phone = '(918) 555-0123', contact_provided_at = ? WHERE user_id = 's1'").run(NOW);
  const r = await processSeller(env, NOW, "s1", "stored", true, NOW - DAY);
  assert.equal(r.action, "start");
  assert.equal(raw.prepare("SELECT active FROM inform_sellers").get().active, 1);
  assert.deepEqual(r.outstanding.sort(), ["bank", "tax"]);                       // contact done, Stripe Express still to do
  assert.equal((await processSeller(env, NOW, "nobody", "stored", true, 0)).action, "none");
});
