import test from "node:test";
import assert from "node:assert/strict";
import {
  claimReasonToReturnReason,
  newClaimReturnValues,
  planClaimReturn,
  shapeClaimReturn,
  claimNeedsAction,
  CLAIM_RETURN_SOURCE,
} from "../src/claim-returns.js";

const NOW = 1_800_000_000;
const claim = {
  id: "claim-1",
  order_id: "order-1",
  lot_id: "lot-1",
  buyer_id: "buyer-1",
  seller_id: "seller-1",
  reason: "not_as_described",
};

test("claim reasons map onto return reasons the returns table already accepts", () => {
  assert.equal(claimReasonToReturnReason("not_as_described"), "not_as_described");
  assert.equal(claimReasonToReturnReason("damaged"), "damaged");
  assert.equal(claimReasonToReturnReason("not_received"), "other");
  assert.equal(claimReasonToReturnReason("counterfeit"), "other");
  assert.equal(claimReasonToReturnReason("other"), "other");
  assert.equal(claimReasonToReturnReason("unknown"), "other");
  assert.equal(claimReasonToReturnReason(""), "other");
});

test("accepting a return offer opens a new accepted return linked to the claim", () => {
  const plan = planClaimReturn(null, claim, NOW, "ret-1");
  assert.equal(plan.action, "insert");
  assert.deepEqual(plan.row, newClaimReturnValues({ id: "ret-1", claim, now: NOW }));
  assert.equal(plan.row.status, "accepted");
  assert.equal(plan.row.claim_id, "claim-1");
  assert.equal(plan.row.source, CLAIM_RETURN_SOURCE);
  assert.equal(plan.row.reason, "not_as_described");
  assert.equal(plan.row.accepted_at, NOW);
});

test("an existing open or declined return on the same order is reused and linked", () => {
  const requested = planClaimReturn({ id: "ret-old", status: "requested", order_id: "order-1" }, claim, NOW, "ret-new");
  assert.equal(requested.action, "update");
  assert.equal(requested.id, "ret-old");
  assert.equal(requested.status, "accepted");
  assert.equal(requested.claim_id, "claim-1");

  const declined = planClaimReturn({ id: "ret-old", status: "declined" }, claim, NOW, "ret-new");
  assert.equal(declined.action, "update");
  assert.equal(declined.status, "accepted");

  const shipped = planClaimReturn({ id: "ret-old", status: "shipped" }, claim, NOW, "ret-new");
  assert.equal(shipped.action, "update");
  assert.equal(shipped.status, "shipped");

  const done = planClaimReturn({ id: "ret-old", status: "refunded" }, claim, NOW, "ret-new");
  assert.equal(done.action, "reuse");
  assert.equal(done.row.id, "ret-old");
});

test("planClaimReturn rejects a missing claim", () => {
  assert.equal(planClaimReturn(null, null, NOW, "ret-1").error, "Claim is missing");
});

test("shapeClaimReturn exposes only the fields the claim UI needs", () => {
  assert.equal(shapeClaimReturn(null), null);
  assert.equal(shapeClaimReturn({}), null);
  const shaped = shapeClaimReturn({
    return_id: "ret-1",
    return_status: "shipped",
    return_carrier: "USPS",
    return_tracking: "9400111899223197428001",
    return_shipped_at: NOW,
    return_received_at: null,
    return_source: "claim",
  });
  assert.equal(shaped.id, "ret-1");
  assert.equal(shaped.status, "shipped");
  assert.equal(shaped.carrier, "USPS");
  assert.equal(shaped.tracking_number, "9400111899223197428001");
  assert.equal(shaped.shipped_at, NOW);
  assert.equal(shaped.source, "claim");
  assert.ok(shaped.tracking_url && String(shaped.tracking_url).includes("9400111899223197428001"));
});

test("needs-action follows the ship-back steps on a return-accepted claim", () => {
  assert.equal(claimNeedsAction("seller", "open", null), true);
  assert.equal(claimNeedsAction("seller", "return_offered", null), false);
  assert.equal(claimNeedsAction("buyer", "return_offered", null), true);
  assert.equal(claimNeedsAction("buyer", "return_accepted", "accepted"), true);
  assert.equal(claimNeedsAction("buyer", "return_accepted", null), true);
  assert.equal(claimNeedsAction("seller", "return_accepted", "accepted"), false);
  assert.equal(claimNeedsAction("seller", "return_accepted", "shipped"), true);
  assert.equal(claimNeedsAction("buyer", "return_accepted", "shipped"), false);
  assert.equal(claimNeedsAction("seller", "resolved_refund", "refunded"), false);
  assert.equal(claimNeedsAction("admin", "escalated", null), true);
  assert.equal(claimNeedsAction("admin", "open", null), false);
});
