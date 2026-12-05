// Feature 37: order cancellation rules. Pure helpers shared by the API, the Account UI and the tests. No I/O.
//
// Who can cancel an unshipped order (status "pending"):
//  - the seller, any time, with a reason (the buyer is refunded in full);
//  - the buyer straight away during a short grace period after paying, or once the seller is late
//    (past the listing's handling time); otherwise the buyer sends a request the seller can approve or decline;
//  - the system, when an order sits unshipped long after its handling time (the buyer is refunded).

export const CANCEL_GRACE_SEC = 30 * 60
export const DEFAULT_HANDLING_DAYS = 3
// After the handling time passes, sellers get this many more days before the order cancels itself.
export const AUTO_CANCEL_EXTRA_DAYS = 4

export const SELLER_CANCEL_REASONS = [
  { id: "out_of_stock", label: "Item is no longer available" },
  { id: "buyer_requested", label: "Buyer asked me to cancel" },
  { id: "cant_ship", label: "I can't ship it in time" },
  { id: "damaged", label: "Item was damaged or lost" },
  { id: "other", label: "Other" },
]

export const BUYER_CANCEL_REASONS = [
  { id: "changed_mind", label: "I changed my mind" },
  { id: "found_cheaper", label: "Found it cheaper elsewhere" },
  { id: "ordered_by_mistake", label: "Ordered by mistake" },
  { id: "late_shipping", label: "Seller hasn't shipped on time" },
  { id: "other", label: "Other" },
]

export const SYSTEM_CANCEL_REASON = "seller_no_ship"

const LABELS = Object.fromEntries([
  ...SELLER_CANCEL_REASONS, ...BUYER_CANCEL_REASONS,
  { id: SYSTEM_CANCEL_REASON, label: "The seller didn't ship in time" },
  { id: "nonpayment", label: "Not paid" },
].map((r) => [r.id, r.label]))

export const cancelReasonLabel = (id) => LABELS[id] || "Cancelled"

export const isValidCancelReason = (role, id) => {
  const list = role === "seller" ? SELLER_CANCEL_REASONS : BUYER_CANCEL_REASONS
  return list.some((r) => r.id === id)
}

export const cleanCancelNote = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, 300)

export const handlingDaysOf = (order) => {
  const n = Number(order && order.handling_days)
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_HANDLING_DAYS
}

/**
 * Seconds of this order's handling time the seller spent away (Feature 46). Banked time lives in handling_paused_seconds;
 * while the seller is still away (`seller_away` with `seller_away_since`), the time so far counts too, so the clock is stopped.
 */
export const pausedSecondsOf = (order, nowSec = null) => {
  let paused = Math.max(0, Number(order && order.handling_paused_seconds) || 0)
  if (order && order.seller_away && nowSec != null && order.checkout_completed_at) {
    const from = Math.max(Number(order.checkout_completed_at) || 0, Number(order.seller_away_since) || 0)
    if (from && nowSec > from) paused += nowSec - from
  }
  return paused
}

/** Unix second after which an unshipped order counts as late. Pass nowSec so a seller who is away right now has the clock stopped. */
export const shipByOf = (order, nowSec = null) => (order && order.checkout_completed_at ? Number(order.checkout_completed_at) + handlingDaysOf(order) * 86400 + pausedSecondsOf(order, nowSec) : null)

/** Unix second when an unshipped, unpicked order cancels itself. */
export const autoCancelAtOf = (order, nowSec = null) => {
  const by = shipByOf(order, nowSec)
  return by == null ? null : by + AUTO_CANCEL_EXTRA_DAYS * 86400
}

/** Orders still open to cancellation. */
export const isCancellable = (order) => !!order && order.status === "pending" && !order.cancelled_at && !!order.checkout_completed_at

/**
 * What `role` ("buyer" | "seller") may do right now.
 * Returns { can_cancel, can_request, requested, declined, late, grace_ends_at, reasons } (all false/empty when nothing is allowed).
 */
export const cancelState = (order, role, nowSec, { claimActive = false } = {}) => {
  const none = { can_cancel: false, can_request: false, requested: false, declined: false, late: false, grace_ends_at: null, reasons: [] }
  if (!order || !isCancellable(order) || claimActive) return none
  const shipBy = shipByOf(order, nowSec)
  const late = shipBy != null && order.shipping_type !== "pickup" && nowSec >= shipBy
  const requested = !!order.cancel_requested_at && !order.cancel_request_declined_at
  const declined = !!order.cancel_request_declined_at
  if (role === "seller") {
    return { ...none, can_cancel: true, requested, declined, late, reasons: SELLER_CANCEL_REASONS }
  }
  const graceEnds = Number(order.checkout_completed_at) + CANCEL_GRACE_SEC
  const inGrace = nowSec <= graceEnds
  const instant = inGrace || late
  return {
    ...none,
    can_cancel: instant,
    can_request: !instant && !requested && !declined,
    requested: !instant && requested,
    declined: !instant && declined,
    late,
    grace_ends_at: inGrace ? graceEnds : null,
    reasons: BUYER_CANCEL_REASONS,
  }
}

/** Human line for a cancelled order, from the viewer's side. */
export const cancelledSummary = (order, role) => {
  if (!order || !order.cancelled_at) return null
  if (order.cancel_reason === "nonpayment") {
    return role === "seller" ? "Cancelled: the buyer didn't pay. You can relist the item, or offer an auction to another bidder from My listings." : "Cancelled because checkout wasn't completed in time. No payment was taken."
  }
  const who = order.cancel_by === "system" ? "Lot-ly" : order.cancel_by === "seller" ? (role === "seller" ? "You" : "The seller") : (role === "buyer" ? "You" : "The buyer")
  const verb = order.cancel_by === "system" ? "cancelled this order" : "cancelled this order"
  const reason = order.cancel_reason ? cancelReasonLabel(order.cancel_reason) : ""
  return `${who} ${verb}${reason ? `: ${reason}` : ""}.`
}

// Feature 39: the shop-profile cancellation rate. Seller-fault cancels (the seller cancelled for a reason
// other than "buyer asked", or Lot-ly cancelled because the seller didn't ship) over the orders that were
// placed and checked out in the last 90 days. Shown only from 5 orders so one cancel isn't a scarlet letter.
export const CANCEL_RATE_DAYS = 90
export const MIN_ORDERS_FOR_CANCEL_RATE = 5

export const SELLER_FAULT_SQL = "(cancelled_at IS NOT NULL AND (cancel_by = 'system' OR (cancel_by = 'seller' AND COALESCE(cancel_reason, '') != 'buyer_requested')))"

export const isSellerFaultCancel = (o) => !!(o && o.cancelled_at && (o.cancel_by === "system" || (o.cancel_by === "seller" && (o.cancel_reason || "") !== "buyer_requested")))

export const cancelRateSummary = (orders, sellerCancels) => {
  const n = Math.max(0, Math.floor(Number(orders) || 0))
  const c = Math.max(0, Math.min(n, Math.floor(Number(sellerCancels) || 0)))
  if (n < MIN_ORDERS_FOR_CANCEL_RATE) return { show: false, orders: n, cancels: c, percent: null, label: "" }
  const percent = Math.round((c * 1000) / n) / 10
  const shown = percent === Math.floor(percent) ? String(percent) : percent.toFixed(1)
  return { show: true, orders: n, cancels: c, percent, label: `${shown}% (${c} of ${n} orders, last ${CANCEL_RATE_DAYS} days)` }
}
