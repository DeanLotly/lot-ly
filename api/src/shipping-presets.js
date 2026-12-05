// Feature 44: seller shipping presets (Vinted parcel sizes + eBay shipping profiles).
//
// A preset is a named bundle: package size class, dimensions and weight, handling time, ship-from ZIP and a price rule.
// Applying a preset COPIES its values onto the listing (so editing a preset never changes live listings by surprise;
// "update listings using it" is an explicit choice) and remembers the link in lots.shipping_preset_id.
//
// The USPS label flow (still behind its flag) reads `shippingProfileOf(lot)`: one stable shape that says where the parcel
// leaves from, what it measures and weighs, how fast it ships, and whether the buyer price was a placeholder.
import { PACKAGE_PRESETS, parseHandlingDays } from "./shipping.js";
import { isValidZip5, normalizeZip } from "../../shared/address.js";

export const MAX_PRESETS = 20;
export const SIZE_CLASSES = ["small", "medium", "large"];
export const PRICE_MODES = ["flat", "free", "calculated"];
export const MAX_PRICE_CENTS = 100000;
export const MAX_DIM_IN = 108;           // USPS: length + girth up to 130in; no single side over 108in
export const MAX_WEIGHT_OZ = 1120;       // 70 lb, the USPS Ground Advantage / Priority limit
// Until real USPS rate quotes exist, a "calculated" preset charges this estimate (a seller can set their own).
export const PLACEHOLDER_CENTS = { small: 500, medium: 900, large: 1600 };

const num = (v) => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};

/** Parse a create/update body. `base` is the existing preset row when updating (missing fields keep their value). */
export const parsePresetBody = (body, base = null) => {
  const src = body && typeof body === "object" ? body : {};
  const has = (k) => Object.prototype.hasOwnProperty.call(src, k);
  const pick = (k, fallback) => (has(k) ? src[k] : fallback);

  const name = String(pick("name", base && base.name) || "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (!name) return { error: "Give the preset a name, like “Small parcel” or “Books”" };

  let size = String(pick("size_class", base && base.size_class) || "").toLowerCase().trim();
  if (!SIZE_CLASSES.includes(size)) return { error: "Choose a package size: small, medium or large" };
  const defaults = PACKAGE_PRESETS[size];

  // When the size class changes and no explicit measurement is sent, the new class's defaults apply.
  const sizeChanged = !!(base && has("size_class") && String(src.size_class).toLowerCase() !== base.size_class);
  const measure = (key, label, max, def) => {
    const raw = has(key) ? src[key] : (base && !sizeChanged ? base[key] : null);
    const n = num(raw);
    if (n == null) return { value: def };
    if (!Number.isFinite(n) || n <= 0 || n > max) return { error: `${label} must be between 0 and ${max}${key === "weight_oz" ? " oz (70 lb)" : " inches"}` };
    return { value: Math.round(n * 10) / 10 };
  };
  const L = measure("length_in", "Length", MAX_DIM_IN, defaults.length_in); if (L.error) return L;
  const W = measure("width_in", "Width", MAX_DIM_IN, defaults.width_in); if (W.error) return W;
  const H = measure("height_in", "Height", MAX_DIM_IN, defaults.height_in); if (H.error) return H;
  const O = measure("weight_oz", "Weight", MAX_WEIGHT_OZ, defaults.weight_oz); if (O.error) return O;
  const length = L.value, width = W.value, height = H.value, weight = O.value;

  let handling = null;
  {
    const raw = has("handling_days") ? src.handling_days : (base ? base.handling_days : null);
    if (raw != null && raw !== "") {
      const h = parseHandlingDays(raw);
      if (h.error) return { error: h.error };
      handling = h.days;
    }
  }

  let zip = null;
  {
    const raw = has("ship_from_zip") ? src.ship_from_zip : (base ? base.ship_from_zip : null);
    if (raw != null && String(raw).trim() !== "") {
      const z = normalizeZip(raw);
      if (!z) return { error: "Enter the ship-from ZIP code as 5 digits, like 97201" };
      zip = z.slice(0, 5);
      if (!isValidZip5(zip)) return { error: "Enter the ship-from ZIP code as 5 digits, like 97201" };
    }
  }

  let mode = String(pick("price_mode", base && base.price_mode) || "flat").toLowerCase();
  if (!PRICE_MODES.includes(mode)) return { error: "Shipping price must be flat, free or calculated" };
  let cents = 0;
  if (mode === "free") cents = 0;
  else {
    let raw;
    if (has("price_cents")) raw = num(src.price_cents);
    else if (has("price")) raw = src.price === "" || src.price == null ? null : Math.round(Number(src.price) * 100);
    else raw = base && base.price_mode === mode ? base.price_cents : null;
    if (raw == null) {
      if (mode === "calculated") raw = PLACEHOLDER_CENTS[size];
      else return { error: "Enter the flat shipping price (use 0 for free shipping)" };
    }
    if (!Number.isFinite(raw) || raw < 0 || raw > MAX_PRICE_CENTS) return { error: `Shipping price must be between $0 and $${MAX_PRICE_CENTS / 100}` };
    cents = Math.round(raw);
    if (mode === "flat" && cents === 0) mode = "free";
    if (mode === "calculated" && cents === 0) cents = PLACEHOLDER_CENTS[size];
  }
  return { preset: { name, size_class: size, length_in: length, width_in: width, height_in: height, weight_oz: weight, handling_days: handling, ship_from_zip: zip, price_mode: mode, price_cents: cents } };
};

/** The preset as the API shows it (no user id). */
export const presetPublic = (row, linked = null) => ({
  id: row.id, name: row.name, size_class: row.size_class,
  length_in: row.length_in, width_in: row.width_in, height_in: row.height_in, weight_oz: row.weight_oz,
  handling_days: row.handling_days == null ? null : Number(row.handling_days),
  ship_from_zip: row.ship_from_zip || null,
  price_mode: row.price_mode, price_cents: Number(row.price_cents) || 0,
  created_at: row.created_at, updated_at: row.updated_at,
  ...(linked == null ? {} : { listings: linked }),
});

/** The listing columns a preset writes. Pure, so it is easy to test and reuse. */
export const lotColumnsFromPreset = (p) => ({
  shipping_type: p.price_mode === "free" ? "free" : "flat",
  shipping_cents: p.price_mode === "free" ? 0 : Number(p.price_cents) || 0,
  shipping_calc: p.price_mode === "calculated" ? "placeholder" : null,
  handling_days: p.handling_days == null ? null : Number(p.handling_days),
  package_preset: p.size_class,
  package_length_in: p.length_in,
  package_width_in: p.width_in,
  package_height_in: p.height_in,
  package_weight_oz: p.weight_oz,
  ship_from_zip: p.ship_from_zip || null,
  shipping_preset_id: p.id,
});
const LOT_COLS = ["shipping_type", "shipping_cents", "shipping_calc", "handling_days", "package_preset", "package_length_in", "package_width_in", "package_height_in", "package_weight_oz", "ship_from_zip", "shipping_preset_id"];

/** Why a listing can't take a preset right now, or null. `hasBids` is only needed for auctions. */
export const presetBlockReason = (lot, hasBids = false) => {
  if (!lot) return "Listing not found";
  if (!["active", "draft", "scheduled"].includes(lot.status)) return "Only active, scheduled or draft listings can change shipping";
  if (String(lot.shipping_type || "").toLowerCase() === "pickup") return "This is a local pickup listing, so it doesn't use a shipping preset";
  if (lot.listing_type !== "fixed" && hasBids) return "You can't change shipping on an auction that already has bids";
  return null;
};

export const applyPresetToLot = async (env, preset, lotId, sellerId) => {
  const cols = lotColumnsFromPreset(preset);
  const sets = LOT_COLS.map((c) => `${c} = ?`).join(", ");
  const r = await env.DB.prepare(`UPDATE lots SET ${sets} WHERE id = ? AND seller_id = ?`).bind(...LOT_COLS.map((c) => cols[c]), lotId, sellerId).run();
  return !!(r.meta && r.meta.changes);
};

/** Take a preset off a listing; the copied values stay, the placeholder flag goes (the price is now the seller's own). */
export const detachPreset = async (env, lotId, sellerId) => {
  await env.DB.prepare("UPDATE lots SET shipping_preset_id = NULL, shipping_calc = NULL WHERE id = ? AND seller_id = ?").bind(lotId, sellerId).run();
};

/**
 * The contract for the USPS label / rate flow. Read this, not the individual columns.
 * `ready` is true when there is enough to ask USPS for a rate (ship-from ZIP, weight and dimensions).
 */
const shipFromFor = (u) => ({ name: u.ship_from_name || "", line1: u.ship_from_line1 || "", line2: u.ship_from_line2 || "", city: u.ship_from_city || "", state: u.ship_from_state || "", zip: u.ship_from_zip });

export const shippingProfileOf = (lot, seller = null) => {
  const l = lot || {};
  const f = (v) => (v == null || v === "" ? null : Number(v));
  // Feature 45: a listing with no ship-from of its own ships from the seller's profile default (`seller` is their users row).
  const own = l.ship_from_zip ? String(l.ship_from_zip) : null;
  const fallback = seller && seller.ship_from_zip ? String(seller.ship_from_zip) : null;
  const zip = own || fallback;
  const parcel = {
    size_class: l.package_preset || null,
    length_in: f(l.package_length_in), width_in: f(l.package_width_in), height_in: f(l.package_height_in), weight_oz: f(l.package_weight_oz),
  };
  const ready = !!(zip && parcel.weight_oz && parcel.length_in && parcel.width_in && parcel.height_in);
  const type = String(l.shipping_type || "flat").toLowerCase();
  return {
    preset_id: l.shipping_preset_id || null,
    ship_from_zip: zip,
    // Where the ZIP came from, and (when the seller saved one) the return address the label will print.
    ship_from_source: own ? "listing" : (fallback ? "profile" : null),
    ship_from: seller && fallback && (!own || own === fallback) ? shipFromFor(seller) : null,
    parcel,
    handling_days: l.handling_days == null ? null : Number(l.handling_days),
    // What the buyer was charged: 'free' | 'flat' | 'estimate' (placeholder until real rates) | 'pickup' (no label).
    buyer_price: { mode: type === "pickup" ? "pickup" : (l.shipping_calc === "placeholder" ? "estimate" : (type === "free" ? "free" : "flat")), cents: Number(l.shipping_cents) || 0 },
    ready,
  };
};
