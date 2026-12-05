import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { freshPaymentsDb } from "./helpers/d1-shim.mjs";
import { US_STATES, normalizeUsState, normalizeZip, isValidZip5, isUsCountry, validateAddress, MAX_SAVED_ADDRESSES } from "../../shared/address.js";
import {
  parsePresetBody, presetPublic, lotColumnsFromPreset, presetBlockReason, applyPresetToLot, detachPreset, shippingProfileOf,
  PLACEHOLDER_CENTS, MAX_PRESETS,
} from "../src/shipping-presets.js";
import { buyerRecords, attachBuyerRecords } from "../src/buyer-record.js";
import { bidNotice } from "../src/protections.js";
import { shipToFor, sellerMaySeeShipTo } from "../src/ship-to.js";
import { parseBulkBody } from "../src/seller-tools.js";

const NOW = 1_800_000_000;
const DAY = 86400;

// ---------- (a) addresses ----------
test("US states: 50 + DC, names and codes normalize, junk is rejected", () => {
  assert.equal(Object.keys(US_STATES).length, 51);
  assert.equal(normalizeUsState("or"), "OR");
  assert.equal(normalizeUsState(" Oregon "), "OR");
  assert.equal(normalizeUsState("new  york"), "NY");
  assert.equal(normalizeUsState("D.C."), "DC");
  assert.equal(normalizeUsState("pr"), "PR");
  assert.equal(normalizeUsState("AE"), "AE");
  for (const bad of ["", "ZZ", "Oregon State", "O", "12", null, undefined]) assert.equal(normalizeUsState(bad), null, String(bad));
});

test("ZIP: 5 digits or ZIP+4, normalized", () => {
  assert.equal(normalizeZip("97201"), "97201");
  assert.equal(normalizeZip("97201-1234"), "97201-1234");
  assert.equal(normalizeZip("972011234"), "97201-1234");
  assert.equal(normalizeZip("97201 1234"), "97201-1234");
  for (const bad of ["9720", "972011", "ABCDE", "97201-12", "", null]) assert.equal(normalizeZip(bad), null, String(bad));
  assert.ok(isValidZip5("02134"));
  assert.ok(!isValidZip5("02134-1111"));
  assert.ok(isUsCountry("USA") && isUsCountry("") && isUsCountry("United States") && !isUsCountry("CA"));
});

test("validateAddress: required fields name the field, US rules apply, ZIP+4 and state names normalize", () => {
  const good = { name: "  Ada   Lovelace ", line1: "12 Market St", line2: "", city: "Portland", state: "oregon", zip: "972011234", country: "usa", label: "Home" };
  const ok = validateAddress(good);
  assert.deepEqual(ok.address, { name: "Ada Lovelace", line1: "12 Market St", line2: "", city: "Portland", state: "OR", zip: "97201-1234", country: "US", label: "Home" });
  assert.equal(validateAddress(null).field, "address");
  for (const [k, field] of [["name", "name"], ["line1", "line1"], ["city", "city"], ["state", "state"], ["zip", "zip"]]) {
    const r = validateAddress({ ...good, [k]: " " });
    assert.equal(r.field, field, k);
    assert.ok(r.error && !r.address);
  }
  const badState = validateAddress({ ...good, state: "Narnia" });
  assert.equal(badState.field, "state"); assert.match(badState.error, /valid US state/);
  const badZip = validateAddress({ ...good, zip: "9720" });
  assert.equal(badZip.field, "zip"); assert.match(badZip.error, /5 digits/);
  // Default country is US, so a missing country is still validated.
  assert.equal(validateAddress({ ...good, country: undefined, zip: "x" }).field, "zip");
  // Outside the US the loose rules stay.
  const ca = validateAddress({ name: "Pat", line1: "1 Rue", city: "Montreal", state: "QC", zip: "H2X 1Y4", country: "ca" });
  assert.equal(ca.address.country, "CA"); assert.equal(ca.address.zip, "H2X 1Y4"); assert.equal(ca.address.state, "QC");
  // Long values are trimmed, not rejected.
  assert.equal(validateAddress({ ...good, name: "x".repeat(200) }).address.name.length, 80);
  assert.equal(MAX_SAVED_ADDRESSES, 10);
});

test("ship-to privacy: a seller sees the address only on a paid order; the buyer always sees their own", () => {
  const base = { ship_name: "Ada", ship_line1: "12 Market St", ship_line2: "", ship_city: "Portland", ship_state: "OR", ship_zip: "97201", ship_country: "US", checkout_completed_at: NOW };
  for (const status of ["pending", "shipped", "delivered", "picked_up", "confirmed"]) {
    assert.ok(sellerMaySeeShipTo({ ...base, status }), status);
    assert.equal(shipToFor({ ...base, status }, "seller").ship_address.line1, "12 Market St");
  }
  for (const status of ["awaiting_checkout", "awaiting_payment", "refunded"]) {
    const s = shipToFor({ ...base, status }, "seller");
    assert.equal(s.ship_address, null, status);
    assert.equal(s.ship_line1, null); assert.equal(s.ship_zip, null); assert.equal(s.ship_name, null);
    // The buyer still sees what they typed.
    assert.equal(shipToFor({ ...base, status }, "buyer").ship_address.line1, "12 Market St", status);
  }
  // A paid-looking status without a completed checkout stays hidden from the seller.
  assert.ok(!sellerMaySeeShipTo({ ...base, status: "pending", checkout_completed_at: null }));
  assert.equal(shipToFor({ status: "pending" }, "buyer").ship_address, null);
});

// ---------- (b) shipping presets ----------
test("preset parsing: name and size are required, size class fills dimensions and weight", () => {
  assert.match(parsePresetBody({}).error, /name/);
  assert.match(parsePresetBody({ name: "x" }).error, /small, medium or large/);
  assert.match(parsePresetBody({ name: "x", size_class: "huge" }).error, /small, medium or large/);
  const p = parsePresetBody({ name: "  Small   parcel ", size_class: "Small", price: "4.50" }).preset;
  assert.deepEqual(p, { name: "Small parcel", size_class: "small", length_in: 8, width_in: 6, height_in: 4, weight_oz: 16, handling_days: null, ship_from_zip: null, price_mode: "flat", price_cents: 450 });
  const big = parsePresetBody({ name: "Big", size_class: "large", length_in: "20.04", weight_oz: 200, handling_days: "2", ship_from_zip: "97201-1234", price_cents: 1500 }).preset;
  assert.equal(big.length_in, 20); assert.equal(big.weight_oz, 200); assert.equal(big.height_in, 12);
  assert.equal(big.handling_days, 2); assert.equal(big.ship_from_zip, "97201"); assert.equal(big.price_cents, 1500);
});

test("preset parsing: bounds and price modes", () => {
  const mk = (extra) => parsePresetBody({ name: "P", size_class: "medium", price_cents: 500, ...extra });
  assert.match(mk({ length_in: 0 }).error, /Length/);
  assert.match(mk({ width_in: 109 }).error, /Width/);
  assert.match(mk({ height_in: "abc" }).error, /Height/);
  assert.match(mk({ weight_oz: 1121 }).error, /Weight/);
  assert.match(mk({ handling_days: 6 }).error, /1 to 5/);
  assert.match(mk({ ship_from_zip: "9720" }).error, /5 digits/);
  assert.match(mk({ price_cents: -1 }).error, /between \$0/);
  assert.match(mk({ price_cents: 100001 }).error, /between \$0/);
  assert.match(mk({ price_mode: "bogus" }).error, /flat, free or calculated/);
  assert.match(parsePresetBody({ name: "P", size_class: "small" }).error, /flat shipping price/);
  // flat 0 is free; free ignores any price
  assert.equal(mk({ price_cents: 0 }).preset.price_mode, "free");
  const free = mk({ price_mode: "free", price_cents: 900 }).preset;
  assert.equal(free.price_mode, "free"); assert.equal(free.price_cents, 0);
  // calculated placeholder defaults per size class, or the seller's own estimate
  assert.equal(parsePresetBody({ name: "C", size_class: "large", price_mode: "calculated" }).preset.price_cents, PLACEHOLDER_CENTS.large);
  assert.equal(parsePresetBody({ name: "C", size_class: "small", price_mode: "calculated", price: 6.25 }).preset.price_cents, 625);
  assert.equal(parsePresetBody({ name: "C", size_class: "small", price_mode: "calculated", price_cents: 0 }).preset.price_cents, PLACEHOLDER_CENTS.small);
  assert.equal(MAX_PRESETS, 20);
});

test("preset update: untouched fields keep their values; a new size class resets measurements to its defaults", () => {
  const row = { name: "Books", size_class: "small", length_in: 9, width_in: 7, height_in: 3, weight_oz: 30, handling_days: 2, ship_from_zip: "97201", price_mode: "flat", price_cents: 400 };
  const same = parsePresetBody({ price_cents: 450 }, row).preset;
  assert.equal(same.length_in, 9); assert.equal(same.weight_oz, 30); assert.equal(same.handling_days, 2); assert.equal(same.ship_from_zip, "97201"); assert.equal(same.price_cents, 450);
  const bigger = parsePresetBody({ size_class: "large" }, row).preset;
  assert.equal(bigger.length_in, 18); assert.equal(bigger.weight_oz, 160); assert.equal(bigger.price_cents, 400);
  const explicit = parsePresetBody({ size_class: "large", weight_oz: 99 }, row).preset;
  assert.equal(explicit.weight_oz, 99); assert.equal(explicit.length_in, 18);
  const cleared = parsePresetBody({ handling_days: "", ship_from_zip: "" }, row).preset;
  assert.equal(cleared.handling_days, null); assert.equal(cleared.ship_from_zip, null);
  // switching to calculated without a price falls back to the class placeholder, not the old flat price
  assert.equal(parsePresetBody({ price_mode: "calculated" }, row).preset.price_cents, PLACEHOLDER_CENTS.small);
});

test("what a preset writes onto a listing, and what the USPS label flow reads back", () => {
  const flat = { id: "p1", ...parsePresetBody({ name: "Flat", size_class: "medium", handling_days: 1, ship_from_zip: "97201", price: 7 }).preset };
  assert.deepEqual(lotColumnsFromPreset(flat), {
    shipping_type: "flat", shipping_cents: 700, shipping_calc: null, handling_days: 1, package_preset: "medium",
    package_length_in: 12, package_width_in: 10, package_height_in: 8, package_weight_oz: 48, ship_from_zip: "97201", shipping_preset_id: "p1",
  });
  const free = lotColumnsFromPreset({ id: "p2", ...parsePresetBody({ name: "Free", size_class: "small", price_mode: "free" }).preset });
  assert.equal(free.shipping_type, "free"); assert.equal(free.shipping_cents, 0); assert.equal(free.shipping_calc, null);
  const calc = lotColumnsFromPreset({ id: "p3", ...parsePresetBody({ name: "Calc", size_class: "large", price_mode: "calculated" }).preset });
  assert.equal(calc.shipping_type, "flat"); assert.equal(calc.shipping_cents, 1600); assert.equal(calc.shipping_calc, "placeholder");

  const prof = shippingProfileOf({ ...calc, ship_from_zip: "97201", shipping_preset_id: "p3" });
  assert.equal(prof.ready, true);
  assert.deepEqual(prof.parcel, { size_class: "large", length_in: 18, width_in: 14, height_in: 12, weight_oz: 160 });
  assert.deepEqual(prof.buyer_price, { mode: "estimate", cents: 1600 });
  assert.equal(prof.ship_from_zip, "97201"); assert.equal(prof.preset_id, "p3");
  // Not ready without a ship-from ZIP; pickup never gets a label price.
  assert.equal(shippingProfileOf({ ...calc, ship_from_zip: null }).ready, false);
  assert.equal(shippingProfileOf({ shipping_type: "pickup" }).buyer_price.mode, "pickup");
  assert.equal(shippingProfileOf({ shipping_type: "free" }).buyer_price.mode, "free");
  assert.equal(shippingProfileOf(null).ready, false);
  assert.equal(presetPublic({ id: "p1", name: "n", size_class: "small", handling_days: null, price_mode: "free", price_cents: 0, user_id: "secret" }).user_id, undefined);
});

test("which listings can take a preset", () => {
  assert.equal(presetBlockReason({ status: "active", listing_type: "fixed", shipping_type: "flat" }), null);
  assert.equal(presetBlockReason({ status: "draft", listing_type: "auction", shipping_type: "free" }), null);
  assert.equal(presetBlockReason({ status: "scheduled", listing_type: "fixed", shipping_type: null }), null);
  assert.match(presetBlockReason({ status: "sold", listing_type: "fixed" }), /active, scheduled or draft/);
  assert.match(presetBlockReason({ status: "active", listing_type: "fixed", shipping_type: "pickup" }), /local pickup/);
  assert.match(presetBlockReason({ status: "active", listing_type: "auction", shipping_type: "flat" }, true), /already has bids/);
  assert.equal(presetBlockReason({ status: "active", listing_type: "fixed", shipping_type: "flat" }, true), null, "bids only matter for auctions");
  assert.match(presetBlockReason(null), /not found/);
});

test("bulk body accepts shipping_preset and needs a preset id", () => {
  assert.equal(parseBulkBody({ action: "shipping_preset", ids: ["a", "b", "a"], preset_id: "p1" }).presetId, "p1");
  assert.deepEqual(parseBulkBody({ action: "shipping_preset", ids: ["a", "b", "a"], preset_id: "p1" }).ids, ["a", "b"]);
  assert.match(parseBulkBody({ action: "shipping_preset", ids: ["a"] }).error, /Choose a shipping preset/);
  assert.match(parseBulkBody({ action: "nope", ids: ["a"] }).error, /shipping_preset/);
});

// ---------- DB-backed: presets on listings, track record, bid notice ----------
const setup = () => {
  const { raw, DB } = freshPaymentsDb();
  raw.exec(`ALTER TABLE lots ADD COLUMN shipping_type TEXT; ALTER TABLE lots ADD COLUMN shipping_cents INTEGER NOT NULL DEFAULT 0; ALTER TABLE lots ADD COLUMN handling_days INTEGER;
    ALTER TABLE lots ADD COLUMN package_preset TEXT; ALTER TABLE lots ADD COLUMN package_length_in REAL; ALTER TABLE lots ADD COLUMN package_width_in REAL; ALTER TABLE lots ADD COLUMN package_height_in REAL; ALTER TABLE lots ADD COLUMN package_weight_oz REAL;
    ALTER TABLE users ADD COLUMN created_at INTEGER;
    ALTER TABLE lots ADD COLUMN category TEXT; ALTER TABLE lots ADD COLUMN brand TEXT; ALTER TABLE lots ADD COLUMN condition TEXT;
    ALTER TABLE lots ADD COLUMN image_keys TEXT; ALTER TABLE lots ADD COLUMN image_width INTEGER; ALTER TABLE lots ADD COLUMN image_height INTEGER;
    ALTER TABLE lots ADD COLUMN created_at INTEGER; ALTER TABLE lots ADD COLUMN size TEXT; ALTER TABLE users ADD COLUMN is_demo INTEGER DEFAULT 0;
    ALTER TABLE users ADD COLUMN email_verified_at INTEGER; ALTER TABLE users ADD COLUMN username TEXT;
    ALTER TABLE lots ADD COLUMN reserve_price INTEGER; ALTER TABLE lots ADD COLUMN relisted_from TEXT; ALTER TABLE lots ADD COLUMN relisted_to TEXT;
    ALTER TABLE lots ADD COLUMN closed_reason TEXT; ALTER TABLE lots ADD COLUMN ends_at INTEGER;
    ALTER TABLE order_items ADD COLUMN created_at INTEGER; ALTER TABLE order_items ADD COLUMN title TEXT; ALTER TABLE order_items ADD COLUMN image_keys TEXT;
    ALTER TABLE orders ADD COLUMN ship_name TEXT; ALTER TABLE orders ADD COLUMN ship_line1 TEXT; ALTER TABLE orders ADD COLUMN ship_line2 TEXT;
    ALTER TABLE orders ADD COLUMN ship_city TEXT; ALTER TABLE orders ADD COLUMN ship_state TEXT; ALTER TABLE orders ADD COLUMN ship_zip TEXT;
    ALTER TABLE orders ADD COLUMN ship_country TEXT; ALTER TABLE orders ADD COLUMN subtotal INTEGER; ALTER TABLE orders ADD COLUMN discount INTEGER;
    ALTER TABLE orders ADD COLUMN discount_percent REAL;
    CREATE TABLE offers (id TEXT PRIMARY KEY, lot_id TEXT, buyer_id TEXT, amount INTEGER, status TEXT, auto_action TEXT);
    CREATE TABLE offer_items (offer_id TEXT, lot_id TEXT, price INTEGER, position INTEGER, PRIMARY KEY (offer_id, lot_id));
    CREATE TABLE reviews (id TEXT PRIMARY KEY, order_id TEXT, reviewer_id TEXT, reviewee_id TEXT, role TEXT, rating INTEGER, hidden_at INTEGER);
    CREATE TABLE addresses (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, line1 TEXT NOT NULL, line2 TEXT, city TEXT NOT NULL, state TEXT NOT NULL, zip TEXT NOT NULL, country TEXT NOT NULL DEFAULT 'US', is_default INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE blocks (blocker_id TEXT NOT NULL, blocked_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (blocker_id, blocked_id));
    CREATE TABLE auction_maxes (lot_id TEXT NOT NULL, bidder_id TEXT NOT NULL, max_amount INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (lot_id, bidder_id));`);
  for (const f of ["0036_order_cancellation", "0037_price_research", "0039_multi_quantity_variations", "0040_ratings_reservations_scheduling", "0041_seller_protections", "0042_addresses_shipping_presets"]) {
    raw.exec(readFileSync(new URL(`../migrations/${f}.sql`, import.meta.url), "utf8"));
  }
  return { raw, DB, env: { DB } };
};

test("applying a preset copies its values onto the listing, detaching keeps them", async () => {
  const { raw, env } = setup();
  raw.prepare("INSERT INTO users (id, email, name) VALUES ('s1','s@x.test','Seller')").run();
  raw.prepare("INSERT INTO lots (id, seller_id, title, status, listing_type, shipping_type, shipping_cents) VALUES ('l1','s1','Lamp','active','fixed','flat', 100), ('l2','s2','Other','active','fixed','flat', 100)").run();
  const preset = { id: "p1", ...parsePresetBody({ name: "Calc", size_class: "medium", price_mode: "calculated", handling_days: 2, ship_from_zip: "97201" }).preset };
  assert.equal(await applyPresetToLot(env, preset, "l1", "s1"), true);
  assert.equal(await applyPresetToLot(env, preset, "l2", "s1"), false, "another seller's listing is untouched");
  const l1 = raw.prepare("SELECT * FROM lots WHERE id = 'l1'").get();
  assert.equal(l1.shipping_cents, 900); assert.equal(l1.shipping_calc, "placeholder"); assert.equal(l1.shipping_preset_id, "p1");
  assert.equal(l1.package_preset, "medium"); assert.equal(l1.package_weight_oz, 48); assert.equal(l1.handling_days, 2); assert.equal(l1.ship_from_zip, "97201");
  assert.equal(raw.prepare("SELECT shipping_cents FROM lots WHERE id = 'l2'").get().shipping_cents, 100);
  assert.equal(shippingProfileOf(l1).ready, true);
  await detachPreset(env, "l1", "s1");
  const after = raw.prepare("SELECT * FROM lots WHERE id = 'l1'").get();
  assert.equal(after.shipping_preset_id, null); assert.equal(after.shipping_calc, null);
  assert.equal(after.shipping_cents, 900); assert.equal(after.ship_from_zip, "97201");
});

test("preset names are unique per seller, case-insensitively", () => {
  const { raw } = setup();
  const ins = (id, user, name) => raw.prepare("INSERT INTO shipping_presets (id, user_id, name, size_class, price_mode, price_cents, created_at, updated_at) VALUES (?,?,?, 'small', 'flat', 0, 1, 1)").run(id, user, name);
  ins("a", "u1", "Books");
  assert.throws(() => ins("b", "u1", "books"), /UNIQUE/);
  ins("c", "u2", "Books");
});

const people = (raw) => {
  raw.prepare("INSERT INTO users (id, email, name, created_at, email_verified_at) VALUES ('s1','s@x.test','Seller',?,?), ('a','a@x.test','A',?,?), ('b','b@x.test','B',?,NULL), ('c','c@x.test','C',?,?)")
    .run(NOW - 400 * DAY, NOW, NOW - 100 * DAY, NOW, NOW - 5 * DAY, NOW - 30 * DAY, NOW);
  const order = (id, buyer, status) => raw.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, fee, total, source, status, created_at, shipping, item_count) VALUES (?, ?, ?, 's1', 1000, 0, 1000, 'buy_now', ?, ?, 0, 1)").run(id, "lot-" + id, buyer, status, NOW - 10 * DAY);
  order("o1", "a", "confirmed"); order("o2", "a", "delivered"); order("o3", "a", "pending"); order("o4", "b", "awaiting_checkout"); order("o5", "c", "picked_up");
  raw.prepare("INSERT INTO buyer_strikes (id, buyer_id, seller_id, order_id, lot_id, amount, reason, created_at) VALUES ('k1','c','s1','ox','lx',1000,'expired',?)").run(NOW - 200 * DAY);
};

test("track record: completed purchases, member since, and 'no unpaid' only when true", async () => {
  const { raw, env } = setup();
  people(raw);
  const recs = await buyerRecords(env, ["a", "b", "c", "ghost", null]);
  assert.deepEqual(recs.get("a"), { completed_purchases: 2, member_since: NOW - 100 * DAY, no_unpaid: true });
  assert.deepEqual(recs.get("b"), { completed_purchases: 0, member_since: NOW - 5 * DAY, no_unpaid: true, email_unverified: true }); // Feature 46: b never verified their email; the flag is only present when true
  // c has a strike (even an old one): purchases and member-since show, the unpaid line is simply absent, and no strike data leaks.
  assert.deepEqual(recs.get("c"), { completed_purchases: 1, member_since: NOW - 30 * DAY });
  assert.ok(!JSON.stringify(recs.get("c")).match(/strike|unpaid/i));
  assert.equal(recs.has("ghost"), false);
  assert.equal((await buyerRecords(env, [])).size, 0);
});

test("attachBuyerRecords adds buyer_record by id and never throws", async () => {
  const { raw, env } = setup();
  people(raw);
  const rows = [{ id: 1, bidder_id: "a" }, { id: 2, bidder_id: "a" }, { id: 3, bidder_id: "b" }, { id: 4, bidder_id: "zzz" }];
  await attachBuyerRecords(env, rows, (r) => r.bidder_id);
  assert.equal(rows[0].buyer_record.completed_purchases, 2);
  assert.deepEqual(rows[1].buyer_record, rows[0].buyer_record);
  assert.equal(rows[2].buyer_record.completed_purchases, 0);
  assert.equal(rows[3].buyer_record, undefined);
  await attachBuyerRecords({ DB: { prepare() { throw new Error("db down"); } } }, [{ b: "a" }], (r) => r.b);
  assert.deepEqual(await attachBuyerRecords(env, null, (r) => r), null);
});

test("requirement warning: only verified-email and purchase rules, gentle wording, never strikes or blocks", async () => {
  const { raw, env } = setup();
  people(raw);
  const set = (cols) => raw.prepare(`UPDATE users SET ${cols} WHERE id = 's1'`).run();
  const lot = { id: "l1", seller_id: "s1", listing_type: "auction", status: "active" };
  const notice = (viewerId, l = lot) => bidNotice(env, NOW, { viewerId, lot: l });

  assert.equal(await notice("b"), null, "no rules, no notice");
  set("req_verified_email = 1");
  const v = await notice("b");
  assert.equal(v.code, "verify_email");
  assert.match(v.message, /asks bidders to have a verified email/);
  assert.match(v.steps[0], /Verify your email/);
  assert.equal(await notice("a"), null, "a verified viewer sees nothing");
  set("req_prior_purchase = 1, req_bid_threshold_cents = 2000");
  const both = await notice("b");
  assert.deepEqual(both.unmet, ["verify_email", "needs_purchase"]);
  assert.match(both.message, /on bids over \$20\.00 to have a verified email and at least one completed purchase/);
  assert.equal(both.threshold_cents, 2000); assert.equal(both.steps.length, 2);
  const needsBuy = await notice("c");
  assert.equal(needsBuy, null, "c is verified and has a completed purchase");
  raw.prepare("UPDATE users SET email_verified_at = ? WHERE id = 'b'").run(NOW);
  assert.equal((await notice("b")).code, "needs_purchase");
  assert.match((await notice("b")).steps[0], /Complete one purchase/);

  // Only for auctions, active, not the seller, signed-in.
  assert.equal(await notice("b", { ...lot, listing_type: "fixed" }), null);
  assert.equal(await notice("b", { ...lot, status: "ended" }), null);
  assert.equal(await notice("s1"), null);
  assert.equal(await notice(null), null);

  // Unpaid-strike gating alone never produces a notice, and its wording never appears in one.
  set("req_verified_email = 0, req_prior_purchase = 0, req_unpaid_block = 1");
  assert.equal(await notice("c"), null);
  set("req_verified_email = 1, req_prior_purchase = 1, req_bid_threshold_cents = 0, req_unpaid_block = 1");
  raw.prepare("UPDATE users SET email_verified_at = NULL WHERE id = 'c'").run();
  raw.prepare("DELETE FROM orders WHERE buyer_id = 'c'").run();
  const struck = await notice("c");
  assert.ok(struck && !JSON.stringify(struck).match(/strike|unpaid|block|banned|restrict/i), JSON.stringify(struck));
  assert.ok(!/over \$/.test(struck.message), "no threshold, no 'over $'");

  // A blocked viewer hears nothing here (the polite refusal comes if they try).
  raw.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES ('s1','b',?)").run(NOW);
  raw.prepare("UPDATE users SET email_verified_at = NULL WHERE id = 'b'").run();
  assert.equal(await notice("b"), null);
});
