/**
 * Feature 41: stock for multi-quantity listings and variations.
 *
 * Every sale out of stock is one D1 batch (a transaction):
 *   1. a guarded decrement:  UPDATE ... SET quantity = quantity - :qty WHERE ... AND quantity >= :qty
 *   2. INSERT the order      ... WHERE changes() = 1      (nothing happens unless step 1 changed a row)
 *   3. INSERT the order line ... WHERE changes() = 1      (unless step 2 inserted)
 *   4. keep lots.quantity in step for variant sales, then mark the listing 'sold' (sold out) when nothing is left;
 *      both are guarded on the order line existing.
 * D1 runs a batch's statements in order inside one transaction and serialises writers, so two buyers racing for the last
 * unit can never both get it: the second decrement sees quantity < qty and the rest of its batch inserts nothing.
 * Restock on cancel / refund / expired payment happens in triggers (migration 0039), atomically with that change.
 */
import { HELD_BY_OTHERS_SQL, heldByOthers } from "./reservations.js";
import { parseDims, variantLabel, planVariantSync, parseQuantity, parseVariants, parseBuyQty, unitPriceOf } from "../../shared/variants.js";

const VARIANT_COLS = "id, lot_id, opt1, opt2, size, quantity, price_cents, image_key, position";

export const loadVariants = async (env, lotId) => {
  const { results } = await env.DB.prepare(`SELECT ${VARIANT_COLS} FROM lot_variants WHERE lot_id = ? ORDER BY position, opt1, opt2`).bind(lotId).all();
  return results || [];
};

export const loadVariantsFor = async (env, lotIds) => {
  const ids = [...new Set((lotIds || []).filter(Boolean))];
  const out = new Map(ids.map((id) => [id, []]));
  if (!ids.length) return out;
  const { results } = await env.DB.prepare(`SELECT ${VARIANT_COLS} FROM lot_variants WHERE lot_id IN (${ids.map(() => "?").join(",")}) ORDER BY position, opt1, opt2`).bind(...ids).all();
  for (const v of results || []) out.get(v.lot_id).push(v);
  return out;
};

export const publicVariant = (v) => ({ id: v.id, opt1: v.opt1, opt2: v.opt2 || null, quantity: Number(v.quantity) || 0, price_cents: v.price_cents == null ? null : Number(v.price_cents), image_key: v.image_key || null });

/**
 * Statements that make a listing's stock match the form: `stock` is { quantity } (no variations), { dims, rows, priceFrom }
 * (variations) or { quantity: null } (classic single item). Existing variants are matched by combination so their ids survive.
 */
export const stockWriteStatements = (env, lotId, stock, existing, now) => {
  const stmts = [];
  if (stock.dims) {
    const plan = planVariantSync(existing, stock.rows);
    for (const r of plan.updates) {
      stmts.push(env.DB.prepare("UPDATE lot_variants SET opt1 = ?, opt2 = ?, size = ?, quantity = ?, price_cents = ?, image_key = ?, position = ? WHERE id = ? AND lot_id = ?")
        .bind(r.opt1, r.opt2 || "", r.size, r.quantity, r.price_cents, r.image_key, r.position, r.id, lotId));
    }
    for (const r of plan.inserts) {
      stmts.push(env.DB.prepare("INSERT INTO lot_variants (id, lot_id, opt1, opt2, size, quantity, price_cents, image_key, position, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .bind(crypto.randomUUID(), lotId, r.opt1, r.opt2 || "", r.size, r.quantity, r.price_cents, r.image_key, r.position, now));
    }
    for (const id of plan.removes) stmts.push(env.DB.prepare("DELETE FROM lot_variants WHERE id = ? AND lot_id = ?").bind(id, lotId));
    stmts.push(env.DB.prepare(
      `UPDATE lots SET variant_dims = ?, price_from = ?, quantity = (SELECT COALESCE(SUM(quantity), 0) FROM lot_variants WHERE lot_id = ?),
         status = CASE WHEN status = 'sold' AND (SELECT COALESCE(SUM(quantity), 0) FROM lot_variants WHERE lot_id = ?) > 0 THEN 'active' ELSE status END
       WHERE id = ?`
    ).bind(JSON.stringify(stock.dims), stock.priceFrom ?? null, lotId, lotId, lotId));
  } else {
    if (existing && existing.length) stmts.push(env.DB.prepare("DELETE FROM lot_variants WHERE lot_id = ?").bind(lotId));
    stmts.push(env.DB.prepare(
      `UPDATE lots SET variant_dims = NULL, price_from = NULL, quantity = ?,
         status = CASE WHEN status = 'sold' AND ? > 0 THEN 'active' ELSE status END
       WHERE id = ?`
    ).bind(stock.quantity ?? null, stock.quantity ?? 0, lotId));
  }
  return stmts;
};

/**
 * The guarded decrement (step 1). Also checks the listing is still active (and, optionally, still at the quoted price).
 * Feature 42: units held for another buyer (an active reservation) are not available to this buyer, so the guard is
 * "stock minus units held by others is at least the quantity", all inside the same statement.
 */
export const decrementStatement = (env, { lot, variant, qty, price = null, buyerId = "", now = Math.floor(Date.now() / 1000) }) => {
  const priceSql = price != null ? " AND current_bid = ?" : "";
  if (variant) {
    return env.DB.prepare(
      `UPDATE lot_variants SET quantity = quantity - ? WHERE id = ? AND lot_id = ?
         AND quantity - COALESCE((SELECT SUM(r.quantity) FROM reservations r WHERE r.lot_id = ? AND r.status = 'active' AND r.expires_at > ? AND r.buyer_id != ? AND r.variant_id IS ?), 0) >= ?
         AND EXISTS (SELECT 1 FROM lots WHERE id = ? AND status = 'active' AND listing_type = 'fixed'${priceSql})`
    ).bind(qty, variant.id, lot.id, lot.id, now, buyerId || "", variant.id, qty, lot.id, ...(price != null ? [price] : []));
  }
  return env.DB.prepare(
    `UPDATE lots SET quantity = quantity - ? WHERE id = ? AND status = 'active' AND listing_type = 'fixed'
       AND quantity IS NOT NULL AND variant_dims IS NULL
       AND quantity - ${HELD_BY_OTHERS_SQL} >= ?${priceSql}`
  ).bind(qty, lot.id, lot.id, now, buyerId || "", qty, ...(price != null ? [price] : []));
};

/** Order line insert guarded on the previous statement (step 3, or step 2 inside a bundle). */
export const stockLineStatement = (env, { itemId, orderId, lot, variant, qty, unit, position = 0, now }) =>
  env.DB.prepare(
    `INSERT INTO order_items (id, order_id, lot_id, price, position, title, image_keys, created_at, variant_id, variant_label, quantity, unit_price, stock_line)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1 WHERE changes() = 1`
  ).bind(itemId, orderId, lot.id, unit * qty, position, lot.title || null, (variant && variant.image_key) || (lot.image_keys ? String(lot.image_keys).split(",")[0] : null), now,
    variant ? variant.id : null, variant ? variantLabel(lot.variant_dims, variant) : null, qty, unit);

/** Step 4: keep lots.quantity in step (variant sales) and mark the listing sold out, both only if the line exists. */
export const afterSaleStatements = (env, { lot, variant, qty, itemId }) => {
  const out = [];
  if (variant) out.push(env.DB.prepare("UPDATE lots SET quantity = quantity - ? WHERE id = ? AND EXISTS (SELECT 1 FROM order_items WHERE id = ?)").bind(qty, lot.id, itemId));
  out.push(env.DB.prepare("UPDATE lots SET status = 'sold' WHERE id = ? AND status = 'active' AND quantity IS NOT NULL AND quantity <= 0 AND EXISTS (SELECT 1 FROM order_items WHERE id = ?)").bind(lot.id, itemId));
  return out;
};

/**
 * One checkout (or accepted offer) out of stock. `order` carries the order columns the caller worked out (fee, shipping,
 * address, status, source, amount = unit * qty unless an offer set it). Returns { ok, orderId, itemId } or { ok: false, code }.
 */
export const sellFromStock = async (env, now, { lot, variant = null, qty = 1, unit, buyerId, order, extra = [] }) => {
  const orderId = order.id || crypto.randomUUID();
  const itemId = crypto.randomUUID();
  const a = order.address || {};
  const amount = order.amount != null ? order.amount : unit * qty;
  const total = amount + order.fee + order.shipping;
  const checked = order.address ? now : null;
  const stmts = [
    decrementStatement(env, { lot, variant, qty, buyerId, now }),
    env.DB.prepare(
      `INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, fee, shipping, shipping_type, total, source, status, created_at, updated_at,
         ship_name, ship_line1, ship_line2, ship_city, ship_state, ship_zip, ship_country, checkout_completed_at, subtotal, discount, discount_percent, item_count, stock_line)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 1, 1 WHERE changes() = 1`
    ).bind(orderId, lot.id, buyerId, lot.seller_id, amount, order.fee, order.shipping, order.shippingType, total, order.source, order.status, now, now,
      a.name || null, a.line1 || null, a.line2 || null, a.city || null, a.state || null, a.zip || null, a.country || null, checked, amount),
    stockLineStatement(env, { itemId, orderId, lot, variant, qty, unit: order.amount != null ? Math.round(amount / qty) : unit, now }),
    ...afterSaleStatements(env, { lot, variant, qty, itemId }),
    ...extra.map((fn) => fn(orderId)).filter(Boolean),
  ];
  const res = await env.DB.batch(stmts);
  const inserted = Number(res[1] && res[1].meta && res[1].meta.changes) === 1;
  if (!inserted) return { ok: false, code: "out_of_stock" };
  return { ok: true, orderId, itemId, amount, total };
};

/** Units left for a listing (or one variant). */
export const stockLeft = async (env, lot, variantId) => {
  if (variantId) {
    const v = await env.DB.prepare("SELECT quantity FROM lot_variants WHERE id = ? AND lot_id = ?").bind(variantId, lot.id).first();
    return v ? Number(v.quantity) : null;
  }
  const l = await env.DB.prepare("SELECT quantity FROM lots WHERE id = ?").bind(lot.id).first();
  return l ? Number(l.quantity) : null;
};

/**
 * Read the stock fields of a create / edit body. Returns { touched: false } when the body says nothing about stock,
 * { error } on bad input, or { touched: true, stock } where stock is { quantity: null } (classic single item),
 * { quantity: n } (n identical units) or { dims, rows, priceFrom } (variations). Quantity 1 is a classic single item, so
 * nothing changes for sellers who never use the field. Auctions stay single-item.
 */
export const resolveStockInput = (body, { listingType, basePrice, imageKeys }) => {
  const has = (k) => Object.prototype.hasOwnProperty.call(body || {}, k);
  if (!has("quantity") && !has("variants")) return { touched: false };
  const keys = String(imageKeys || "").split(",").map((k) => k.trim()).filter(Boolean);
  const v = has("variants") ? parseVariants(body.variants, { basePrice, imageKeys: keys }) : { dims: null };
  if (v.error) return { error: v.error };
  if (v.dims) {
    if (listingType !== "fixed") return { error: "Variations are for buy-now listings. Auctions sell a single item." };
    return { touched: true, stock: { dims: v.dims, rows: v.rows, priceFrom: v.priceFrom ?? null } };
  }
  const q = parseQuantity(has("quantity") ? body.quantity : null);
  if (q.error) return { error: q.error };
  const quantity = q.value != null && q.value > 1 ? q.value : null;
  if (quantity && listingType !== "fixed") return { error: "Auctions sell a single item. Use buy now to sell more than one." };
  return { touched: true, stock: { quantity } };
};

/**
 * When a seller lowers stock or turns a multi-quantity listing back into a single item, they can't go
 * below units already reserved for buyers. Sold units are already subtracted from lots.quantity.
 * `stock` is the object from resolveStockInput. Returns a plain error string, or null if the change is fine.
 */
export const stockEditTooLow = async (env, lot, stock, now = Math.floor(Date.now() / 1000)) => {
  if (!lot || !lot.id || !stock) return null;
  const row = await env.DB.prepare(
    "SELECT COALESCE(SUM(quantity), 0) AS n FROM reservations WHERE lot_id = ? AND status = 'active' AND expires_at > ?"
  ).bind(lot.id, now).first();
  const held = Number(row && row.n) || 0;
  if (held < 1) return null;
  const next = stock.dims
    ? (stock.rows || []).reduce((n, r) => n + (Number(r.quantity) || 0), 0)
    : (stock.quantity == null ? 1 : Number(stock.quantity));
  if (!Number.isFinite(next) || next >= held) return null;
  return held === 1
    ? "One item is reserved for a buyer, so you need to keep at least 1."
    : held + " items are reserved for buyers, so you need to keep at least " + held + ".";
};

/**
 * What a buyer asked for on a stocked listing: the variant (required when the listing has variations) and a quantity
 * within stock and the per-order cap. Returns { variant, qty, unit, label, stock } or { error, code, status }.
 */
export const pickStock = async (env, lot, variantId, qtyRaw, { single = false, buyerId = "", now = Math.floor(Date.now() / 1000) } = {}) => {
  const dims = parseDims(lot.variant_dims);
  let variant = null;
  let stock = Number(lot.quantity) || 0;
  if (dims) {
    if (!variantId) return { error: `Choose a ${dims.join(" and ").toLowerCase()} first`, code: "variant_required", status: 400 };
    variant = await env.DB.prepare(`SELECT ${VARIANT_COLS} FROM lot_variants WHERE id = ? AND lot_id = ?`).bind(String(variantId), lot.id).first();
    if (!variant) return { error: "That option isn't available", code: "variant_required", status: 400 };
    stock = Number(variant.quantity) || 0;
  }
  // Feature 42: units held for another buyer are not on offer to this one.
  const held = stock > 0 ? await heldByOthers(env, lot.id, { variantId: variant ? variant.id : undefined, exceptBuyer: buyerId, now }) : 0;
  if (held > 0 && stock - held < 1) return { error: "That is reserved for another buyer right now.", code: "reserved", status: 409, stock: 0, held };
  stock = Math.max(0, stock - held);
  const q = single ? { value: 1 } : parseBuyQty(qtyRaw, stock);
  if (single && stock < 1) return { error: "Sold out", code: "out_of_stock", status: 409, stock };
  if (q.error) return { error: q.error, code: q.code, status: q.code === "out_of_stock" ? 409 : 400, stock };
  return { variant, qty: q.value, unit: unitPriceOf(lot, variant), label: variant ? variantLabel(dims, variant) : null, stock };
};


/**
 * Checkout reads the lot first. A racer that arrives after the last unit sold would otherwise
 * see status !== 'active' and get a vague 400 "Lot not available". Tell them it sold out.
 */
export const purchaseLotGate = (lot) => {
  if (!lot) return { error: "Lot not found", status: 404 };
  if (lot.status === "sold") return { error: "Sorry, that just sold out.", code: "out_of_stock", status: 409 };
  if (lot.status !== "active") return { error: "Lot not available", status: 400 };
  return null;
};

export { parseDims };
