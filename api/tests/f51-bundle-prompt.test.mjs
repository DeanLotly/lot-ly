import test from "node:test";
import assert from "node:assert/strict";
import { bundlePrompt, cartBundleNudge } from "../../shared/bundle-prompt.js";

const tiers = [{ min: 2, pct: 10 }, { min: 4, pct: 15 }];

test("with tiers and an empty cart the prompt lists the savings", () => {
  const p = bundlePrompt(tiers, 0);
  assert.equal(p.kind, "tiers");
  assert.equal(p.text, "Save when you buy more from this seller: 2+ items 10% off · 4+ items 15% off.");
});
test("one item in the cart asks for one more", () => {
  assert.equal(bundlePrompt(tiers, 1).text, "Add 1 more from this seller and save 10%.");
});
test("two items earn the first tier and point at the next", () => {
  assert.equal(bundlePrompt(tiers, 2).text, "You're saving 10%. Add 2 more from this seller and save 15%.");
});
test("the top tier says what was earned", () => {
  const p = bundlePrompt(tiers, 5);
  assert.equal(p.kind, "earned");
  assert.equal(p.text, "You're saving 15% on items from this seller.");
});
test("a seller with no discounts gets a plain prompt", () => {
  assert.equal(bundlePrompt([], 0).kind, "plain");
  assert.equal(bundlePrompt([], 0).text, "Buying more than one thing from this seller? Add them to your cart and check out together.");
  assert.equal(bundlePrompt([], 2).kind, "started");
  assert.equal(bundlePrompt(null, 0).kind, "plain");
});
test("a single 2-item tier is a short empty-cart prompt", () => {
  assert.equal(bundlePrompt([{ min: 2, pct: 10 }], 0).text, "Add 2 from this seller and save 10%.");
});
test("the cart page nudge names the seller and the next saving", () => {
  assert.equal(cartBundleNudge(tiers, 1, "Maya").text, "Add another item from Maya to save 10%");
  assert.equal(cartBundleNudge(tiers, 2, "Maya").text, "Add 2 more from Maya to save 15%");
  assert.equal(cartBundleNudge(tiers, 4, "Maya").kind, "earned");
  assert.equal(cartBundleNudge([], 1, "Maya"), null);
});
