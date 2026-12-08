import test from "node:test";
import assert from "node:assert/strict";
import { wantsLiveShipRate, shipQuoteAddress } from "../frontend/src/ship-quote74.js";

const calc = { lot: { id: "l1", shipping_calc: "placeholder" }, shipping_type: "flat", shipping: 600, total: 2000 };

test("live rate: only with labels on, one listing, calculated shipping", () => {
  const on = { ship_labels_enabled: true };
  assert.equal(wantsLiveShipRate({ cfg: on, quote: calc }), true);
  assert.equal(wantsLiveShipRate({ cfg: { ship_labels_enabled: false }, quote: calc }), false, "no EasyPost key: checkout is unchanged");
  assert.equal(wantsLiveShipRate({ cfg: null, quote: calc }), false, "config not loaded yet");
  assert.equal(wantsLiveShipRate({ cfg: {}, quote: calc }), false);
  assert.equal(wantsLiveShipRate({ cfg: on, quote: { ...calc, lot: { id: "l1", shipping_calc: null } } }), false, "flat or free listing");
  assert.equal(wantsLiveShipRate({ cfg: on, quote: { ...calc, shipping_type: "pickup" } }), false);
  assert.equal(wantsLiveShipRate({ cfg: on, quote: { ...calc, items: [{}, {}] } }), false, "bundle");
  assert.equal(wantsLiveShipRate({ cfg: on, quote: calc, bundle: { lotIds: ["a"] } }), false);
  assert.equal(wantsLiveShipRate({ cfg: on, quote: calc, cart: true }), false);
  assert.equal(wantsLiveShipRate({ cfg: on, quote: calc, orderId: "o1" }), false, "an order already made keeps its price");
  assert.equal(wantsLiveShipRate({ cfg: on, quote: null }), false);
});

test("live rate address: saved address by id, typed address once complete, never while fields are missing", () => {
  assert.deepEqual(shipQuoteAddress("a1", {}, {}), { address_id: "a1" });
  const addr = { name: "", line1: "1 Main St", city: "Tulsa", state: "OK", zip: "74103", country: "US" };
  assert.equal(shipQuoteAddress("", addr, { name: "Enter the full name" }).address.name, "Buyer", "the name is not needed for a price");
  assert.equal(shipQuoteAddress("", addr, { zip: "Enter the ZIP code" }), null);
  assert.equal(shipQuoteAddress("", addr, { line1: "Enter the street address" }), null);
  assert.notEqual(shipQuoteAddress("", addr, { zip_state: "check ZIP" }), null, "ZIP/state doubt does not block a price");
  assert.equal(shipQuoteAddress("", { ...addr, name: " Sam " }, {}).address.name, "Sam");
});
