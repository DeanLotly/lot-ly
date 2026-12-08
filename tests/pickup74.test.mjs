import test from "node:test";
import assert from "node:assert/strict";
import { pickupDayLabel, canOfferPickup, phoneLooksValid } from "../frontend/src/pickup74.js";

test("day labels", () => {
  assert.equal(pickupDayLabel("2026-12-09"), "Wed, Dec 9");
  assert.equal(pickupDayLabel("2027-01-04"), "Mon, Jan 4");
  assert.equal(pickupDayLabel("nope"), "nope");
  assert.equal(pickupDayLabel(null), "");
});

test("the pickup box is offered only for a purchased USPS label on an unshipped order with labels on", () => {
  const ok = { ship_labels_enabled: true, status: "pending", carrier: "USPS", ship_label: { status: "purchased" } };
  assert.equal(canOfferPickup(ok), true);
  assert.equal(canOfferPickup({ ...ok, ship_labels_enabled: false }), false, "no EasyPost key: hidden");
  assert.equal(canOfferPickup({ ...ok, status: "shipped" }), false);
  assert.equal(canOfferPickup({ ...ok, carrier: "UPS" }), false);
  assert.equal(canOfferPickup({ ...ok, ship_label: { status: "failed" } }), false);
  assert.equal(canOfferPickup({ ...ok, ship_label: null }), false);
  assert.equal(canOfferPickup(null), false);
});

test("phone check", () => {
  assert.equal(phoneLooksValid("918-555-0142"), true);
  assert.equal(phoneLooksValid("1 (918) 555 0142"), true);
  assert.equal(phoneLooksValid("555-0142"), false);
  assert.equal(phoneLooksValid(""), false);
});
