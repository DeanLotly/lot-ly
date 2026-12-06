import test from "node:test";
import assert from "node:assert/strict";
import { reachedIndex, buildTimeline, nextStep } from "../../shared/order-timeline.js";

const labels = (o) => buildTimeline(o).map((s) => s.label + (s.done ? "+" : s.current ? "*" : "-")).join(" ");

test("order timeline: paid, shipped, delivered, confirmed, with the next step marked", () => {
  assert.equal(labels({ status: "pending", created_at: 1 }), "Paid+ Shipped* Delivered- Confirmed-");
  assert.equal(labels({ status: "shipped", shipped_at: 2 }), "Paid+ Shipped+ Delivered* Confirmed-");
  assert.equal(labels({ status: "delivered", delivered_at: 3 }), "Paid+ Shipped+ Delivered+ Confirmed*");
  assert.equal(labels({ status: "confirmed" }), "Paid+ Shipped+ Delivered+ Confirmed+");
});

test("order timeline: unpaid orders have nothing done, pickup has three steps, refunds end with their own step", () => {
  assert.equal(reachedIndex({ status: "awaiting_checkout" }), -1);
  assert.equal(labels({ status: "awaiting_payment" }), "Paid* Shipped- Delivered- Confirmed-");
  assert.equal(labels({ status: "pending", shipping_type: "pickup" }), "Paid+ Picked up* Confirmed-");
  assert.equal(labels({ status: "picked_up", shipping_type: "pickup" }), "Paid+ Picked up+ Confirmed*");
  assert.equal(labels({ status: "refunded", shipped_at: 5, refunded_at: 9 }), "Paid+ Shipped+ Delivered- Confirmed- Refunded+");
  assert.equal(labels({ status: "refunded", cancelled_at: 9 }), "Paid+ Shipped- Delivered- Confirmed- Cancelled+");
  assert.equal(buildTimeline({ status: "shipped", shipped_at: 2 })[1].at, 2);
});

test("order details next step: one clear action for each stage", () => {
  const keys = (o) => nextStep(o).buttons.map((b) => b.key);
  assert.equal(nextStep({ status: "awaiting_checkout" }).key, "checkout");
  assert.deepEqual(keys({ status: "awaiting_checkout" }), ["checkout"]);
  assert.equal(nextStep({ status: "awaiting_payment" }).key, "pay");
  assert.equal(nextStep({ status: "pending" }).key, "waiting");
  assert.ok(nextStep({ status: "pending", shipping_type: "pickup" }).title.includes("pickup"));
  assert.equal(nextStep({ status: "shipped", tracking_number: "1Z" }).key, "shipped");
  assert.ok(keys({ status: "shipped", tracking_number: "1Z" }).includes("track"));
  assert.equal(nextStep({ status: "delivered" }).key, "confirm");
  assert.ok(keys({ status: "delivered" }).includes("confirm"));
  assert.equal(nextStep({ status: "confirmed", can_review: true }).key, "review");
  assert.equal(nextStep({ status: "confirmed", can_review: true, my_review: { id: 1 } }).key, "done");
  assert.equal(nextStep({ status: "refunded", cancelled_at: 1 }).title, "This order was cancelled");
  assert.equal(nextStep({ status: "delivered", claim_active: true }).key, "claim");
  assert.equal(nextStep({ status: "weird", id: "abcdefghij" }).key, "other");
  assert.equal(nextStep(null).key, "other");
});
