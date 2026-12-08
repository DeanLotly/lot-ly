/**
 * Feature 37: order cancellation. A cancelled order is stored as status 'refunded' (with cancelled_at set) so the
 * existing refund, wallet, relist and stats paths keep working. Helpers from index.js are injected through `deps`
 * ({ refundBuyer, walletInsert, notify, postOrderThreadEvent, activeClaimSql }) to avoid an import cycle.
 */
import { cleanCancelNote, cancelReasonLabel, autoCancelAtOf, SYSTEM_CANCEL_REASON, DEFAULT_HANDLING_DAYS, AUTO_CANCEL_EXTRA_DAYS } from "../../shared/cancel.js";

const money = (cents) => `$${(Number(cents) / 100).toFixed(2)}`;

/**
 * Cancels one unshipped order and refunds the buyer in full (ledger: back to their balance).
 * Atomic: the order must still be 'pending' with no active claim, so a concurrent "shipped" wins cleanly.
 * Returns true when this call cancelled it.
 */
export const cancelAndRefund = async (env, now, orderId, { by, reason, note }, deps) => {
  const fresh = await env.DB.prepare("SELECT * FROM orders WHERE id = ?").bind(orderId).first();
  if (!fresh || fresh.status !== "pending" || fresh.cancelled_at) return false;
  const total = Number(fresh.total != null ? fresh.total : (fresh.amount || 0) + (fresh.fee || 0) + (fresh.shipping || 0));
  const cleanNote = cleanCancelNote(note) || null;
  const meta = [now, by, reason || null, cleanNote];

  if (fresh.payment_method === "stripe") {
    // Card orders refund through Stripe (refundBuyer delegates); record who cancelled afterwards.
    const ok = await deps.refundBuyer(env, now, fresh);
    if (ok) await env.DB.prepare("UPDATE orders SET cancelled_at = ?, cancel_by = ?, cancel_reason = ?, cancel_note = ? WHERE id = ?").bind(...meta, orderId).run();
    return !!ok;
  }

  const batch = await env.DB.batch([
    env.DB.prepare(
      `UPDATE orders SET status = 'refunded', refunded_at = ?, updated_at = ?, payout_status = 'refund_due',
         cancelled_at = ?, cancel_by = ?, cancel_reason = ?, cancel_note = ?
       WHERE id = ? AND status = 'pending' AND payout_status = 'pending' AND cancelled_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.order_id = orders.id AND c.status IN ${deps.activeClaimSql})`
    ).bind(now, now, ...meta, orderId),
    env.DB.prepare("UPDATE users SET balance = COALESCE(balance, 0) + ? WHERE id = ? AND (SELECT payout_status FROM orders WHERE id = ?) = 'refund_due'").bind(total, fresh.buyer_id, orderId),
    env.DB.prepare("UPDATE orders SET payout_status = 'refunded' WHERE id = ? AND payout_status = 'refund_due'").bind(orderId),
    deps.walletInsert(env, { userId: fresh.buyer_id, type: "refund", amount: total, orderId, lotId: fresh.lot_id, description: "Refund: order cancelled", now, ifPayout: "refunded" }),
  ]);
  return batch[0].meta.changes > 0;
};

/** Tells the other side (and posts to the shared thread) after a successful cancellation. */
export const announceCancellation = async (env, now, order, { by, reason, note, actorId }, deps) => {
  const total = Number(order.total != null ? order.total : (order.amount || 0) + (order.fee || 0) + (order.shipping || 0));
  const what = order.title || "An order";
  const why = reason ? cancelReasonLabel(reason) : "";
  const withNote = (s) => (note ? `${s} Note: ${cleanCancelNote(note)}` : s);
  // Feature 41: a stocked order is restocked automatically (migration 0039 trigger), so there is nothing to relist.
  const after = order.stock_line ? "The stock was put back on your listing." : "You can relist the item.";
  const refundWhere = order.payment_method === "stripe" ? "to your card" : "to your balance";
  const base = { type: "order_cancelled", link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `order_cancelled:${order.id}` };
  if (by !== "buyer") {
    await deps.notify(env, now, {
      ...base, userId: order.buyer_id, actorId,
      title: "Your order was cancelled",
      body: withNote(`${what} was cancelled${by === "system" ? " because the seller did not ship it in time" : " by the seller"}${why && by === "seller" ? ` (${why})` : ""}. ${money(total)} was refunded ${refundWhere}.`),
    });
  }
  if (by !== "seller") {
    await deps.notify(env, now, {
      ...base, userId: order.seller_id, actorId,
      title: "An order was cancelled",
      body: withNote(by === "system"
        ? `${what} was cancelled because it wasn't shipped in time. The buyer was refunded. ${after}`
        : `The buyer cancelled ${what}${why ? ` (${why})` : ""}. ${after}`),
    });
  }
  await deps.postOrderThreadEvent(env, now, { ...order, cancel_by: by }, "cancelled");
  // A label bought through the shipping provider is refunded when it was never used (no-op without a provider key).
  if (deps.voidLabel) { try { await deps.voidLabel(env, now, order); } catch (_e) { /* the cron retries a failed void */ } }
};

/**
 * Cron pass: cancel orders that nobody shipped well past their handling time. Small, indexed, capped per run.
 */
export const autoCancelStale = async (env, now, deps) => {
  const horizon = (DEFAULT_HANDLING_DAYS + AUTO_CANCEL_EXTRA_DAYS) * 86400;
  // Cheap pre-filter on the oldest possible candidate; the exact cut-off uses each listing's handling time.
  const { results } = await env.DB.prepare(`
    SELECT o.*, l.title, l.handling_days
    FROM orders o JOIN lots l ON l.id = o.lot_id
    WHERE o.status = 'pending' AND o.cancelled_at IS NULL AND COALESCE(o.shipping_type, '') != 'pickup'
      AND o.checkout_completed_at IS NOT NULL AND o.checkout_completed_at <= ?1
      -- Feature 46: a seller who is away has the clock stopped, so nothing of theirs cancels itself meanwhile.
      AND NOT EXISTS (SELECT 1 FROM users su WHERE su.id = o.seller_id AND su.vacation_mode = 1 AND (su.vacation_until IS NULL OR su.vacation_until > ?2))
    ORDER BY o.checkout_completed_at LIMIT 25
  `).bind(now - Math.min(horizon, (1 + AUTO_CANCEL_EXTRA_DAYS) * 86400), now).all();
  let cancelled = 0;
  for (const o of results || []) {
    const at = autoCancelAtOf(o);
    if (at == null || now < at) continue;
    if (o.usps_accepted_at) continue; // a carrier already has it
    const ok = await cancelAndRefund(env, now, o.id, { by: "system", reason: SYSTEM_CANCEL_REASON, note: "" }, deps);
    if (!ok) continue;
    cancelled += 1;
    await announceCancellation(env, now, o, { by: "system", reason: SYSTEM_CANCEL_REASON, note: "", actorId: null }, deps);
  }
  return cancelled;
};
