import test from "node:test";
import assert from "node:assert/strict";
import { bundlePrompt } from "../../shared/bundle-prompt.js";

const tiers = [{ min: 2, pct: 10 }, { min: 4, pct: 15 }];

test("with tiers and an empty bundle the prompt lists the savings", () => {
  const p = bundlePrompt(tiers, 0);
  assert.equal(p.kind, "tiers");
  assert.equal(p.text, "Bundle and save: 2+ items 10% off · 4+ items 15% off.");
});
test("one item in the bundle asks for one more", () => {
  assert.equal(bundlePrompt(tiers, 1).text, "1 in your bundle. Add 1 more for 10% off.");
});
test("two items earn the first tier and point at the next", () => {
  assert.equal(bundlePrompt(tiers, 2).text, "2 in your bundle: 10% off. Add 2 more for 15%.");
});
test("the top tier says what was earned", () => {
  const p = bundlePrompt(tiers, 5);
  assert.equal(p.kind, "earned");
  assert.equal(p.text, "5 items in your bundle: 15% off.");
});
test("a seller with no discounts gets a plain prompt", () => {
  assert.equal(bundlePrompt([], 0).kind, "plain");
  assert.equal(bundlePrompt([], 0).text, "Buying more than one thing? Add them to a bundle and check out once.");
  assert.equal(bundlePrompt([], 2).kind, "started");
  assert.equal(bundlePrompt(null, 0).kind, "plain");
});
