// Feature 55: ship-back returns inside a Buyer Protection claim.
// When a buyer accepts a seller's return offer, we open (or link) a returns row so the
// buyer can add tracking and the seller can confirm receipt, which refunds and closes the claim.

import { RETURN_REASONS, trackingUrl } from "./shipping.js";

export const CLAIM_RETURN_SOURCE = "claim";

const CLAIM_REASON_TO_RETURN = {
  not_as_described: "not_as_described",
  damaged: "damaged",
  not_received: "other",
  counterfeit: "other",
  other: "other",
};

export const claimReasonToReturnReason = (reason) => {
  const mapped = CLAIM_REASON_TO_RETURN[String(reason || "")];
  if (mapped && RETURN_REASONS.includes(mapped)) return mapped;
  return "other";
};

export const newClaimReturnValues = ({ id, claim, now }) => ({
  id,
  order_id: claim.order_id,
  lot_id: claim.lot_id,
  buyer_id: claim.buyer_id,
  seller_id: claim.seller_id,
  status: "accepted",
  reason: claimReasonToReturnReason(claim.reason),
  claim_id: claim.id,
  source: CLAIM_RETURN_SOURCE,
  requested_at: now,
  accepted_at: now,
  updated_at: now,
});

/**
 * Decide how to attach a returns row when the buyer accepts a return offer.
 * There is at most one return per order (unique order_id).
 */
export const planClaimReturn = (existing, claim, now, newId) => {
  if (!claim || !claim.id || !claim.order_id) return { error: "Claim is missing" };
  if (!existing) return { action: "insert", row: newClaimReturnValues({ id: newId, claim, now }) };
  if (existing.status === "refunded" || existing.status === "received") {
    return { action: "reuse", row: existing };
  }
  return {
    action: "update",
    id: existing.id,
    // Re-open a requested or declined return so the claim can finish the ship-back.
    status: existing.status === "shipped" ? "shipped" : "accepted",
    claim_id: claim.id,
    now,
  };
};

export const shapeClaimReturn = (row) => {
  if (!row || !row.return_id) return null;
  return {
    id: row.return_id,
    status: row.return_status || null,
    carrier: row.return_carrier || null,
    tracking_number: row.return_tracking || null,
    shipped_at: row.return_shipped_at || null,
    received_at: row.return_received_at || null,
    source: row.return_source || null,
    tracking_url: trackingUrl(row.return_carrier, row.return_tracking),
  };
};

/** Who needs to do something next on a claim, including the linked return. */
export const claimNeedsAction = (role, claimStatus, returnStatus) => {
  if (role === "seller") {
    if (claimStatus === "open") return true;
    if (claimStatus === "return_accepted" && returnStatus === "shipped") return true;
    return false;
  }
  if (role === "buyer") {
    if (claimStatus === "return_offered") return true;
    if (claimStatus === "return_accepted" && (!returnStatus || returnStatus === "accepted")) return true;
    return false;
  }
  if (role === "admin") return claimStatus === "escalated";
  return false;
};

export const CLAIM_RETURN_SELECT = `
  ret.id AS return_id,
  ret.status AS return_status,
  ret.carrier AS return_carrier,
  ret.tracking_number AS return_tracking,
  ret.shipped_at AS return_shipped_at,
  ret.received_at AS return_received_at,
  ret.source AS return_source`;
