// Feature 45: a default ship-from on the seller profile (private to the seller).
//
// The ZIP is what presets and listings pre-fill and fall back to; the street address (optional) is what the USPS label flow
// will print as the return address. Setting a ZIP alone is fine. Giving any of street, city or state means giving all three.
import { validateAddress, normalizeZip, isValidZip5 } from "../../shared/address.js";

export const SHIP_FROM_COLS = ["ship_from_name", "ship_from_line1", "ship_from_line2", "ship_from_city", "ship_from_state", "ship_from_zip"];
export const SHIP_FROM_SELECT = SHIP_FROM_COLS.join(", ");

/** The saved ship-from as the API shows it to its owner, or null when none is set. */
export const shipFromOf = (u) => {
  if (!u || !u.ship_from_zip) return null;
  return {
    name: u.ship_from_name || "", line1: u.ship_from_line1 || "", line2: u.ship_from_line2 || "",
    city: u.ship_from_city || "", state: u.ship_from_state || "", zip: u.ship_from_zip,
  };
};

const clean = (v, max) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : v == null ? "" : String(v).trim().slice(0, max));

/**
 * Parse a `ship_from` settings object. `current` is the seller's row (missing keys keep their value) and `sellerName`
 * is the fallback for the label name. Returns { sets: [[col, value], ...], shipFrom } or { error, field }.
 */
export const parseShipFrom = (input, current, sellerName) => {
  const cur = shipFromOf(current) || { name: "", line1: "", line2: "", city: "", state: "", zip: "" };
  if (input == null) return { sets: SHIP_FROM_COLS.map((c) => [c, null]), shipFrom: null };
  if (typeof input !== "object" || Array.isArray(input)) return { error: "Send the ship-from address as an object", field: "ship_from" };
  const pick = (k, max) => (Object.prototype.hasOwnProperty.call(input, k) ? clean(input[k], max) : cur[k]);
  const v = { name: pick("name", 80), line1: pick("line1", 120), line2: pick("line2", 120), city: pick("city", 80), state: pick("state", 40), zip: pick("zip", 20) };
  if (!v.zip && !v.line1 && !v.city && !v.state && !v.line2 && !v.name) return { sets: SHIP_FROM_COLS.map((c) => [c, null]), shipFrom: null };
  if (!v.zip) return { error: "Enter your ship-from ZIP code as 5 digits, like 97201", field: "zip" };
  const z = normalizeZip(v.zip);
  const zip5 = z ? z.slice(0, 5) : null;
  if (!zip5 || !isValidZip5(zip5)) return { error: "Enter your ship-from ZIP code as 5 digits, like 97201", field: "zip" };
  let out = { name: v.name, line1: "", line2: "", city: "", state: "", zip: zip5 };
  if (v.line1 || v.city || v.state) {
    const r = validateAddress({ name: v.name || sellerName || "Seller", line1: v.line1, line2: v.line2, city: v.city, state: v.state, zip: zip5, country: "US", confirm_zip_state: input.confirm_zip_state });
    if (r.error) return { error: r.error.replace(/^Enter the full name.*/, "Enter a name for the return address"), field: r.field, code: r.code, expected: r.expected, can_override: r.can_override };
    out = { name: v.name, line1: r.address.line1, line2: r.address.line2, city: r.address.city, state: r.address.state, zip: zip5 };
  }
  return {
    sets: [["ship_from_name", out.name || null], ["ship_from_line1", out.line1 || null], ["ship_from_line2", out.line2 || null],
      ["ship_from_city", out.city || null], ["ship_from_state", out.state || null], ["ship_from_zip", out.zip]],
    shipFrom: out,
  };
};

/** The ZIP to use when a preset or listing has none of its own. */
export const sellerShipFromZip = async (env, sellerId) => {
  const u = await env.DB.prepare("SELECT ship_from_zip FROM users WHERE id = ?").bind(sellerId).first();
  return (u && u.ship_from_zip) || null;
};

/** A preset with the seller's default ZIP filled in where it has none, for copying onto a listing. */
export const presetWithDefaultZip = async (env, preset, sellerId) => {
  if (!preset || preset.ship_from_zip) return preset;
  const zip = await sellerShipFromZip(env, sellerId);
  return zip ? { ...preset, ship_from_zip: zip } : preset;
};
