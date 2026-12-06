// Feature 50: the buyer's "Order details" timeline and next-step panel, as pure functions so they can be tested.
// Steps for a shipped order: Paid → Shipped → Delivered → Confirmed. Local pickup: Paid → Picked up → Confirmed.

const SHIP = [
  { key: "paid", label: "Paid", at: "created_at" },
  { key: "shipped", label: "Shipped", at: "shipped_at" },
  { key: "delivered", label: "Delivered", at: "delivered_at" },
  { key: "confirmed", label: "Confirmed", at: "confirmed_at" },
];
const PICKUP = [
  { key: "paid", label: "Paid", at: "created_at" },
  { key: "picked_up", label: "Picked up", at: "picked_up_at" },
  { key: "confirmed", label: "Confirmed", at: "confirmed_at" },
];
const UNPAID = new Set(["awaiting_checkout", "awaiting_payment"]);

/** Index of the last step that has happened (-1 when nothing has: the order is not paid yet). */
export function reachedIndex(order) {
  const defs = order && order.shipping_type === "pickup" ? PICKUP : SHIP;
  if (!order || UNPAID.has(order.status)) return -1;
  if (order.status === "confirmed") return defs.length - 1;
  if (order.status === "refunded") {
    let r = 0;
    for (let i = 1; i < defs.length; i++) if (order[defs[i].at]) r = i;
    return r;
  }
  const by = { pending: 0, shipped: 1, delivered: 2, picked_up: 1, disputed: 2 };
  let r = by[order.status] != null ? by[order.status] : 0;
  for (let i = r + 1; i < defs.length; i++) if (order[defs[i].at] && defs[i].key !== "confirmed") r = i;
  return r;
}

/** [{ key, label, at, done, current }]. `current` is the step the order is waiting on. A cancelled or refunded order ends with its own step. */
export function buildTimeline(order) {
  const defs = order && order.shipping_type === "pickup" ? PICKUP : SHIP;
  const reached = reachedIndex(order);
  const ended = order && order.status === "refunded";
  const steps = defs.map((d, i) => ({
    key: d.key, label: d.label, at: (i <= reached && order[d.at]) || null,
    done: i <= reached, current: !ended && i === reached + 1,
  }));
  if (ended) steps.push({ key: "refunded", label: order.cancelled_at ? "Cancelled" : "Refunded", at: order.refunded_at || order.cancelled_at || null, done: true, current: false });
  return steps;
}

const btn = (key, label, primary) => ({ key, label, primary: !!primary });

/** What is happening and what to do about it, in plain words: { key, tone, title, body, buttons }. */
export function nextStep(order) {
  const o = order || {};
  const tracked = !!(o.tracking_number || o.tracking_url);
  const returning = o.return_id && !["refunded", "rejected", "cancelled", "closed", "completed"].includes(String(o.return_status || ""));
  const extra = returning ? [btn("returns", "Track your return")] : [];
  if (o.status === "awaiting_checkout") return { key: "checkout", tone: "action", title: "Finish checking out", body: "Add a shipping address and pay to lock this in.", buttons: [btn("checkout", "Check out", true)] };
  if (o.status === "awaiting_payment") return { key: "pay", tone: "action", title: "Payment needed", body: "Pay by card on the secure payment page. The item is held for you for a short time.", buttons: [btn("pay", "Pay now", true)] };
  if (o.status === "refunded") return { key: "refunded", tone: "info", title: o.cancelled_at ? "This order was cancelled" : "This order was refunded", body: "Your money is on its way back to you.", buttons: [btn("message", "Message seller"), ...extra] };
  if (o.claim_active) return { key: "claim", tone: "warn", title: "Your claim is open", body: "The seller's payout is on hold while we look at it. You'll hear from us here.", buttons: [btn("viewclaim", "View claim", true), btn("message", "Message seller"), ...extra] };
  if (o.status === "pending") {
    if (o.shipping_type === "pickup") return { key: "waiting", tone: "info", title: "Waiting for pickup", body: "Message the seller to set a time. They'll mark it when you collect the item.", buttons: [btn("message", "Message seller", true), ...extra] };
    return { key: "waiting", tone: "info", title: "Waiting for the seller to ship", body: o.handling_paused ? "The seller is away right now, so shipping may take longer. Your payment is held until you confirm it arrived." : "You'll see tracking here as soon as it ships. Your payment is held until you confirm it arrived.", buttons: [btn("message", "Message seller", true), ...extra] };
  }
  if (o.status === "shipped") return { key: "shipped", tone: "info", title: "On its way", body: tracked ? "Follow the package, and confirm when it arrives." : "The seller marked it shipped. Confirm when it arrives.", buttons: [...(tracked ? [btn("track", "Track package", true)] : []), btn("message", "Message seller", !tracked), ...extra] };
  if (o.status === "delivered" || o.status === "picked_up") {
    const pick = o.status === "picked_up";
    return { key: "confirm", tone: "action", title: pick ? "Picked up. Is everything right?" : "Delivered. Is everything right?", body: "If it's as described, confirm so the seller gets paid. If not, open a claim before the window closes.", buttons: [btn("confirm", pick ? "Confirm I picked it up" : "Confirm I got it", true), ...(o.can_claim ? [btn("claim", "Something's wrong")] : []), btn("message", "Message seller"), ...extra] };
  }
  if (o.status === "confirmed") {
    if (o.can_review && !o.my_review) return { key: "review", tone: "good", title: "All done. How did it go?", body: "A quick review helps the next buyer, and the seller.", buttons: [btn("review", "Leave a review", true), btn("message", "Message seller"), ...extra] };
    return { key: "done", tone: "good", title: "All done", body: "Thanks for buying on Lot-ly.", buttons: [btn("message", "Message seller"), ...extra] };
  }
  return { key: "other", tone: "info", title: "Order #" + String(o.id || "").slice(0, 8), body: "Status: " + String(o.status || "unknown").replace(/_/g, " ") + ".", buttons: [btn("message", "Message seller")] };
}
