// Feature 43(b): second-chance offers. When an auction winner never pays (the order was cancelled for nonpayment) or an
// auction ended without meeting its reserve, the seller can offer the item to another bidder at that bidder's highest bid.
// The offer is open for 48 hours and only one can be open per listing (a unique index guarantees it). Accepting it creates
// an awaiting-checkout order for the listing, which the buyer completes in the normal checkout.
// Auctions only: they sell a single item, so there is no quantity or variation to hold. The reserve is waived by the seller
// choosing to send the offer (it is how a reserve-not-met auction gets a second chance).
import { buyerGate, isUniqueErr } from "./protections.js";

export const SECOND_CHANCE_HOURS = 48;
const money = (cents) => `$${(Number(cents || 0) / 100).toFixed(2)}`;

const shape = (o) => o && ({
  id: o.id, lot_id: o.lot_id, seller_id: o.seller_id, buyer_id: o.buyer_id, amount: o.amount, kind: o.kind, status: o.status,
  created_at: o.created_at, expires_at: o.expires_at, order_id: o.order_id || null,
  lot_title: o.lot_title || null, buyer_name: o.buyer_name || null, seller_name: o.seller_name || null,
});

/** Expire lapsed offers (lazy, per listing) so reads never show a dead offer as live. */
const expireLapsed = async (env, now, lotId) => {
  try { await env.DB.prepare("UPDATE second_chance_offers SET status = 'expired', responded_at = ? WHERE lot_id = ? AND status = 'pending' AND expires_at <= ?").bind(now, lotId, now).run(); } catch (_e) { /* migration 0041 */ }
};

/** The live offer on a listing, if any. */
export const activeOffer = async (env, now, lotId) => {
  await expireLapsed(env, now, lotId);
  try {
    const row = await env.DB.prepare(
      `SELECT o.*, u.name AS buyer_name FROM second_chance_offers o LEFT JOIN users u ON u.id = o.buyer_id WHERE o.lot_id = ? AND o.status = 'pending' AND o.expires_at > ?`
    ).bind(lotId, now).first();
    return shape(row);
  } catch (_e) { return null; }
};

/**
 * Can this listing get a second-chance offer, and who are the candidates?
 * Returns { eligible, code?, reason?, kind, active, candidates: [{ buyer_id, name, username, amount }] }.
 */
export const eligibility = async (env, now, lot) => {
  const no = (code, reason) => ({ eligible: false, code, reason, kind: null, active: null, candidates: [] });
  if (!lot) return no("not_found", "Listing not found");
  if (lot.listing_type === "fixed") return no("not_auction", "Second-chance offers are for auctions");
  if (lot.quantity != null) return no("not_auction", "Second-chance offers are for single-item auctions");
  if (lot.relisted_to) return no("relisted", "This listing was already relisted");
  const latest = await env.DB.prepare("SELECT id, buyer_id, status, cancel_reason FROM orders WHERE lot_id = ? ORDER BY created_at DESC LIMIT 1").bind(lot.id).first();
  let kind = null;
  if (lot.status === "ended" && lot.closed_reason === "reserve_not_met" && !latest) kind = "reserve_not_met";
  else if (lot.status === "sold" && latest && latest.status === "refunded" && latest.cancel_reason === "nonpayment") kind = "nonpayment";
  if (!kind) return no("not_eligible", "A second-chance offer is possible when the winner didn't pay, or the reserve wasn't met");
  const active = await activeOffer(env, now, lot.id);
  if (active) return { eligible: false, code: "active_offer", reason: "An offer is already open on this listing", kind, active, candidates: [] };
  const skip = new Set([lot.seller_id]);
  try {
    const { results: struck } = await env.DB.prepare("SELECT buyer_id FROM buyer_strikes WHERE lot_id = ?").bind(lot.id).all();
    for (const r of struck || []) skip.add(r.buyer_id);
    const { results: prior } = await env.DB.prepare("SELECT buyer_id FROM second_chance_offers WHERE lot_id = ?").bind(lot.id).all();
    for (const r of prior || []) skip.add(r.buyer_id);
  } catch (_e) { /* migration 0041 */ }
  if (latest && latest.buyer_id) skip.add(latest.buyer_id);
  const { results } = await env.DB.prepare(
    `SELECT m.bidder_id AS buyer_id, m.max_amount AS amount, u.name, u.username
     FROM auction_maxes m JOIN users u ON u.id = m.bidder_id
     WHERE m.lot_id = ? ORDER BY m.max_amount DESC, m.created_at ASC LIMIT 25`
  ).bind(lot.id).all();
  const candidates = [];
  for (const r of results || []) {
    if (skip.has(r.buyer_id)) continue;
    if (await buyerGate(env, now, { actorId: r.buyer_id, otherId: lot.seller_id, action: "buy" })) continue;
    candidates.push({ buyer_id: r.buyer_id, name: r.name || r.username || "Bidder", username: r.username || null, amount: Number(r.amount) || 0 });
    if (candidates.length >= 5) break;
  }
  return { eligible: candidates.length > 0, code: candidates.length ? undefined : "no_candidates", reason: candidates.length ? undefined : "No other bidder is eligible for an offer", kind, active: null, candidates };
};

/** Seller sends the offer. deps: { notify, postThreadEvent, unarchiveThread }. */
export const createSecondChance = async (env, now, { lot, sellerId, buyerId }, deps) => {
  const el = await eligibility(env, now, lot);
  if (el.code === "active_offer") return { error: "You already have a second-chance offer open on this listing. It can be withdrawn or has to run out first.", code: "active_offer", status: 409 };
  if (!el.eligible && el.code !== undefined) return { error: el.reason, code: el.code, status: 409 };
  const cand = el.candidates.find((c) => c.buyer_id === buyerId);
  if (!cand) return { error: "Choose one of the bidders listed", code: "not_candidate", status: 400 };
  const id = `sc_${crypto.randomUUID()}`;
  const expires = now + SECOND_CHANCE_HOURS * 3600;
  try {
    await env.DB.prepare(
      "INSERT INTO second_chance_offers (id, lot_id, seller_id, buyer_id, amount, kind, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)"
    ).bind(id, lot.id, sellerId, buyerId, cand.amount, el.kind, now, expires).run();
  } catch (e) {
    if (isUniqueErr(e)) return { error: "You already have a second-chance offer open on this listing.", code: "active_offer", status: 409 };
    throw e;
  }
  const title = lot.title || "this item";
  await deps.notify(env, now, {
    userId: buyerId, actorId: sellerId, type: "second_chance_offer",
    title: "A second chance to buy",
    body: `The seller is offering you ${title} for ${money(cand.amount)}, your highest bid. It's open for ${SECOND_CHANCE_HOURS} hours: accept it to go to checkout.`,
    link: `/account/messages/${encodeURIComponent(lot.id + "." + sellerId)}`, entityType: "second_chance", entityId: id, eventKey: `second_chance_offer:${id}`,
  });
  try {
    await deps.postThreadEvent(env, { id: `msg_sc_${id}`, lotId: lot.id, fromUser: sellerId, toUser: buyerId, kind: "system", now,
      body: `Second-chance offer: ${title} for ${money(cand.amount)}, open for ${SECOND_CHANCE_HOURS} hours.` });
    await deps.unarchiveThread(env, { userId: buyerId, otherId: sellerId, lotId: lot.id });
  } catch (_e) { /* never block an offer on messaging */ }
  return { ok: true, offer: shape({ id, lot_id: lot.id, seller_id: sellerId, buyer_id: buyerId, amount: cand.amount, kind: el.kind, status: "pending", created_at: now, expires_at: expires, buyer_name: cand.name, lot_title: lot.title }) };
};

/** Buyer accepts: claims the offer, creates the awaiting-checkout order. deps: { createOrder, notify, postThreadEvent, postOrderThreadEvent }. */
export const acceptSecondChance = async (env, now, offer, buyerId, deps) => {
  if (!offer || offer.buyer_id !== buyerId) return { error: "Offer not found", status: 404 };
  if (offer.status !== "pending") return { error: offer.status === "accepted" ? "You already accepted this offer" : "This offer is no longer open", code: offer.status, status: 409 };
  if (Number(offer.expires_at) <= now) return { error: "This offer has expired", code: "expired", status: 409 };
  const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(offer.lot_id).first();
  if (!lot || lot.relisted_to) return { error: "This listing is no longer available", code: "unavailable", status: 409 };
  const gate = await buyerGate(env, now, { actorId: buyerId, otherId: offer.seller_id, action: "buy" });
  if (gate) return { error: gate.error, code: gate.code, status: gate.status };
  const claim = await env.DB.prepare("UPDATE second_chance_offers SET status = 'accepted', responded_at = ? WHERE id = ? AND status = 'pending' AND expires_at > ?").bind(now, offer.id, now).run();
  if (!claim.meta.changes) return { error: "This offer is no longer open", code: "closed", status: 409 };
  const giveBack = async () => { try { await env.DB.prepare("UPDATE second_chance_offers SET status = 'withdrawn' WHERE id = ?").bind(offer.id).run(); } catch (_e) { /* ignore */ } };
  // The listing is free again only when no live order holds it. A cancelled-for-nonpayment order gives up its item line.
  const live = await env.DB.prepare("SELECT 1 AS x FROM orders WHERE lot_id = ? AND stock_line IS NULL AND (status != 'refunded' OR COALESCE(cancel_reason, '') != 'nonpayment') LIMIT 1").bind(lot.id).first();
  if (live) { await giveBack(); return { error: "This listing is no longer available", code: "unavailable", status: 409 }; }
  await env.DB.prepare(
    "DELETE FROM order_items WHERE lot_id = ? AND stock_line IS NULL AND order_id IN (SELECT id FROM orders WHERE lot_id = ? AND status = 'refunded' AND cancel_reason = 'nonpayment')"
  ).bind(lot.id, lot.id).run();
  let order;
  try {
    order = await deps.createOrder(env, now, { lot, buyerId, amount: offer.amount, source: "second_chance", id: `ord_sc_${offer.id}` });
  } catch (e) {
    await giveBack();
    if (isUniqueErr(e)) return { error: "This listing is no longer available", code: "unavailable", status: 409 };
    throw e;
  }
  await env.DB.batch([
    env.DB.prepare("UPDATE lots SET status = 'sold', closed_reason = 'sold', current_bid = ? WHERE id = ?").bind(offer.amount, lot.id),
    env.DB.prepare("UPDATE second_chance_offers SET order_id = ? WHERE id = ?").bind(order.id, offer.id),
  ]);
  const title = lot.title || "the listing";
  await deps.notify(env, now, {
    userId: offer.seller_id, actorId: buyerId, type: "item_sold", title: "Your second-chance offer was accepted",
    body: `${title} sold for ${money(offer.amount)}. You can ship after the buyer checks out.`,
    link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `item_sold:${order.id}`,
  });
  await deps.notify(env, now, {
    userId: buyerId, actorId: offer.seller_id, type: "checkout_needed", title: "Complete checkout",
    body: `Add a shipping address for ${title} (${money(offer.amount)}).`,
    link: "/account/orders", entityType: "order", entityId: order.id, eventKey: `checkout_needed:${order.id}`,
  });
  try { await deps.postOrderThreadEvent(env, now, { ...order, lot_id: lot.id, buyer_id: buyerId, seller_id: offer.seller_id, title, status: "awaiting_checkout" }, "placed"); } catch (_e) { /* best-effort */ }
  return { ok: true, order_id: order.id, order };
};

/** decline (buyer) or withdraw (seller). */
export const closeSecondChance = async (env, now, offer, userId, deps) => {
  if (!offer) return { error: "Offer not found", status: 404 };
  const isBuyer = offer.buyer_id === userId, isSeller = offer.seller_id === userId;
  if (!isBuyer && !isSeller) return { error: "Offer not found", status: 404 };
  if (offer.status !== "pending") return { error: "This offer is no longer open", status: 409 };
  const next = isBuyer ? "declined" : "withdrawn";
  const r = await env.DB.prepare("UPDATE second_chance_offers SET status = ?, responded_at = ? WHERE id = ? AND status = 'pending'").bind(next, now, offer.id).run();
  if (!r.meta.changes) return { error: "This offer is no longer open", status: 409 };
  const lot = await env.DB.prepare("SELECT title FROM lots WHERE id = ?").bind(offer.lot_id).first();
  const title = (lot && lot.title) || "the listing";
  if (isBuyer) {
    await deps.notify(env, now, {
      userId: offer.seller_id, actorId: userId, type: "second_chance_response", title: "Second-chance offer declined",
      body: `The bidder passed on ${title}. You can offer it to another bidder from My listings.`,
      link: "/account/listings", entityType: "second_chance", entityId: offer.id, eventKey: `second_chance_declined:${offer.id}`,
    });
  }
  return { ok: true, status: next };
};

/** Cron (every minute): expire lapsed offers and tell the seller. One indexed read when idle. */
export const sweepSecondChances = async (env, now, deps) => {
  try {
    const { results } = await env.DB.prepare(
      "SELECT o.*, l.title AS lot_title FROM second_chance_offers o LEFT JOIN lots l ON l.id = o.lot_id WHERE o.status = 'pending' AND o.expires_at <= ? LIMIT 25"
    ).bind(now).all();
    let n = 0;
    for (const o of results || []) {
      const r = await env.DB.prepare("UPDATE second_chance_offers SET status = 'expired', responded_at = ? WHERE id = ? AND status = 'pending'").bind(now, o.id).run();
      if (!r.meta.changes) continue;
      n += 1;
      await deps.notify(env, now, {
        userId: o.seller_id, actorId: o.buyer_id, type: "second_chance_response", title: "Second-chance offer expired",
        body: `Nobody took the offer on ${o.lot_title || "your listing"} in ${SECOND_CHANCE_HOURS} hours. You can offer it to another bidder from My listings.`,
        link: "/account/listings", entityType: "second_chance", entityId: o.id, eventKey: `second_chance_expired:${o.id}`,
      });
      await deps.notify(env, now, {
        userId: o.buyer_id, actorId: o.seller_id, type: "second_chance_response", title: "A second-chance offer expired",
        body: `The offer on ${o.lot_title || "the listing"} ran out.`,
        link: "/account/orders", entityType: "second_chance", entityId: o.id, eventKey: `second_chance_expired_buyer:${o.id}`,
      });
    }
    return n;
  } catch (_e) { return 0; } // table arrives with migration 0041
};

/** Offers on one listing visible to this user: the seller sees all, a buyer only their own. */
export const offersForViewer = async (env, now, lotId, userId) => {
  await expireLapsed(env, now, lotId);
  try {
    const { results } = await env.DB.prepare(
      `SELECT o.*, l.title AS lot_title, b.name AS buyer_name, s.name AS seller_name
       FROM second_chance_offers o LEFT JOIN lots l ON l.id = o.lot_id LEFT JOIN users b ON b.id = o.buyer_id LEFT JOIN users s ON s.id = o.seller_id
       WHERE o.lot_id = ? AND (o.seller_id = ? OR o.buyer_id = ?) ORDER BY o.created_at DESC LIMIT 10`
    ).bind(lotId, userId, userId).all();
    return (results || []).map((o) => ({
      ...shape(o),
      can_accept: o.buyer_id === userId && o.status === "pending" && Number(o.expires_at) > now,
      can_decline: o.buyer_id === userId && o.status === "pending" && Number(o.expires_at) > now,
      can_withdraw: o.seller_id === userId && o.status === "pending",
    }));
  } catch (_e) { return []; }
};
