import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import { buildLabelPreview, weightText, suggestService } from "../../shared/label-preview.js";
import { checkReplyReport, fileReplyReport, listReplyQueue, removeReply, restoreReply, closeReplyReports, countReplyReports } from "../src/reply-moderation.js";

const NOW = 1_800_000_000;
const DAY = 86400;

// ---------- label preview ----------
const ORDER = { id: "abcdef12-0000", ship_name: "Sam Buyer", ship_line1: "12 Elm St", ship_line2: "Apt 4", ship_city: "Austin", ship_state: "TX", ship_zip: "78701", ship_country: "US", ship_by: NOW + DAY };
const FROM = { name: "", line1: "9 Oak Ave", line2: "", city: "Portland", state: "OR", zip: "97201" };

test("label preview: from, to, weight, size and the order reference", () => {
  const p = buildLabelPreview({ order: ORDER, lines: [{ title: "Lamp", quantity: 1, weight_oz: 40, length_in: 12, width_in: 10, height_in: 8, package_preset: "medium" }], shipFrom: FROM, sellerName: "Pat Seller" });
  assert.equal(p.order_ref, "ABCDEF12");
  assert.deepEqual(p.to.lines, ["Sam Buyer", "12 Elm St", "Apt 4", "Austin, TX 78701"]);
  assert.deepEqual(p.from.lines, ["Pat Seller", "9 Oak Ave", "Portland, OR 97201"], "the seller's name stands in when the return address has none");
  assert.equal(p.package.weight_text, "2 lb 8 oz");
  assert.equal(p.package.dims_text, "12 × 10 × 8 in");
  assert.equal(p.service, "USPS Ground Advantage");
  assert.deepEqual(p.missing, []);
  assert.equal(p.preview_only, true);
});

test("label preview: a missing return address or weight is named, never invented", () => {
  const p = buildLabelPreview({ order: ORDER, lines: [{ title: "Vase", quantity: 2 }], shipFrom: { zip: "97201" }, sellerName: "Pat" });
  assert.deepEqual(p.missing.sort(), ["ship_from", "weight"]);
  assert.equal(p.package.weight_oz, null);
  assert.ok(p.notes.length === 2);
  const none = buildLabelPreview({ order: ORDER, lines: [{ title: "Vase", quantity: 1, weight_oz: 8 }], shipFrom: null, sellerName: "Pat" });
  assert.equal(none.from, null);
  assert.deepEqual(none.missing, ["ship_from"]);
});

test("label preview: quantities multiply weight, bundles add up, and one unknown weight makes the total unknown", () => {
  const two = buildLabelPreview({ order: ORDER, lines: [{ title: "Mug", quantity: 3, weight_oz: 10 }, { title: "Plate", quantity: 1, weight_oz: 20 }], shipFrom: FROM });
  assert.equal(two.package.weight_oz, 50);
  assert.equal(two.package.dims_text, null, "no single size for a bundle");
  const part = buildLabelPreview({ order: ORDER, lines: [{ title: "Mug", quantity: 1, weight_oz: 10 }, { title: "Plate", quantity: 1 }], shipFrom: FROM });
  assert.equal(part.package.weight_oz, null);
  assert.equal(part.package.partial_weight_oz, 10);
});

test("label preview: weight text and the 70 lb limit", () => {
  assert.equal(weightText(16), "1 lb");
  assert.equal(weightText(7.5), "7.5 oz");
  assert.equal(weightText(0), null);
  assert.match(suggestService(71 * 16), /Too heavy/);
  const heavy = buildLabelPreview({ order: ORDER, lines: [{ title: "Anvil", quantity: 1, weight_oz: 75 * 16 }], shipFrom: FROM });
  assert.ok(heavy.notes.some((n) => /70 lb/.test(n)));
});

test("label preview: a foreign country line is printed, a US one is not", () => {
  const us = buildLabelPreview({ order: { ...ORDER, ship_country: "USA" }, lines: [], shipFrom: FROM });
  assert.equal(us.to.lines.length, 4);
  const ca = buildLabelPreview({ order: { ...ORDER, ship_country: "Canada" }, lines: [], shipFrom: FROM });
  assert.equal(ca.to.lines[ca.to.lines.length - 1], "Canada");
});

// ---------- reply moderation ----------
const setup = () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, username TEXT);
    CREATE TABLE reviews (id TEXT PRIMARY KEY, order_id TEXT, reviewer_id TEXT, reviewee_id TEXT, rating INTEGER, body TEXT, reply TEXT, reply_at INTEGER, reply_edited_at INTEGER, reply_removed_at INTEGER, reply_removed_by TEXT);
    CREATE TABLE reports (id TEXT PRIMARY KEY, reporter_id TEXT NOT NULL, subject_type TEXT NOT NULL, subject_id TEXT NOT NULL, reason TEXT NOT NULL, note TEXT, status TEXT NOT NULL DEFAULT 'open', admin_note TEXT, reviewed_by TEXT, reviewed_at INTEGER, created_at INTEGER NOT NULL);
  `);
  raw.exec(readFileSync(new URL("../migrations/0045_reply_moderation.sql", import.meta.url), "utf8"));
  raw.exec(`INSERT INTO users VALUES ('s1','Seller One','seller1'),('b1','Buyer One','buyer1'),('b2','Buyer Two','buyer2'),('a1','Admin','admin');
    INSERT INTO reviews (id, reviewer_id, reviewee_id, rating, body, reply, reply_at) VALUES
      ('r1','b1','s1',5,'Great','Thanks so much!',${NOW - 2 * DAY}),
      ('r2','b2','s1',1,'Slow','You are an idiot',${NOW - 1 * DAY}),
      ('r3','b1','s1',4,'Ok','Old reply',${NOW - 60 * DAY});`);
  return { raw, env: { DB: makeD1(raw) } };
};

test("migration 0045 applies on top of 0043's review columns and is repeatable", () => {
  const { raw } = setup();
  raw.exec(readFileSync(new URL("../migrations/0045_reply_moderation.sql", import.meta.url), "utf8").split("\n").filter((l) => /^CREATE/.test(l)).join("\n"));
});

test("reporting: the seller can't report their own reply, reasons are checked, a reply that is gone can't be reported", () => {
  const rev = { reviewee_id: "s1", reply: "x", reply_removed_at: null };
  assert.equal(checkReplyReport(rev, "s1", "spam").code, "own_reply");
  assert.equal(checkReplyReport(rev, "b1", "nonsense").code, "reason");
  assert.equal(checkReplyReport({ ...rev, reply: null }, "b1", "spam").status, 404);
  assert.equal(checkReplyReport({ ...rev, reply_removed_at: NOW }, "b1", "spam").status, 404);
  assert.equal(checkReplyReport(null, "b1", "spam").status, 404);
  assert.equal(checkReplyReport(rev, "b1", "Harassment").ok, true, "reasons are matched without case");
});

test("reporting: one open report per person per reply, a second person adds to the count", async () => {
  const { env } = setup();
  const a = await fileReplyReport(env, NOW, { reviewId: "r2", reporterId: "b1", reason: "harassment", note: "  rude   words " });
  assert.ok(a.id);
  assert.deepEqual(await fileReplyReport(env, NOW, { reviewId: "r2", reporterId: "b1", reason: "spam" }), { duplicate: true });
  assert.ok((await fileReplyReport(env, NOW, { reviewId: "r2", reporterId: "b2", reason: "scam" })).id);
  assert.equal(await countReplyReports(env), 1, "counted per reply, not per report");
  const q = await listReplyQueue(env, "reported", NOW);
  assert.equal(q.length, 1);
  assert.equal(q[0].open_reports, 2);
  assert.equal(q[0].reports.length, 2);
  assert.equal(q[0].seller_name, "Seller One");
});

test("queue: recent shows the last 30 days only; removed shows removed replies with their text", async () => {
  const { env } = setup();
  const recent = await listReplyQueue(env, "recent", NOW);
  assert.deepEqual(recent.map((r) => r.id), ["r2", "r1"], "newest first, and the 60-day-old reply is left out");
  const review = await env.DB.prepare("SELECT * FROM reviews WHERE id = 'r2'").first();
  assert.equal(await removeReply(env, NOW, review, "a1", "  Insulting the buyer "), true);
  assert.deepEqual((await listReplyQueue(env, "recent", NOW)).map((r) => r.id), ["r1"]);
  const removed = await listReplyQueue(env, "removed", NOW);
  assert.equal(removed.length, 1);
  assert.equal(removed[0].removed_text, "You are an idiot");
  assert.equal(removed[0].removed_note, "Insulting the buyer");
  assert.equal(removed[0].reply, null, "a removed reply never reads as a live one");
});

test("removing closes the open reports as reviewed; keeping dismisses them", async () => {
  const { env, raw } = setup();
  await fileReplyReport(env, NOW, { reviewId: "r2", reporterId: "b1", reason: "harassment" });
  await fileReplyReport(env, NOW, { reviewId: "r1", reporterId: "b2", reason: "spam" });
  const review = await env.DB.prepare("SELECT * FROM reviews WHERE id = 'r2'").first();
  await removeReply(env, NOW, review, "a1", "");
  assert.equal(raw.prepare("SELECT status FROM reports WHERE subject_id = 'r2'").get().status, "reviewed");
  assert.equal(await closeReplyReports(env, NOW, "r1", "a1", "dismissed", "Reply kept"), 1);
  assert.equal(raw.prepare("SELECT status FROM reports WHERE subject_id = 'r1'").get().status, "dismissed");
  assert.equal(await countReplyReports(env), 0);
  assert.equal(await removeReply(env, NOW, { id: "r2", reply: null }, "a1", ""), false, "nothing left to remove");
});

test("restore: the text comes back, the removal marks clear, and a live reply can't be 'restored'", async () => {
  const { env, raw } = setup();
  const before = await env.DB.prepare("SELECT * FROM reviews WHERE id = 'r2'").first();
  assert.equal(await restoreReply(env, NOW, before), false, "not removed yet");
  await removeReply(env, NOW, before, "a1", "x");
  const removed = await env.DB.prepare("SELECT * FROM reviews WHERE id = 'r2'").first();
  assert.equal(removed.reply, null);
  assert.equal(await restoreReply(env, NOW, removed), true);
  const back = raw.prepare("SELECT * FROM reviews WHERE id = 'r2'").get();
  assert.equal(back.reply, "You are an idiot");
  assert.equal(back.reply_removed_at, null);
  assert.equal(back.reply_removed_text, null);
  assert.equal(await restoreReply(env, NOW, removed), false, "a second restore does nothing");
});
