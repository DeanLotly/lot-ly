// Feature 60: the multi-seller cart.
// The cart only remembers which listings a shopper picked. Every price, shipping amount and bundle discount is worked out
// again on the server each time the cart is shown or checked out (see buildCart), so a stale cart can never charge a stale price.
import { decrementStatement, stockLineStatement, afterSaleStatements } from "./stock.js";
import { isStocked } from "../../shared/variants.js";

export const CART_MAX = 50;
export const CART_FULL_MSG = `Your cart is full (${CART_MAX} items). Check out or remove something first.`;
const RETRIES = 4;

/** Clean what a browser sends: [{ lot_id, variant_id? }] with plain strings, no repeats, at most CART_MAX. */
export const normalizeCartInput = (items) => {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(items) ? items : []) {
    const id = raw && typeof raw === "object" ? raw.lot_id : raw;
    if (typeof id !== "string" || !id || id.length > 80 || seen.has(id)) continue;
    seen.add(id);
    const v = raw && typeof raw === "object" && typeof raw.variant_id === "string" && raw.variant_id.length <= 80 ? raw.variant_id : null;
    out.push({ lot_id: id, variant_id: v });
    if (out.length >= CART_MAX) break;
  }
  return out;
};

/** The grand total across every seller that can be checked out right now. Groups with an error are left out. */
export const cartTotals = (groups) => {
  const ready = (groups || []).filter((g) => g && !g.error && g.quote);
  const sum = (k) => ready.reduce((n, g) => n + (Number(g.quote[k]) || 0), 0);
  return {
    order_count: ready.length,
    item_count: ready.reduce((n, g) => n + (Number(g.quote.item_count) || 0), 0),
    subtotal: sum("subtotal"),
    discount: sum("discount"),
    item_price: sum("item_price"),
    fee: sum("fee"),
    shipping: sum("shipping"),
    total: sum("total"),
  };
};

export const listCartLines = async (env, userId) => {
  const { results } = await env.DB.prepare("SELECT lot_id, variant_id, created_at FROM cart_items WHERE user_id = ? ORDER BY created_at, lot_id LIMIT ?").bind(userId, CART_MAX + 5).all();
  return results || [];
};

export const removeCartLines = async (env, userId, lotIds) => {
  const ids = (lotIds || []).filter(Boolean);
  if (!ids.length) return 0;
  const r = await env.DB.prepare(`DELETE FROM cart_items WHERE user_id = ? AND lot_id IN (${ids.map(() => "?").join(",")})`).bind(userId, ...ids).run();
  return r.meta.changes || 0;
};

/** Add (or change the chosen option of) one listing. Returns { ok } or { full }. The cap is checked in the same statement. */
export const addCartLine = async (env, now, userId, lotId, variantId) => {
  const r = await env.DB.prepare(
    `INSERT INTO cart_items (user_id, lot_id, variant_id, created_at)
     SELECT ?, ?, ?, ?
     WHERE EXISTS (SELECT 1 FROM cart_items WHERE user_id = ? AND lot_id = ?)
        OR (SELECT COUNT(*) FROM cart_items WHERE user_id = ?) < ?
     ON CONFLICT(user_id, lot_id) DO UPDATE SET variant_id = excluded.variant_id`
  ).bind(userId, lotId, variantId || null, now, userId, lotId, userId, CART_MAX).run();
  return r.meta.changes ? { ok: true } : { full: true };
};

/** Fold a signed-out cart (kept in the browser) into the saved one at sign-in. Only real, active, fixed-price listings that are not yours. */
export const mergeCartLines = async (env, now, userId, items) => {
  const incoming = normalizeCartInput(items);
  if (!incoming.length) return { added: 0, skipped: 0 };
  const ph = incoming.map(() => "?").join(",");
  const { results } = await env.DB.prepare(
    `SELECT id FROM lots WHERE id IN (${ph}) AND status = 'active' AND listing_type = 'fixed' AND seller_id != ?`
  ).bind(...incoming.map((i) => i.lot_id), userId).all();
  const ok = new Set((results || []).map((r) => r.id));
  let added = 0;
  let skipped = 0;
  for (const it of incoming) {
    if (!ok.has(it.lot_id)) { skipped++; continue; }
    const had = await env.DB.prepare("SELECT 1 AS x FROM cart_items WHERE user_id = ? AND lot_id = ?").bind(userId, it.lot_id).first();
    if (had) continue;
    const r = await addCartLine(env, now, userId, it.lot_id, it.variant_id);
    if (r.ok) added++; else skipped++;
  }
  return { added, skipped };
};

const soldNote = (title) => `${title || "An item"} sold, so we took it out of your cart.`;
const goneNote = (title) => `${title || "An item"} isn't available any more, so we took it out of your cart.`;

/**
 * Read the cart and price it again from scratch. Returns { groups, removed, totals, count }.
 * - items that sold, ended, were deleted, became auctions, or are now your own listing are removed (with a plain note);
 * - the rest are grouped by seller and priced by `quoteGroup(sellerId, lotIds, variants)` (the bundle quote), so each seller's
 *   bundle discount, shipping and the live shop sale price come from the same code as a bundle checkout;
 * - a seller that cannot be bought from right now (away, reserved, blocked) stays in the cart as a group with an `error`.
 */
export const buildCart = async (env, userId, { quoteGroup, persist = true } = {}) => {
  const lines = await listCartLines(env, userId);
  const removed = [];
  const drop = new Set();
  if (!lines.length) return { groups: [], removed, totals: cartTotals([]), count: 0, lines };
  const { results } = await env.DB.prepare(
    `SELECT id, seller_id, title, status, listing_type, image_keys FROM lots WHERE id IN (${lines.map(() => "?").join(",")})`
  ).bind(...lines.map((l) => l.lot_id)).all();
  const byId = Object.fromEntries((results || []).map((l) => [l.id, l]));
  const keep = [];
  for (const line of lines) {
    const lot = byId[line.lot_id];
    let note = null;
    if (!lot) note = goneNote(null);
    else if (lot.seller_id === userId) note = `${lot.title} is your own listing, so we took it out of your cart.`;
    else if (lot.status === "sold") note = soldNote(lot.title);
    else if (lot.status !== "active" || lot.listing_type !== "fixed") note = goneNote(lot.title);
    if (note) { removed.push({ lot_id: line.lot_id, title: lot ? lot.title : null, note }); drop.add(line.lot_id); } else keep.push({ ...line, lot });
  }
  const order = [];
  const bySeller = new Map();
  for (const l of keep) {
    if (!bySeller.has(l.lot.seller_id)) { bySeller.set(l.lot.seller_id, []); order.push(l.lot.seller_id); }
    bySeller.get(l.lot.seller_id).push(l);
  }
  const groups = [];
  for (const sellerId of order) {
    let members = bySeller.get(sellerId);
    let group = null;
    for (let i = 0; i < RETRIES && members.length; i++) {
      const variants = {};
      for (const m of members) if (m.variant_id) variants[m.lot_id] = m.variant_id;
      const q = await quoteGroup(sellerId, members.map((m) => m.lot_id), variants);
      if (!q.error) { group = { seller_id: sellerId, lots: q.lots, seller: q.seller, quote: q.quote, members }; break; }
      const bad = (q.unavailable_ids || []).filter((id) => members.some((m) => m.lot_id === id));
      if (bad.length && q.code !== "reserved") {
        for (const id of bad) {
          const m = members.find((x) => x.lot_id === id);
          const sold = /sold out|no longer available|no longer exists/i.test(q.error || "");
          removed.push({ lot_id: id, title: m.lot.title, note: sold ? soldNote(m.lot.title) : goneNote(m.lot.title) });
          drop.add(id);
        }
        members = members.filter((m) => !bad.includes(m.lot_id));
        continue;
      }
      group = { seller_id: sellerId, members, error: q.error, code: q.code || null };
      break;
    }
    if (group) groups.push(group);
  }
  if (persist && drop.size) await removeCartLines(env, userId, [...drop]);
  const totals = cartTotals(groups);
  const count = groups.reduce((n, g) => n + g.members.length, 0);
  return { groups, removed, totals, count, lines };
};

/**
 * The statements that create ONE order for one seller's lots. Nothing runs here: the caller puts statements from one or more
 * sellers into a single D1 batch (one transaction), so a lot that sold meanwhile undoes every order in that batch.
 */
export const bundleOrderStatements = (env, now, { lots, seller, buyerId, quote, address, status, source }) => {
  const orderId = crypto.randomUUID();
  const a = address || {};
  const ids = lots.map((l) => l.id);
  const ph = ids.map(() => "?").join(",");
  const st = status || (address ? "pending" : "awaiting_checkout");
  const src = source || "bundle";
  const checked = st === "pending" || st === "awaiting_payment" ? now : null;
  const stmts = [
    env.DB.prepare(
      `INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, fee, shipping, shipping_type, total, source, status, created_at, updated_at,
        ship_name, ship_line1, ship_line2, ship_city, ship_state, ship_zip, ship_country, checkout_completed_at, subtotal, discount, discount_percent, item_count, stock_line)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      orderId, lots[0].id, buyerId, seller.id, quote.item_price, quote.fee, quote.shipping, quote.shipping_type, quote.total, src, st, now, now,
      a.name || null, a.line1 || null, a.line2 || null, a.city || null, a.state || null, a.zip || null, a.country || null, checked,
      quote.subtotal, quote.discount, quote.discount_percent, lots.length, isStocked(lots[0]) ? 1 : null
    ),
  ];
  lots.forEach((l, i) => {
    if (isStocked(l)) {
      // Feature 41: guarded decrement, then the line only if it changed a row (stock.js), then keep totals in step.
      const itemId = crypto.randomUUID();
      stmts.push(decrementStatement(env, { lot: l, variant: l._variant || null, qty: 1, price: l.current_bid, buyerId, now }));
      stmts.push(stockLineStatement(env, { itemId, orderId, lot: l, variant: l._variant || null, qty: 1, unit: l._unit, position: i, now }));
      stmts.push(...afterSaleStatements(env, { lot: l, variant: l._variant || null, qty: 1, itemId }));
      return;
    }
    // Only inserts if the lot is STILL active, fixed-price, same seller and at the quoted price.
    stmts.push(env.DB.prepare(
      `INSERT INTO order_items (id, order_id, lot_id, price, position, title, image_keys, created_at)
       SELECT ?, ?, l.id, ?, ?, l.title, l.image_keys, ? FROM lots l
       WHERE l.id = ? AND l.status = 'active' AND l.listing_type = 'fixed' AND l.seller_id = ? AND l.current_bid = ?
         AND NOT EXISTS (SELECT 1 FROM reservations r WHERE r.lot_id = l.id AND r.status = 'active' AND r.expires_at > ? AND r.buyer_id != ?)`
    ).bind(crypto.randomUUID(), orderId, l._unit, i, now, l.id, seller.id, (l._list != null ? l._list : l.current_bid), now, buyerId));
  });
  // Guard: if any lot was sold/changed meanwhile, this violates NOT NULL and aborts + rolls back the whole batch.
  stmts.push(env.DB.prepare(
    "UPDATE orders SET total = NULL WHERE id = ? AND (SELECT COUNT(*) FROM order_items WHERE order_id = ?) != ?"
  ).bind(orderId, orderId, lots.length));
  stmts.push(env.DB.prepare(`UPDATE lots SET status = 'sold' WHERE id IN (${ph}) AND status = 'active' AND quantity IS NULL`).bind(...ids));
  return { orderId, stmts };
};

/** Run the statements of every seller in ONE batch. Returns { conflict: true } when a lot changed under us (nothing was written). */
export const runOrderBatch = async (env, stmts) => {
  try {
    await env.DB.batch(stmts);
    return { ok: true };
  } catch (e) {
    const msg = String(e && e.message ? e.message : e);
    if (/NOT NULL|UNIQUE|constraint/i.test(msg)) return { conflict: true };
    throw e;
  }
};
