import test from "node:test";
import assert from "node:assert/strict";
import { dropAmount, isMeaningfulDrop, priceDropNote, dropAlertsApply } from "../src/price-drop.js";
import { defaultMatrix, parseStoredPrefs, channelEnabled } from "../../shared/notify-prefs.js";

test("dropAmount gives the saving in cents and whole percent, and null when it is not a drop", () => {
  assert.deepEqual(dropAmount(6000, 4500), { cents: 1500, pct: 25 });
  assert.equal(dropAmount(4500, 6000), null);
  assert.equal(dropAmount(4500, 4500), null);
  assert.equal(dropAmount(0, 100), null);
  assert.equal(dropAmount("x", 100), null);
});

test("only a real saving alerts: 5% or $1.00 off", () => {
  assert.equal(isMeaningfulDrop(6000, 4500), true);
  assert.equal(isMeaningfulDrop(6000, 5990), false); // 10 cents
  assert.equal(isMeaningfulDrop(100000, 99500), true); // $5 off, 0.5%
  assert.equal(isMeaningfulDrop(1000, 940), true); // 6% = 60 cents
  assert.equal(isMeaningfulDrop(1000, 980), false); // 2% = 20 cents
  assert.equal(isMeaningfulDrop(5000, 6000), false);
});

test("the note keeps the words Price dropped and the old and new price", () => {
  const n = priceDropNote({ id: "abc 1", title: "Oak stool" }, 9000, 7200);
  assert.equal(n.title, "Price dropped · 20% off");
  assert.match(n.body, /Oak stool dropped from \$90\.00 to \$72\.00\. You save \$18\.00\./);
  assert.equal(n.link, "/item/abc%201");
  assert.equal(priceDropNote({ id: "x" }, 10000, 9999).title, "Price dropped");
});

test("alerts only for live buy-now listings", () => {
  assert.equal(dropAlertsApply({ listing_type: "fixed", status: "active" }), true);
  assert.equal(dropAlertsApply({ listing_type: "fixed", status: "draft" }), false);
  assert.equal(dropAlertsApply({ listing_type: "fixed", status: "sold" }), false);
  assert.equal(dropAlertsApply({ listing_type: "auction", status: "active" }), false);
  assert.equal(dropAlertsApply(null), false);
});

test("price drops are in-app by default; the instant email is an opt-in", () => {
  const m = defaultMatrix();
  assert.equal(m.price_drops.in_app, true);
  assert.equal(m.price_drops.email_instant, false);
  assert.equal(channelEnabled({ matrix: m }, "price_drop", "in_app"), true);
  assert.equal(channelEnabled({ matrix: m }, "price_drop", "email_instant"), false);
  const opted = parseStoredPrefs({ matrix: { price_drops: { email_instant: true } } });
  assert.equal(opted.matrix.price_drops.email_instant, true);
  // other categories keep their defaults
  assert.equal(m.offers.email_instant, true);
});
