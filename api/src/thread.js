/**
 * Conversation / thread helpers for Feature 23 (Vinted-style messaging).
 * No outside realtime services: messages live in D1, photos in R2.
 */

export const IMAGE_KEY_RE = /^[a-f0-9-]{36}\.(jpe?g|png|webp|gif)$/i;

const isUniqueError = (e) => /UNIQUE/i.test(String(e && e.message ? e.message : e));

export const moneyText = (cents) => `$${(Number(cents || 0) / 100).toFixed(2)}`;

export function normalizeImageKey(raw) {
  const key = String(raw || "").trim();
  if (!key || key.includes("..") || key.includes("/") || key.includes("\\")) return null;
  return IMAGE_KEY_RE.test(key) ? key : null;
}

export function stateLotKey(lotId) {
  return lotId ? String(lotId) : "";
}

export function offerThreadBody(action, { amount, title, previousAmount, itemCount } = {}) {
  const n = Number(itemCount) || 0;
  const item = n > 1
    ? (title ? `${title} + ${n - 1} more` : `a bundle of ${n} items`)
    : (title || "the listing");
  const price = moneyText(amount);
  if (action === "sent") return `Offered ${price} on ${item}.`;
  if (action === "seller_sent") return `The seller offered ${price} on ${item}.`;
  if (action === "accepted") return `Offer of ${price} on ${item} was accepted. It's reserved for the buyer for 24 hours to buy.`;
  if (action === "auto_accepted") return `Offer of ${price} on ${item} was accepted automatically. It's reserved for the buyer for 24 hours to buy.`;
  if (action === "accepted_now") return `Offer of ${price} on ${item} was accepted. Checkout is next.`;
  if (action === "bought") return `The buyer bought ${item} at ${price} and is checking out.`;
  if (action === "expired") return `The accepted offer of ${price} on ${item} wasn't bought within 24 hours and has ended.`;
  if (action === "declined") return `Offer of ${price} on ${item} was declined.`;
  if (action === "withdrawn") return `The buyer withdrew their ${price} offer on ${item}.`;
  if (action === "countered") {
    const prev = previousAmount != null ? ` (was ${moneyText(previousAmount)})` : "";
    return `Counter-offer of ${price} on ${item}${prev}.`;
  }
  if (action === "auto_declined") return `Offer of ${price} on ${item} was below the seller's minimum and was declined.`;
  if (action === "auto_declined_rule") return `Offer of ${price} on ${item} was declined automatically. The seller can't accept that price right now.`;
  return `Offer update on ${item}: ${price}.`;
}

/** Feature 41: " Item: Size: M · Colour: Blue × 2." for orders out of a stocked listing; "" otherwise. */
export function orderLineText(order = {}) {
  const qty = Number(order.quantity) || 1;
  const label = order.variant_label || "";
  if (!label && qty <= 1) return "";
  const line = label ? (qty > 1 ? `${label} × ${qty}` : label) : `Quantity ${qty}`;
  return ` Item: ${line}.`;
}

export function orderThreadBody(event, order = {}) {
  const tracking = [order.carrier, order.tracking_number].filter(Boolean).join(" ");
  switch (event) {
    case "paid":
      return "Order paid. The seller can ship now." + orderLineText(order);
    case "placed": {
      const bundle = Number(order.item_count) > 1 ? ` This is a bundle of ${order.item_count} items.` : "";
      return (order.status === "pending"
        ? "Order paid. The seller can ship now."
        : "Order placed. Complete checkout so the seller can ship.") + bundle + (Number(order.item_count) > 1 ? "" : orderLineText(order));
    }
    case "shipped":
      return tracking ? `The seller shipped this order (${tracking}).` : "The seller shipped this order.";
    case "delivered":
      return "This order was marked delivered. Confirm when it arrives so the seller can be paid.";
    case "picked_up":
      return "This order was marked as picked up.";
    case "return_requested":
      return "A return was requested on this order.";
    case "return_accepted":
      return "The seller accepted the return.";
    case "return_declined":
      return "The seller declined the return.";
    case "return_shipped":
      return tracking ? `The return is on the way (${tracking}).` : "The return is on the way.";
    case "return_refunded":
      return "The return was received and the buyer was refunded.";
    case "cancelled":
      if (order.cancel_reason === "nonpayment") return "This order was cancelled because it wasn't paid for. No payment was taken."
      return order.cancel_by === "system"
        ? "This order was cancelled because it wasn't shipped in time. The buyer was refunded."
        : order.cancel_by === "seller" ? "The seller cancelled this order. The buyer was refunded." : "The buyer cancelled this order and was refunded.";
    case "cancel_requested":
      return "The buyer asked to cancel this order. The seller can approve or decline.";
    case "cancel_declined":
      return "The seller declined the cancellation request.";
    default:
      return "Order updated.";
  }
}

export async function postThreadMessage(env, {
  id, lotId, fromUser, toUser, body, now, kind = "user", imageKey = null, offerId = null,
}) {
  const mid = id || crypto.randomUUID();
  const text = body == null ? "" : String(body);
  await env.DB.prepare(
    "INSERT INTO messages (id, lot_id, from_user, to_user, body, created_at, kind, image_key, offer_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(mid, lotId || null, fromUser, toUser, text, now, kind || "user", imageKey || null, offerId || null).run();
  return mid;
}

/** Idempotent system/offer event. Returns false if the id already existed. */
export async function postThreadEvent(env, {
  id, lotId, fromUser, toUser, body, now, kind = "system", imageKey = null, offerId = null,
}) {
  if (!id || !fromUser || !toUser) return false;
  try {
    await postThreadMessage(env, { id, lotId, fromUser, toUser, body, now, kind, imageKey, offerId });
    return true;
  } catch (e) {
    if (isUniqueError(e)) return false;
    throw e;
  }
}

export async function unarchiveThread(env, { userId, otherId, lotId }) {
  if (!userId || !otherId) return;
  try {
    await env.DB.prepare(
      "UPDATE conversation_state SET archived_at = NULL WHERE user_id = ? AND other_id = ? AND lot_id = ?"
    ).bind(userId, otherId, stateLotKey(lotId)).run();
  } catch (_e) { /* best-effort */ }
}

export async function setThreadArchived(env, { userId, otherId, lotId, archived, now }) {
  const lotKey = stateLotKey(lotId);
  if (archived) {
    await env.DB.prepare(
      `INSERT INTO conversation_state (user_id, other_id, lot_id, archived_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, other_id, lot_id) DO UPDATE SET archived_at = excluded.archived_at`
    ).bind(userId, otherId, lotKey, now).run();
  } else {
    await env.DB.prepare(
      `INSERT INTO conversation_state (user_id, other_id, lot_id, archived_at) VALUES (?, ?, ?, NULL)
       ON CONFLICT(user_id, other_id, lot_id) DO UPDATE SET archived_at = NULL`
    ).bind(userId, otherId, lotKey).run();
  }
}

export async function postOfferThreadMessage(env, now, {
  action, offerId, lotId, lotTitle, amount, previousAmount, fromUser, toUser, id, itemCount,
}) {
  if (!fromUser || !toUser || !offerId) return null;
  const body = offerThreadBody(action, { amount, title: lotTitle, previousAmount, itemCount });
  const mid = id || `msg_off_${action}_${offerId}`;
  try {
    await postThreadEvent(env, {
      id: mid, lotId, fromUser, toUser, body, now, kind: "offer", offerId,
    });
    await unarchiveThread(env, { userId: toUser, otherId: fromUser, lotId });
  } catch (_e) { /* never block an offer on messaging */ }
  return mid;
}

export async function postOrderThreadEvent(env, now, order, event) {
  if (!order || !order.buyer_id || !order.seller_id) return false;
  const lotId = order.lot_id;
  if ((event === "paid" || event === "placed") && order.variant_label === undefined && order.quantity === undefined && order.id && Number(order.item_count || 1) <= 1) {
    // Feature 41: callers that only have the order row (e.g. the payment webhook) still get the variant and quantity.
    try {
      const line = await env.DB.prepare("SELECT variant_label, quantity FROM order_items WHERE order_id = ? AND stock_line = 1 LIMIT 1").bind(order.id).first();
      if (line) order = { ...order, variant_label: line.variant_label, quantity: line.quantity };
    } catch (_e) { /* columns arrive with migration 0039 */ }
  }
  const body = orderThreadBody(event, order);
  // Actor is implied by the event; the other party is the recipient.
  const sellerActs = ["shipped", "picked_up", "return_accepted", "return_declined", "return_refunded", "cancel_declined"];
  const fromUser = (sellerActs.includes(event) || (event === "cancelled" && order.cancel_by !== "buyer")) ? order.seller_id : order.buyer_id;
  const toUser = fromUser === order.seller_id ? order.buyer_id : order.seller_id;
  // Paid / placed / delivered can be triggered by either side or the system — notify the other
  // party as to_user, using the seller as from for system consistency when it's a system/cron event.
  let from = fromUser;
  let to = toUser;
  if (event === "paid" || event === "placed" || event === "delivered") {
    from = order.seller_id;
    to = order.buyer_id;
    // Also notify the seller on buyer-paid / delivered by posting a second? Keep one message in the
    // shared thread (both can read all messages in the conversation). One row is enough.
  }
  try {
    await postThreadEvent(env, {
      id: `msg_ord_${event}_${order.id}`,
      lotId, fromUser: from, toUser: to, body, now, kind: "system",
    });
    await unarchiveThread(env, { userId: to, otherId: from, lotId });
    if (event === "paid" || event === "placed" || event === "delivered" || event === "shipped") {
      await unarchiveThread(env, { userId: from, otherId: to, lotId });
    }
    return true;
  } catch (_e) {
    return false;
  }
}
