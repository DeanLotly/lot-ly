// Feature 42(b): reserve a listing for one buyer, the way Vinted does.
//
// Scope, chosen and documented in docs/RESERVATIONS.md:
//  * Fixed-price listings only (an auction already has its own bidding rules).
//  * A single-item listing is held whole (scope "item", one unit).
//  * A stocked listing is held by units: one variant when it has variations (the seller says which), or some units of the
//    shared pool. Everyone else can still buy what is left; a variant or listing shows "Reserved" once every remaining unit
//    is held.
//  * A hold lasts 24 or 48 hours, ends early if the seller (or the buyer) releases it, ends as "completed" when the buyer
//    buys, and is expired by the cron.
//  * At most one live hold per buyer per listing; at most 30 live holds per seller.
//
// Guards against races live in SQL: the stock decrement and the single-item sale both check "units held for someone else".

import { variantLabel, parseDims } from "../../shared/variants.js";

export const RESERVE_HOURS = [24, 48];
export const MAX_ACTIVE_PER_SELLER = 30;
export const RESERVED_MSG = "This item is reserved for another buyer right now.";

/** SQL fragment: units of lot `lotAlias` held for buyers other than the bound buyer. Binds: (lot id, now, buyer id). */
export const HELD_BY_OTHERS_SQL = `COALESCE((SELECT SUM(r.quantity) FROM reservations r WHERE r.lot_id = ? AND r.status = 'active' AND r.expires_at > ? AND r.buyer_id != ?), 0)`;

/** A single-item sale guard for `UPDATE lots ... WHERE id = lots.id`: nobody else holds it. Binds: (now, buyer id). */
export const NOT_RESERVED_BY_OTHERS_SQL = `NOT EXISTS (SELECT 1 FROM reservations r WHERE r.lot_id = lots.id AND r.status = 'active' AND r.expires_at > ? AND r.buyer_id != ?)`;

const isUnique = (e) => /UNIQUE/i.test(String(e && e.message ? e.message : e));

/** Units of a lot (or one variant) held for buyers other than `exceptBuyer`. */
export const heldByOthers = async (env, lotId, { variantId = undefined, exceptBuyer = "", now }) => {
  const vsql = variantId === undefined ? "" : " AND r.variant_id IS ?";
  const binds = [lotId, now, exceptBuyer || ""];
  if (variantId !== undefined) binds.push(variantId || null);
  try {
    const row = await env.DB.prepare(`SELECT COALESCE(SUM(r.quantity), 0) AS n FROM reservations r WHERE r.lot_id = ? AND r.status = 'active' AND r.expires_at > ? AND r.buyer_id != ?${vsql}`).bind(...binds).first();
    return Number(row && row.n) || 0;
  } catch (_e) { return 0; } // table arrives with migration 0040
};

/** Live holds on a listing, with the buyer's name. */
export const activeReservations = async (env, lotId, now) => {
  try {
    const { results } = await env.DB.prepare(
      `SELECT r.*, u.name AS buyer_name FROM reservations r LEFT JOIN users u ON u.id = r.buyer_id
       WHERE r.lot_id = ? AND r.status = 'active' AND r.expires_at > ? ORDER BY r.expires_at ASC`
    ).bind(lotId, now).all();
    return results || [];
  } catch (_e) { return []; }
};

const shape = (r, dims) => r && ({
  id: r.id, lot_id: r.lot_id, buyer_id: r.buyer_id, buyer_name: r.buyer_name || null, scope: r.scope, variant_id: r.variant_id || null,
  variant_label: r.variant_label || null, quantity: r.quantity, hours: r.hours, status: r.status, expires_at: r.expires_at, created_at: r.created_at, offer_id: r.offer_id || null,
});
export const publicReservation = shape;

/**
 * What the viewer sees on an item page. `lot` is the raw row, `variants` the loaded variant rows (or []).
 * Returns { reserved, mine, held_others, reservations (owner only) } and annotates each variant with `held` (units held
 * for someone else, from the viewer's point of view).
 */
export const reservationView = async (env, lot, variants, viewerId, now) => {
  const live = await activeReservations(env, lot.id, now);
  const isOwner = !!(viewerId && viewerId === lot.seller_id);
  const others = live.filter((r) => r.buyer_id !== viewerId);
  const mineRow = live.find((r) => viewerId && r.buyer_id === viewerId) || null;
  const dims = parseDims(lot.variant_dims);
  const labelOf = (r) => {
    const v = r.variant_id ? (variants || []).find((x) => x.id === r.variant_id) : null;
    return v ? variantLabel(dims, v) : null;
  };
  for (const v of variants || []) v.held = isOwner ? 0 : others.filter((r) => r.variant_id === v.id).reduce((a, r) => a + r.quantity, 0);
  const heldOthers = isOwner ? 0 : others.reduce((a, r) => a + r.quantity, 0);
  let reserved = false;
  if (!isOwner && heldOthers > 0) {
    if (lot.quantity == null) reserved = true;
    else if (dims) reserved = (variants || []).every((v) => (Number(v.quantity) || 0) - v.held <= 0);
    else reserved = (Number(lot.quantity) || 0) - heldOthers <= 0;
  }
  const withLabel = (r) => publicReservation({ ...r, variant_label: labelOf(r) });
  return {
    reserved,
    held_others: heldOthers,
    mine: mineRow ? withLabel(mineRow) : null,
    reservations: isOwner ? live.map(withLabel) : undefined,
  };
};

/** Why `buyerId` cannot buy / offer / bundle this listing right now, or null. For single-item listings (stocked ones check stock). */
export const reservationBlock = async (env, lot, buyerId, now) => {
  if (lot.quantity != null) return null; // stocked listings are held by units; the stock guard handles them
  const n = await heldByOthers(env, lot.id, { exceptBuyer: buyerId, now });
  return n > 0 ? { error: RESERVED_MSG, code: "reserved", status: 409 } : null;
};

/** Mark the buyer's live hold on a listing as completed (they bought). Best-effort. */
export const completeReservation = async (env, now, lotId, buyerId) => {
  if (!buyerId) return;
  try {
    await env.DB.prepare("UPDATE reservations SET status = 'completed', ended_at = ? WHERE lot_id = ? AND buyer_id = ? AND status = 'active'").bind(now, lotId, buyerId).run();
  } catch (_e) { /* table arrives with migration 0040 */ }
};

/** Turn every lapsed hold (of one listing, or all) into 'expired'. Returns the rows it expired. */
export const sweepExpired = async (env, now, lotId = null) => {
  const where = lotId ? "AND lot_id = ?" : "";
  const binds = lotId ? [now, lotId] : [now];
  const { results } = await env.DB.prepare(
    `SELECT id, lot_id, seller_id, buyer_id, variant_id, quantity FROM reservations WHERE status = 'active' AND expires_at <= ? ${where} LIMIT 100`
  ).bind(...binds).all();
  const out = [];
  for (const r of results || []) {
    const done = await env.DB.prepare("UPDATE reservations SET status = 'expired', ended_at = ? WHERE id = ? AND status = 'active'").bind(now, r.id).run();
    if (done.meta && done.meta.changes) out.push(r);
  }
  return out;
};

/**
 * Create a hold. `buyerId` must have talked to the seller about this listing or made an offer on it (checked by the
 * caller through `canReserveFor`). The insert is guarded in SQL: the listing must still be on sale and, for stocked
 * listings, the units must still be free.
 */
export const createReservation = async (env, now, { lot, buyerId, hours, variant = null, quantity = 1, offerId = null }) => {
  if (!RESERVE_HOURS.includes(hours)) return { error: "Choose 24 or 48 hours", status: 400, code: "bad_hours" };
  await sweepExpired(env, now, lot.id).catch(() => {});
  const id = crypto.randomUUID();
  const stocked = lot.quantity != null;
  const qty = stocked ? quantity : 1;
  const scope = stocked ? "units" : "item";
  const expires = now + hours * 3600;
  const unitsFree = variant
    ? `(SELECT quantity FROM lot_variants WHERE id = ? AND lot_id = ?) - COALESCE((SELECT SUM(r.quantity) FROM reservations r WHERE r.lot_id = ? AND r.status = 'active' AND r.expires_at > ? AND r.variant_id IS ?), 0) >= ?`
    : `(SELECT quantity FROM lots WHERE id = ?) - COALESCE((SELECT SUM(r.quantity) FROM reservations r WHERE r.lot_id = ? AND r.status = 'active' AND r.expires_at > ?), 0) >= ?`;
  const guard = !stocked
    ? "EXISTS (SELECT 1 FROM lots WHERE id = ? AND status = 'active' AND listing_type = 'fixed' AND quantity IS NULL)"
    : `EXISTS (SELECT 1 FROM lots WHERE id = ? AND status = 'active' AND listing_type = 'fixed' AND quantity IS NOT NULL) AND ${unitsFree}`;
  const guardBinds = !stocked ? [lot.id]
    : (variant ? [lot.id, variant.id, lot.id, lot.id, now, variant.id, qty] : [lot.id, lot.id, lot.id, now, qty]);
  try {
    const res = await env.DB.prepare(
      `INSERT INTO reservations (id, lot_id, seller_id, buyer_id, scope, variant_id, quantity, hours, status, offer_id, created_at, expires_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ? WHERE ${guard}`
    ).bind(id, lot.id, lot.seller_id, buyerId, scope, variant ? variant.id : null, qty, hours, offerId, now, expires, ...guardBinds).run();
    if (!res.meta || !res.meta.changes) {
      return stocked
        ? { error: "There aren't enough free units to hold. Some are already reserved or sold.", status: 409, code: "not_enough_stock" }
        : { error: "This listing is already reserved or no longer available.", status: 409, code: "unavailable" };
    }
  } catch (e) {
    if (isUnique(e)) {
      const mine = await env.DB.prepare("SELECT 1 AS x FROM reservations WHERE lot_id = ? AND buyer_id = ? AND status = 'active'").bind(lot.id, buyerId).first();
      return mine
        ? { error: "This buyer already has this listing reserved. Release it first to change it.", status: 409, code: "already_reserved_for_buyer" }
        : { error: "This listing is already reserved for someone else.", status: 409, code: "already_reserved" };
    }
    throw e;
  }
  return { ok: true, id, expires_at: expires, quantity: qty, scope };
};

/** End a live hold early. Returns the row, or null if it was no longer live. */
export const releaseReservation = async (env, now, reservationId) => {
  const row = await env.DB.prepare("SELECT * FROM reservations WHERE id = ?").bind(reservationId).first();
  if (!row || row.status !== "active") return null;
  const done = await env.DB.prepare("UPDATE reservations SET status = 'released', ended_at = ? WHERE id = ? AND status = 'active'").bind(now, row.id).run();
  return done.meta && done.meta.changes ? row : null;
};
