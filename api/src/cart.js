// Feature 60: the multi-seller cart. Feature 62: Save for later, and quantity above 1 for stocked listings.
// The cart only remembers which listings a shopper picked (and how many). Every price, shipping amount and bundle discount is worked out
// again on the server each time the cart is shown or checked out (see buildCart), so a stale cart can never charge a stale price.
import { decrementStatement, stockLineStatement, afterSaleStatements } from "./stock.js";
import { isStocked } from "../../shared/variants.js";

export const CART_MAX = 50;
export const SAVED_MAX = 50;
export const CART_FULL_MSG = `Your cart is full (${CART_MAX} items). Check out or remove something first.`;
export const SAVED_FULL_MSG = `Saved for later is full (${SAVED_MAX} items). Move or remove something first.`;
const RETRIES = 6;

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

export const lineQty = (l) => Math.max(1, Math.round(Number(l && l.qty) || 1));
export const isSaved = (l) => !!(l && Number(l.saved) === 1);
export const shapeLine = (l) => ({ lot_id: l.lot_id, variant_id: l.variant_id || null, qty: lineQty(l), saved: isSaved(l) });
export const countUnits = (lines) => (lines || []).reduce((n, l) => n + lineQty(l), 0);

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
  const { results } = await env.DB.prepare(
    "SELECT lot_id, variant_id, created_at, saved, qty FROM cart_items WHERE user_id = ? ORDER BY created_at, lot_id LIMIT ?"
  ).bind(userId, CART_MAX + SAVED_MAX + 5).all();
  return results || [];
};

export const removeCartLines = async (env, userId, lotIds) => {
  const ids = (lotIds || []).filter(Boolean);
  if (!ids.length) return 0;
  const r = await env.DB.prepare(`DELETE FROM cart_items WHERE user_id = ? AND lot_id IN (${ids.map(() => "?").join(",")})`).bind(userId, ...ids).run();
  return r.meta.changes || 0;
};

/** Add (or change the chosen option of) one listing. A saved row is moved back into the cart. Returns { ok } or { full }. */
export const addCartLine = async (env, now, userId, lotId, variantId, qty) => {
  const q = qty == null ? 1 : Math.max(1, Math.round(Number(qty) || 1));
  const r = await env.DB.prepare(
    `INSERT INTO cart_items (user_id, lot_id, variant_id, created_at, saved, qty)
     SELECT ?, ?, ?, ?, 0, ?
     WHERE EXISTS (SELECT 1 FROM cart_items WHERE user_id = ? AND lot_id = ?)
        OR (SELECT COUNT(*) FROM cart_items WHERE user_id = ? AND saved = 0) < ?
     ON CONFLICT(user_id, lot_id) DO UPDATE SET
       variant_id = excluded.variant_id,
       saved = 0,
       qty = CASE WHEN excluded.qty > 1 THEN excluded.qty ELSE cart_items.qty END`
  ).bind(userId, lotId, variantId || null, now, q, userId, lotId, userId, CART_MAX).run();
  return r.meta.changes ? { ok: true } : { full: true };
};

/** Move a line between the cart and Saved for later. */
export const setCartSaved = async (env, now, userId, lotId, saved) => {
  const row = await env.DB.prepare("SELECT lot_id, saved, qty FROM cart_items WHERE user_id = ? AND lot_id = ?").bind(userId, lotId).first();
  if (!row) return { missing: true };
  const want = saved ? 1 : 0;
  if (Number(row.saved) === want) return { ok: true };
  const col = want === 1 ? "saved = 1" : "saved = 0";
  const cap = want === 1 ? SAVED_MAX : CART_MAX;
  const flag = want === 1 ? 1 : 0;
  const r = await env.DB.prepare(
    `UPDATE cart_items SET saved = ?
     WHERE user_id = ? AND lot_id = ?
       AND (saved = ? OR (SELECT COUNT(*) FROM cart_items WHERE user_id = ? AND saved = ?) < ?)`
  ).bind(want, userId, lotId, want, userId, flag, cap).run();
  if (!r.meta.changes) return want === 1 ? { saved_full: true } : { full: true };
  return { ok: true };
};

/** Set the quantity on a cart or saved line. maxQty (available stock) is enforced by the caller. */
export const setCartQty = async (env, userId, lotId, qty, maxQty) => {
  const q = Math.round(Number(qty));
  if (!Number.isInteger(q) || q < 1) return { error: "Quantity must be a whole number of at least 1" };
  if (maxQty != null && q > maxQty) return { error: maxQty > 0 ? `Only ${maxQty} left` : "Sold out", code: "out_of_stock" };
  const r = await env.DB.prepare("UPDATE cart_items SET qty = ? WHERE user_id = ? AND lot_id = ?").bind(q, userId, lotId).run();
  if (!r.meta.changes) return { missing: true };
  return { ok: true };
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
    const had = await env.DB.prepare("SELECT saved FROM cart_items WHERE user_id = ? AND lot_id = ?").bind(userId, it.lot_id).first();
    if (had) {
      if (Number(had.saved) === 1) await setCartSaved(env, now, userId, it.lot_id, false);
      continue;
    }
    const r = await addCartLine(env, now, userId, it.lot_id, it.variant_id);
    if (r.ok) added++; else skipped++;
  }
  return { added, skipped };
};

const soldNote = (title, saved) => saved
  ? `${title || "An item"} sold, so we took it out of Saved for later.`
  : `${title || "An item"} sold, so we took it out of your cart.`;
const goneNote = (title, saved) => saved
  ? `${title || "An item"} isn't available any more, so we took it out of Saved for later.`
  : `${title || "An item"} isn't available any more, so we took it out of your cart.`;

const classifyLine = (line, lot, userId) => {
  const saved = isSaved(line);
  if (!lot) return goneNote(null, saved);
  if (lot.seller_id === userId) return `${lot.title} is your own listing, so we took it out of ${saved ? "Saved for later" : "your cart"}.`;
  if (lot.status === "sold") return soldNote(lot.title, saved);
  if (lot.status !== "active" || lot.listing_type !== "fixed") return goneNote(lot.title, saved);
  return null;
};

/**
 * Read the cart and price it again from scratch. Returns { groups, saved, removed, totals, count }.
 * - items that sold, ended, were deleted, became auctions, or are now your own listing are removed (with a plain note);
 * - Saved for later is revalidated the same way but is left out of totals and checkout;
 * - the rest are grouped by seller and priced by `quoteGroup(sellerId, lotIds, variants, quantities)`;
 * - a seller that cannot be bought from right now (away, reserved, blocked) stays in the cart as a group with an `error`.
 * - if a stocked line asks for more than is left, the quantity is lowered (with a plain note) and the quote is tried again.
 */
export const buildCart = async (env, userId, { quoteGroup, persist = true } = {}) => {
  const all = await listCartLines(env, userId);
  const removed = [];
  const drop = new Set();
  const qtyFixes = [];
  if (!all.length) return { groups: [], saved: [], removed, totals: cartTotals([]), count: 0, lines: all };
  const { results } = await env.DB.prepare(
    `SELECT id, seller_id, title, status, listing_type, image_keys, current_bid, effective_price_cents, quantity
     FROM lots WHERE id IN (${all.map(() => "?").join(",")})`
  ).bind(...all.map((l) => l.lot_id)).all();
  const byId = Object.fromEntries((results || []).map((l) => [l.id, l]));
  const keep = [];
  const savedKeep = [];
  for (const line of all) {
    const lot = byId[line.lot_id];
    const note = classifyLine(line, lot, userId);
    if (note) { removed.push({ lot_id: line.lot_id, title: lot ? lot.title : null, note, scope: isSaved(line) ? "saved" : "cart" }); drop.add(line.lot_id); }
    else if (isSaved(line)) savedKeep.push({ ...line, lot });
    else keep.push({ ...line, lot });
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
      const quantities = {};
      for (const m of members) {
        if (m.variant_id) variants[m.lot_id] = m.variant_id;
        if (lineQty(m) > 1) quantities[m.lot_id] = lineQty(m);
      }
      const q = await quoteGroup(sellerId, members.map((m) => m.lot_id), variants, quantities);
      if (!q.error) { group = { seller_id: sellerId, lots: q.lots, seller: q.seller, quote: q.quote, members }; break; }
      // Lower the quantity when only some units are left, then quote again.
      if (q.code === "out_of_stock" && q.lot_id && Number(q.stock) > 0) {
        const m = members.find((x) => x.lot_id === q.lot_id);
        if (m && lineQty(m) > Number(q.stock)) {
          m.qty = Number(q.stock);
          qtyFixes.push({ lot_id: m.lot_id, qty: m.qty });
          removed.push({ lot_id: m.lot_id, title: m.lot.title, note: `Only ${m.qty} left of ${m.lot.title}, so we lowered the quantity.`, scope: "cart" });
          continue;
        }
      }
      const bad = (q.unavailable_ids || []).filter((id) => members.some((m) => m.lot_id === id));
      if (bad.length && q.code !== "reserved") {
        for (const id of bad) {
          const m = members.find((x) => x.lot_id === id);
          const sold = /sold out|no longer available|no longer exists/i.test(q.error || "");
          removed.push({ lot_id: id, title: m.lot.title, note: sold ? soldNote(m.lot.title, false) : goneNote(m.lot.title, false), scope: "cart" });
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
  if (persist && qtyFixes.length) {
    for (const f of qtyFixes) await env.DB.prepare("UPDATE cart_items SET qty = ? WHERE user_id = ? AND lot_id = ?").bind(f.qty, userId, f.lot_id).run();
  }
  const saved = savedKeep.filter((s) => !drop.has(s.lot_id)).map((s) => {
    const price = s.lot.effective_price_cents != null ? Number(s.lot.effective_price_cents) : Number(s.lot.current_bid) || 0;
    return {
      lot_id: s.lot_id,
      id: s.lot_id,
      title: s.lot.title,
      image_keys: s.lot.image_keys,
      variant_id: s.variant_id || null,
      qty: lineQty(s),
      price,
      list_price: Number(s.lot.current_bid) || price,
      seller_id: s.lot.seller_id,
      max_qty: s.lot.quantity != null ? Math.max(1, Number(s.lot.quantity) || 1) : 1,
    };
  });
  const totals = cartTotals(groups);
  const count = groups.reduce((n, g) => n + (g.quote ? Number(g.quote.item_count) || 0 : g.members.reduce((m, x) => m + lineQty(x), 0)), 0);
  return { groups, saved, removed, totals, count, lines: all };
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
  const itemCount = quote && quote.item_count != null ? quote.item_count : lots.reduce((n, l) => n + (l._qty || 1), 0);
  const stmts = [
    env.DB.prepare(
      `INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, fee, shipping, shipping_type, total, source, status, created_at, updated_at,
        ship_name, ship_line1, ship_line2, ship_city, ship_state, ship_zip, ship_country, checkout_completed_at, subtotal, discount, discount_percent, item_count, stock_line)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      orderId, lots[0].id, buyerId, seller.id, quote.item_price, quote.fee, quote.shipping, quote.shipping_type, quote.total, src, st, now, now,
      a.name || null, a.line1 || null, a.line2 || null, a.city || null, a.state || null, a.zip || null, a.country || null, checked,
      quote.subtotal, quote.discount, quote.discount_percent, itemCount, isStocked(lots[0]) ? (lots[0]._qty || 1) : null
    ),
  ];
  lots.forEach((l, i) => {
    const qty = Math.max(1, Number(l._qty) || 1);
    if (isStocked(l)) {
      // Feature 41: guarded decrement, then the line only if it changed a row (stock.js), then keep totals in step.
      const itemId = crypto.randomUUID();
      stmts.push(decrementStatement(env, { lot: l, variant: l._variant || null, qty, price: l.current_bid, buyerId, now }));
      stmts.push(stockLineStatement(env, { itemId, orderId, lot: l, variant: l._variant || null, qty, unit: l._unit, position: i, now }));
      stmts.push(...afterSaleStatements(env, { lot: l, variant: l._variant || null, qty, itemId }));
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
