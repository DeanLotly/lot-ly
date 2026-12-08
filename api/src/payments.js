/**
 * Feature 30 business logic: card payments, seller payouts, transfers, refunds and webhook handling.
 * Everything is a no-op unless stripeConfigured(env) (secrets present); NEW card checkouts also need stripeEnabled(env). Helpers from index.js are injected through `deps`
 * ({ notify, postOrderThreadEvent, declineOtherPendingOffers }) to avoid an import cycle.
 */
import {
  stripeConfigured, webhookSecrets, verifyStripeSignature, createExpressAccount, createAccountLink, retrieveAccount, accountState, payoutStatusOf, payoutsReady,
  checkoutSessionParams, createCheckoutSession, retrieveCheckoutSession, expireCheckoutSession, createTransfer, reverseTransfer, createRefund,
  createOrphanRefund, CHECKOUT_MINUTES, ORDER_PAY_HOLD_SEC,
} from "./stripe.js";
import { applyOrderSalesTax, recordTaxTransaction, reverseTaxTransaction } from "./sales-tax.js";

const money = (cents) => `$${(Number(cents) / 100).toFixed(2)}`;
const siteUrl = (env) => String((env && env.SITE_URL) || "https://lot-ly.com").replace(/\/$/, "");

const walletRow = (env, { id, userId, type, amount, orderId, lotId, description, now }) =>
  env.DB.prepare(
    `INSERT OR IGNORE INTO wallet_transactions (id, user_id, type, amount, order_id, lot_id, description, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, userId, type, amount, orderId || null, lotId || null, description || null, now);

// ---------------------------------------------------------------- seller payouts (Connect Express)

const USER_STRIPE_COLS = "id, email, stripe_account_id, stripe_details_submitted, stripe_payouts_enabled, stripe_transfers_active, stripe_disabled_reason, stripe_requirements_due, stripe_synced_at";

export const loadPayoutUser = (env, userId) => env.DB.prepare(`SELECT ${USER_STRIPE_COLS} FROM users WHERE id = ?`).bind(userId).first();

export const payoutSummary = (user) => {
  const status = payoutStatusOf(user);
  return {
    enabled: true,
    status,
    ready: status === "ready",
    details_submitted: !!(user && user.stripe_details_submitted),
    requirements_due: Number(user && user.stripe_requirements_due) || 0,
  };
};

async function saveAccountState(env, now, userId, acct) {
  const s = accountState(acct);
  await env.DB.prepare(
    `UPDATE users SET stripe_details_submitted = ?, stripe_payouts_enabled = ?, stripe_transfers_active = ?, stripe_disabled_reason = ?, stripe_requirements_due = ?, stripe_synced_at = ? WHERE id = ?`
  ).bind(s.stripe_details_submitted, s.stripe_payouts_enabled, s.stripe_transfers_active, s.stripe_disabled_reason, s.stripe_requirements_due, now, userId).run();
}

/** Create the Express account if needed, then return a fresh onboarding link. */
export async function connectOnboard(env, now, userId) {
  const user = await loadPayoutUser(env, userId);
  if (!user) return { status: 404, error: "User not found" };
  let accountId = user.stripe_account_id;
  if (!accountId) {
    const made = await createExpressAccount(env, { userId, email: user.email });
    if (!made.ok || !made.data || !made.data.id) return { status: 502, error: "Could not start payout setup. Try again in a moment." };
    accountId = made.data.id;
    const claimed = await env.DB.prepare("UPDATE users SET stripe_account_id = ? WHERE id = ? AND stripe_account_id IS NULL").bind(accountId, userId).run();
    if (!claimed.meta.changes) {
      const again = await loadPayoutUser(env, userId);
      accountId = again && again.stripe_account_id ? again.stripe_account_id : accountId;
    }
  }
  const link = await createAccountLink(env, {
    accountId,
    refreshUrl: `${siteUrl(env)}/payouts/refresh`,
    returnUrl: `${siteUrl(env)}/payouts/return`,
  });
  if (!link.ok || !link.data || !link.data.url) return { status: 502, error: "Could not open payout setup. Try again in a moment." };
  return { status: 200, url: link.data.url, account_created: !user.stripe_account_id };
}

/** Status for Wallet and the return page; ?refresh=1 re-reads the account from Stripe. */
export async function connectStatus(env, now, userId, refresh) {
  let user = await loadPayoutUser(env, userId);
  if (!user) return { status: 404, error: "User not found" };
  if (refresh && user.stripe_account_id) {
    const res = await retrieveAccount(env, user.stripe_account_id);
    if (res.ok && res.data) {
      await saveAccountState(env, now, userId, res.data);
      user = await loadPayoutUser(env, userId);
    }
  }
  return { status: 200, payouts: payoutSummary(user) };
}

// ---------------------------------------------------------------- buyer payment

/** Create (or reuse) the hosted Checkout Session for an unpaid card order. */
export async function startOrderPayment(env, now, orderId, userId) {
  let order = await env.DB.prepare(
    `SELECT o.*, l.title AS lot_title, bu.email AS buyer_email FROM orders o JOIN lots l ON l.id = o.lot_id LEFT JOIN users bu ON bu.id = o.buyer_id WHERE o.id = ?`
  ).bind(orderId).first();
  if (!order) return { status: 404, error: "Order not found" };
  if (order.buyer_id !== userId) return { status: 403, error: "Not your order" };
  if (order.payment_method !== "stripe" || order.status !== "awaiting_payment") return { status: 409, error: "This order doesn't need a payment" };
  if (order.payment_status === "paid") return { status: 409, error: "This order is already paid" };

  if (order.stripe_session_id) {
    const existing = await retrieveCheckoutSession(env, order.stripe_session_id);
    if (existing.ok && existing.data) {
      if (existing.data.payment_status === "paid") return { status: 409, error: "This order is already paid" };
      if (existing.data.status === "open" && existing.data.url) return { status: 200, url: existing.data.url, session_id: existing.data.id, tax: Number(order.tax) || 0, total: Number(order.total) };
    }
  }
  const title = order.item_count > 1 ? `${order.lot_title} + ${order.item_count - 1} more` : order.lot_title;
  // Sales tax (inert unless Stripe Tax is on and this state is switched to collecting): adds orders.tax to the total for this payment.
  const taxed = await applyOrderSalesTax(env, now, order);
  if (!taxed.ok) return { status: 502, error: taxed.error };
  order = taxed.order;
  const params = checkoutSessionParams(order, { siteUrl: siteUrl(env), buyerEmail: order.buyer_email, title, expiresAt: now + CHECKOUT_MINUTES * 60 });
  const made = await createCheckoutSession(env, params, `cs_${order.id}_${order.stripe_session_id ? now : 0}`);
  if (!made.ok || !made.data || !made.data.url) {
    await env.DB.prepare("UPDATE orders SET payment_error = ?, updated_at = ? WHERE id = ?").bind(made.error ? made.error.message : "Could not start payment", now, order.id).run();
    return { status: 502, error: "Could not start the card payment. Try again in a moment." };
  }
  await env.DB.prepare(
    "UPDATE orders SET stripe_session_id = ?, payment_expires_at = ?, payment_error = NULL, updated_at = ? WHERE id = ? AND status = 'awaiting_payment'"
  ).bind(made.data.id, now + ORDER_PAY_HOLD_SEC, now, order.id).run();
  return { status: 200, url: made.data.url, session_id: made.data.id, tax: Number(order.tax) || 0, total: Number(order.total) };
}

const getOrderForIntent = async (env, pi) => {
  const id = pi && pi.metadata && pi.metadata.order_id;
  let order = id ? await env.DB.prepare("SELECT o.*, l.title AS lot_title FROM orders o JOIN lots l ON l.id = o.lot_id WHERE o.id = ?").bind(id).first() : null;
  if (!order && pi && pi.id) order = await env.DB.prepare("SELECT o.*, l.title AS lot_title FROM orders o JOIN lots l ON l.id = o.lot_id WHERE o.stripe_payment_intent = ?").bind(pi.id).first();
  return order;
};

const flagOrder = (env, now, orderId, flag, note, extra) =>
  env.DB.prepare(`UPDATE orders SET admin_flag = ?, admin_flag_note = ?, admin_flagged_at = ?, updated_at = ?${extra ? ", " + extra.sql : ""} WHERE id = ?`)
    .bind(flag, String(note || "").slice(0, 300), now, now, ...(extra ? extra.binds : []), orderId).run();

export async function onPaymentSucceeded(env, now, pi, deps) {
  const order = await getOrderForIntent(env, pi);
  if (!order) {
    // Only auto-refund payments that carry OUR order id: the Stripe account may be used for other things too.
    if (pi && pi.id && pi.metadata && pi.metadata.order_id) {
      const r = await createOrphanRefund(env, pi.id);
      return { note: r.ok ? "orphan_payment_refunded" : "orphan_payment_refund_failed" };
    }
    return { note: "no_order" };
  }
  if (order.payment_method !== "stripe") {
    await flagOrder(env, now, order.id, "payment_on_ledger_order", `PaymentIntent ${pi.id} succeeded for a ledger order`);
    return { note: "ledger_order_flagged" };
  }
  if (order.payment_status === "paid") return { note: "already_paid" };
  const received = Number(pi.amount_received != null ? pi.amount_received : pi.amount);
  if (received !== Number(order.total) || String(pi.currency || "usd").toLowerCase() !== "usd") {
    await flagOrder(env, now, order.id, "amount_mismatch", `Paid ${money(received)} ${pi.currency || ""}, expected ${money(order.total)} (${pi.id})`);
    return { note: "amount_mismatch_flagged" };
  }
  if (order.status !== "awaiting_payment") {
    const r = await createRefund(env, { orderId: order.id, paymentIntent: pi.id, reason: "duplicate" });
    return { note: r.ok ? "late_payment_refunded" : "late_payment_refund_failed" };
  }
  const chargeId = typeof pi.latest_charge === "string" ? pi.latest_charge : (pi.latest_charge && pi.latest_charge.id) || null;
  const upd = await env.DB.prepare(
    `UPDATE orders SET status = 'pending', payment_status = 'paid', paid_at = ?, checkout_completed_at = ?, stripe_payment_intent = ?, stripe_charge_id = ?,
       payment_error = NULL, payment_expires_at = NULL, updated_at = ? WHERE id = ? AND status = 'awaiting_payment' AND COALESCE(payment_status, '') != 'paid'`
  ).bind(now, now, pi.id, chargeId, now, order.id).run();
  if (!upd.meta.changes) return { note: "already_paid" };

  const title = order.lot_title ? (order.item_count > 1 ? `${order.lot_title} + ${order.item_count - 1} more` : order.lot_title) : "your listing";
  await deps.notify(env, now, {
    userId: order.seller_id, actorId: order.buyer_id, type: "item_sold",
    title: "Your item sold", body: `${title} was paid for by card (${money(order.total)}). Ship it and you'll be paid when the buyer confirms.`,
    link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `order_paid:${order.id}`,
  });
  await deps.postOrderThreadEvent(env, now, { ...order, status: "pending" }, "paid");
  try { await recordTaxTransaction(env, now, order); } catch (_e) { /* Stripe Tax record is best effort; the order is already paid */ }
  const seller = await loadPayoutUser(env, order.seller_id);
  if (!payoutsReady(seller)) {
    await deps.notify(env, now, {
      userId: order.seller_id, type: "item_sold", title: "Set up payouts to get paid",
      body: "Buyers now pay by card. Finish payout setup in your Wallet so your earnings can be sent to your bank.",
      link: "/account/wallet", entityType: "user", entityId: order.seller_id, eventKey: `payout_setup:${order.seller_id}`,
    });
  }
  return { note: "paid", order_id: order.id };
}

export async function onPaymentFailed(env, now, pi, deps) {
  const order = await getOrderForIntent(env, pi);
  if (!order || order.payment_method !== "stripe" || order.payment_status === "paid") return { note: "ignored" };
  const msg = (pi.last_payment_error && pi.last_payment_error.message) || "The card payment didn't go through.";
  await env.DB.prepare("UPDATE orders SET payment_status = 'failed', payment_error = ?, updated_at = ? WHERE id = ? AND status = 'awaiting_payment'").bind(String(msg).slice(0, 300), now, order.id).run();
  await deps.notify(env, now, {
    userId: order.buyer_id, type: "checkout_needed", title: "Your card payment didn't go through",
    body: "Open Orders and choose Pay now to try again with another card.", link: "/account/orders",
    entityType: "order", entityId: order.id, eventKey: `payment_failed:${order.id}:${pi.id}`,
  });
  return { note: "payment_failed_recorded" };
}

/** Release unpaid card orders after the hold: purchases/bundles relist the item(s); offer/auction orders go back to checkout. */
export async function expireUnpaidOrders(env, now) {
  if (!stripeConfigured(env)) return 0;
  const { results } = await env.DB.prepare(
    "SELECT id, source, stripe_session_id FROM orders WHERE status = 'awaiting_payment' AND payment_method = 'stripe' AND payment_expires_at IS NOT NULL AND payment_expires_at <= ? LIMIT 20"
  ).bind(now).all();
  let released = 0;
  for (const o of results || []) {
    if (o.stripe_session_id) {
      const s = await retrieveCheckoutSession(env, o.stripe_session_id);
      if (!s.ok) continue; // can't tell: try again next run
      if (s.data.payment_status === "paid") continue; // the webhook will mark it paid
      if (s.data.status === "open") {
        const ex = await expireCheckoutSession(env, o.stripe_session_id);
        if (!ex.ok) continue;
      }
    }
    if (o.source === "purchase" || o.source === "bundle") {
      const { results: items } = await env.DB.prepare("SELECT lot_id FROM order_items WHERE order_id = ?").bind(o.id).all();
      const ids = (items || []).map((i) => i.lot_id);
      const stmts = [env.DB.prepare("DELETE FROM order_items WHERE order_id = ? AND (SELECT status FROM orders WHERE id = ?) = 'awaiting_payment'").bind(o.id, o.id)];
      if (ids.length) stmts.push(env.DB.prepare(`UPDATE lots SET status = 'active' WHERE id IN (${ids.map(() => "?").join(",")}) AND status = 'sold' AND NOT EXISTS (SELECT 1 FROM order_items WHERE lot_id = lots.id)`).bind(...ids));
      stmts.push(env.DB.prepare("DELETE FROM orders WHERE id = ? AND status = 'awaiting_payment'").bind(o.id));
      await env.DB.batch(stmts);
    } else {
      await env.DB.prepare(
        `UPDATE orders SET status = 'awaiting_checkout', payment_method = 'ledger', payment_status = NULL, payment_expires_at = NULL, stripe_session_id = NULL, checkout_completed_at = NULL, updated_at = ?
         WHERE id = ? AND status = 'awaiting_payment'`
      ).bind(now, o.id).run();
    }
    released++;
  }
  return released;
}

// ---------------------------------------------------------------- hold, transfer, refund

const ORDER_FOR_TRANSFER = `SELECT o.*, u.stripe_account_id, u.stripe_details_submitted, u.stripe_payouts_enabled, u.stripe_transfers_active, u.stripe_disabled_reason
  FROM orders o JOIN users u ON u.id = o.seller_id WHERE o.id = ?`;

/**
 * Pay the seller's Connect account item + shipping (the platform keeps the fee). Idempotent and safe to retry:
 * orders wait in payout_status 'transfer_due' until the seller's account is ready.
 */
export async function settleTransfer(env, now, orderId, deps) {
  if (!stripeConfigured(env)) return { note: "disabled" };
  const o = await env.DB.prepare(ORDER_FOR_TRANSFER).bind(orderId).first();
  if (!o || o.payment_method !== "stripe") return { note: "not_card_order" };
  if (o.payout_status !== "transfer_due" && o.payout_status !== "transferring") return { note: "nothing_due" };
  if (o.admin_flag === "dispute") return { note: "held_for_dispute" };
  if (!payoutsReady(o)) {
    if (deps && deps.notify) {
      await deps.notify(env, now, {
        userId: o.seller_id, type: "order_confirmed", title: "Finish payout setup to receive your money",
        body: `${money((o.amount || 0) + (o.shipping || 0))} from a confirmed sale is waiting. Set up payouts in your Wallet and we'll send it.`,
        link: "/account/wallet", entityType: "order", entityId: o.id, eventKey: `payout_waiting:${o.id}`,
      });
    }
    return { note: "waiting_for_payout_setup" };
  }
  const lock = await env.DB.prepare(
    "UPDATE orders SET payout_status = 'transferring', updated_at = ? WHERE id = ? AND (payout_status = 'transfer_due' OR (payout_status = 'transferring' AND updated_at <= ?))"
  ).bind(now, o.id, now - 300).run();
  if (!lock.meta.changes) return { note: "locked" };
  const amount = (Number(o.amount) || 0) + (Number(o.shipping) || 0);
  const res = await createTransfer(env, { orderId: o.id, amount, destination: o.stripe_account_id, chargeId: o.stripe_charge_id });
  if (!res.ok || !res.data || !res.data.id) {
    await env.DB.prepare("UPDATE orders SET payout_status = 'transfer_due', payment_error = ?, updated_at = ? WHERE id = ? AND payout_status = 'transferring'")
      .bind(res.error ? res.error.message : "Transfer failed", now, o.id).run();
    return { note: "transfer_failed", error: res.error && res.error.message };
  }
  const done = await env.DB.batch([
    env.DB.prepare("UPDATE orders SET payout_status = 'paid', stripe_transfer_id = ?, payment_error = NULL, updated_at = ? WHERE id = ? AND payout_status = 'transferring'").bind(res.data.id, now, o.id),
    walletRow(env, { id: `wt_stripe_payout_${o.id}`, userId: o.seller_id, type: "stripe_payout", amount, orderId: o.id, lotId: o.lot_id, description: "Sent to your bank via Stripe", now }),
  ]);
  if (done[0].meta.changes && deps && deps.notify) {
    await deps.notify(env, now, {
      userId: o.seller_id, type: "order_confirmed", title: "Payout on its way",
      body: `${money(amount)} was sent to your connected account. Stripe pays it out to your bank on your payout schedule.`,
      link: "/account/wallet", entityType: "order", entityId: o.id, eventKey: `payout_sent:${o.id}`,
    });
  }
  return { note: "transferred", transfer_id: res.data.id };
}

/** Confirm/auto-confirm for a card order: mark confirmed + transfer_due atomically, then transfer. */
export async function releaseStripeOrder(env, now, order, extraSets, extraBinds, guardSql, deps) {
  const upd = await env.DB.prepare(
    `UPDATE orders SET status = 'confirmed', confirmed_at = ?, updated_at = ?, payout_status = 'transfer_due'${extraSets} WHERE id = ? AND status IN ('delivered', 'shipped', 'picked_up') AND payout_status = 'pending' AND payment_status = 'paid' ${guardSql}`
  ).bind(now, now, ...extraBinds, order.id).run();
  if (!upd.meta.changes) return false;
  try { await settleTransfer(env, now, order.id, deps); } catch (_e) { /* the retry job picks it up */ }
  return true;
}

export async function retryDueTransfers(env, now, deps) {
  if (!stripeConfigured(env)) return 0;
  const { results } = await env.DB.prepare(
    `SELECT id FROM orders WHERE payment_method = 'stripe' AND COALESCE(admin_flag, '') != 'dispute'
       AND (payout_status = 'transfer_due' OR (payout_status = 'transferring' AND updated_at <= ?)) LIMIT 10`
  ).bind(now - 300).all();
  let n = 0;
  for (const r of results || []) { const out = await settleTransfer(env, now, r.id, deps); if (out.note === "transferred") n++; }
  return n;
}

/** Refund a card order through Stripe: reverse the seller transfer if one was made, then refund the full charge. */
export async function refundStripeOrder(env, now, fresh, total, sellerPayout) {
  if (!stripeConfigured(env)) return false;
  if (fresh.payment_status !== "paid" || !fresh.stripe_payment_intent) return false;
  const prior = fresh.payout_status;
  if (!["pending", "transfer_due", "paid"].includes(prior)) return false;
  const lock = await env.DB.prepare("UPDATE orders SET payout_status = 'refunding', updated_at = ? WHERE id = ? AND payout_status = ? AND status != 'refunded'").bind(now, fresh.id, prior).run();
  if (!lock.meta.changes) return false;
  const fail = async (msg) => {
    await env.DB.prepare("UPDATE orders SET payout_status = ?, payment_error = ?, updated_at = ? WHERE id = ? AND payout_status = 'refunding'").bind(prior, String(msg || "Refund failed").slice(0, 300), now, fresh.id).run();
    return false;
  };
  if (prior === "paid" && fresh.stripe_transfer_id) {
    const rev = await reverseTransfer(env, { orderId: fresh.id, transferId: fresh.stripe_transfer_id, amount: sellerPayout });
    if (!rev.ok) return fail(rev.error && rev.error.message);
  }
  const ref = await createRefund(env, { orderId: fresh.id, paymentIntent: fresh.stripe_payment_intent, amount: total, reason: "requested_by_customer" });
  if (!ref.ok || !ref.data || !ref.data.id) return fail(ref.error && ref.error.message);
  const stmts = [
    env.DB.prepare("UPDATE orders SET status = 'refunded', refunded_at = ?, updated_at = ?, payout_status = 'refunded', payment_status = 'refunded', stripe_refund_id = ?, payment_error = NULL WHERE id = ? AND payout_status = 'refunding'").bind(now, now, ref.data.id, fresh.id),
    walletRow(env, { id: `wt_stripe_refund_${fresh.id}`, userId: fresh.buyer_id, type: "card_refund", amount: total, orderId: fresh.id, lotId: fresh.lot_id, description: "Refunded to your card", now }),
  ];
  if (prior === "paid") stmts.push(walletRow(env, { id: `wt_stripe_reversal_${fresh.id}`, userId: fresh.seller_id, type: "stripe_reversal", amount: -sellerPayout, orderId: fresh.id, lotId: fresh.lot_id, description: "Payout reversed", now }));
  await env.DB.batch(stmts);
  try { await reverseTaxTransaction(env, fresh); } catch (_e) { /* best effort */ }
  return true;
}

// ---------------------------------------------------------------- webhooks

async function onAccountUpdated(env, now, acct, deps) {
  if (!acct || !acct.id) return { note: "no_account" };
  let user = await env.DB.prepare("SELECT id FROM users WHERE stripe_account_id = ?").bind(acct.id).first();
  if (!user && acct.metadata && acct.metadata.user_id) user = await env.DB.prepare("SELECT id FROM users WHERE id = ? AND stripe_account_id IS NULL").bind(acct.metadata.user_id).first();
  if (!user) return { note: "unknown_account" };
  await env.DB.prepare("UPDATE users SET stripe_account_id = COALESCE(stripe_account_id, ?) WHERE id = ?").bind(acct.id, user.id).run();
  await saveAccountState(env, now, user.id, acct);
  const state = accountState(acct);
  if (state.stripe_details_submitted && state.stripe_payouts_enabled && state.stripe_transfers_active) {
    await deps.notify(env, now, {
      userId: user.id, type: "order_confirmed", title: "Payouts are set up",
      body: "Your payout account is ready. Confirmed sales will be sent to your bank.", link: "/account/wallet",
      entityType: "user", entityId: user.id, eventKey: `payouts_ready:${user.id}`,
    });
    const { results } = await env.DB.prepare("SELECT id FROM orders WHERE seller_id = ? AND payment_method = 'stripe' AND payout_status = 'transfer_due'").bind(user.id).all();
    for (const o of results || []) await settleTransfer(env, now, o.id, deps);
  }
  return { note: "account_synced", user_id: user.id };
}

async function onChargeRefunded(env, now, charge) {
  const pi = charge && charge.payment_intent;
  const order = pi ? await env.DB.prepare("SELECT id, status, payout_status, stripe_refund_id, payment_method FROM orders WHERE stripe_payment_intent = ?").bind(typeof pi === "string" ? pi : pi.id).first() : null;
  if (!order || order.payment_method !== "stripe") return { note: "no_order" };
  if (order.payout_status === "refunding" || (order.status === "refunded" && order.stripe_refund_id)) return { note: "our_refund" };
  const full = !!charge.refunded;
  await flagOrder(env, now, order.id, full ? "refunded_in_stripe" : "partial_refund_in_stripe",
    `Charge ${charge.id} refunded ${money(charge.amount_refunded)} of ${money(charge.amount)} outside the app. Reconcile the order manually.`);
  return { note: "refund_flagged", order_id: order.id };
}

async function onDisputeCreated(env, now, dispute) {
  const pi = dispute && dispute.payment_intent;
  let order = pi ? await env.DB.prepare("SELECT id FROM orders WHERE stripe_payment_intent = ?").bind(typeof pi === "string" ? pi : pi.id).first() : null;
  if (!order && dispute && dispute.charge) order = await env.DB.prepare("SELECT id FROM orders WHERE stripe_charge_id = ?").bind(typeof dispute.charge === "string" ? dispute.charge : dispute.charge.id).first();
  if (!order) return { note: "no_order" };
  await flagOrder(env, now, order.id, "dispute", `Dispute ${dispute.id}: ${dispute.reason || "unknown reason"}, ${money(dispute.amount || 0)}. Payout is on hold.`, { sql: "stripe_dispute_id = ?", binds: [dispute.id] });
  return { note: "dispute_flagged", order_id: order.id };
}

/** Verify, dedupe by event id, and dispatch one webhook delivery. Returns { status, body }. */
export async function handleStripeWebhook(env, request, now, deps) {
  if (!stripeConfigured(env)) return { status: 404, body: { error: "Card payments are not enabled" } };
  const raw = await request.text();
  const header = request.headers.get("Stripe-Signature");
  let verified = false;
  for (const secret of webhookSecrets(env)) {
    if ((await verifyStripeSignature(raw, header, secret, { now })).ok) { verified = true; break; }
  }
  if (!verified) return { status: 400, body: { error: "Invalid signature" } };
  let event;
  try { event = JSON.parse(raw); } catch { return { status: 400, body: { error: "Invalid payload" } }; }
  if (!event || !event.id || !event.type) return { status: 400, body: { error: "Invalid event" } };

  const ins = await env.DB.prepare("INSERT OR IGNORE INTO stripe_events (id, type, status, received_at) VALUES (?, ?, 'processing', ?)").bind(event.id, event.type, now).run();
  if (!ins.meta.changes) {
    const row = await env.DB.prepare("SELECT status, received_at FROM stripe_events WHERE id = ?").bind(event.id).first();
    if (row && (row.status === "processed" || (row.status === "processing" && now - row.received_at < 30))) return { status: 200, body: { received: true, duplicate: true } };
    await env.DB.prepare("UPDATE stripe_events SET status = 'processing', received_at = ? WHERE id = ?").bind(now, event.id).run();
  }
  const obj = event.data && event.data.object;
  try {
    let out = { note: "ignored" };
    if (event.type === "payment_intent.succeeded") out = await onPaymentSucceeded(env, now, obj, deps);
    else if (event.type === "payment_intent.payment_failed") out = await onPaymentFailed(env, now, obj, deps);
    else if (event.type === "charge.refunded") out = await onChargeRefunded(env, now, obj);
    else if (event.type === "account.updated") out = await onAccountUpdated(env, now, obj, deps);
    else if (event.type === "charge.dispute.created") out = await onDisputeCreated(env, now, obj);
    await env.DB.prepare("UPDATE stripe_events SET status = 'processed', note = ?, processed_at = ? WHERE id = ?").bind(out.note || null, now, event.id).run();
    return { status: 200, body: { received: true, result: out.note } };
  } catch (e) {
    await env.DB.prepare("UPDATE stripe_events SET status = 'failed', note = ? WHERE id = ?").bind(String(e && e.message ? e.message : e).slice(0, 200), event.id).run();
    return { status: 500, body: { error: "Webhook handler failed; Stripe will retry" } };
  }
}

export async function pruneStripeEvents(env, now) {
  await env.DB.prepare("DELETE FROM stripe_events WHERE received_at < ?").bind(now - 90 * 86400).run();
}

/** Admin list: flagged orders (disputes etc.) and card orders stuck in payout. */
export async function adminPayments(env) {
  const { results: flagged } = await env.DB.prepare(
    `SELECT o.id, o.status, o.payout_status, o.payment_status, o.total, o.amount, o.admin_flag, o.admin_flag_note, o.admin_flagged_at, o.stripe_dispute_id,
            o.buyer_id, o.seller_id, bu.name AS buyer_name, su.name AS seller_name
     FROM orders o LEFT JOIN users bu ON bu.id = o.buyer_id LEFT JOIN users su ON su.id = o.seller_id
     WHERE o.admin_flag IS NOT NULL ORDER BY o.admin_flagged_at DESC LIMIT 100`
  ).all();
  const waiting = await env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(amount + COALESCE(shipping, 0)), 0) AS cents FROM orders WHERE payment_method = 'stripe' AND payout_status IN ('transfer_due','transferring')").first();
  const unpaid = await env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'awaiting_payment'").first();
  return { flagged: flagged || [], awaiting_payout: { count: waiting.n || 0, cents: waiting.cents || 0 }, unpaid_orders: unpaid.n || 0 };
}

export async function clearOrderFlag(env, now, orderId) {
  const r = await env.DB.prepare("UPDATE orders SET admin_flag = NULL, admin_flag_note = NULL, admin_flagged_at = NULL, updated_at = ? WHERE id = ? AND admin_flag IS NOT NULL").bind(now, orderId).run();
  return r.meta.changes > 0;
}
