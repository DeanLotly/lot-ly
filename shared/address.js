// Feature 44: US address rules, shared by the API (what is accepted) and the checkout / account forms (what is hinted).
// Pure functions only, no I/O.
import { checkZipState } from "./zip-state.js";

export const US_STATES = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware",
  DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa",
  KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
  PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};
// US territories and military mail codes USPS delivers to.
export const US_EXTRA_STATES = {
  AS: "American Samoa", GU: "Guam", MP: "Northern Mariana Islands", PR: "Puerto Rico", VI: "U.S. Virgin Islands",
  AA: "Armed Forces Americas", AE: "Armed Forces Europe", AP: "Armed Forces Pacific",
};
export const ALL_US_STATES = { ...US_STATES, ...US_EXTRA_STATES };

const BY_NAME = Object.fromEntries(Object.entries(ALL_US_STATES).map(([code, name]) => [name.toLowerCase(), code]));

/** "oregon", "Or", "OR." -> "OR". Returns null when it is not a US state, territory or military code. */
export const normalizeUsState = (raw) => {
  const s = String(raw == null ? "" : raw).trim().replace(/\./g, "").replace(/\s+/g, " ");
  if (!s) return null;
  const up = s.toUpperCase();
  if (ALL_US_STATES[up]) return up;
  return BY_NAME[s.toLowerCase()] || null;
};

const ZIP_RE = /^\d{5}(?:-\d{4})?$/;
/** 5 digits or ZIP+4. Accepts "970012345" and "97001 2345" and normalizes to 97001-2345. */
export const normalizeZip = (raw) => {
  let s = String(raw == null ? "" : raw).trim();
  const compact = s.replace(/[\s-]/g, "");
  if (/^\d{9}$/.test(compact)) s = compact.slice(0, 5) + "-" + compact.slice(5);
  return ZIP_RE.test(s) ? s : null;
};
export const isValidZip5 = (raw) => /^\d{5}$/.test(String(raw == null ? "" : raw).trim());

export const isUsCountry = (raw) => {
  const s = String(raw == null ? "" : raw).trim().toUpperCase().replace(/\./g, "");
  return !s || s === "US" || s === "USA" || s === "UNITED STATES" || s === "UNITED STATES OF AMERICA";
};

export const MAX_SAVED_ADDRESSES = 10;

/**
 * Validate and normalize an address body. Returns { address } or { error, field }.
 * US addresses (the default) need a real state and a ZIP; other countries keep the loose rules.
 */
export const validateAddress = (raw) => {
  if (!raw || typeof raw !== "object") return { error: "A shipping address is required", field: "address" };
  const clean = (k, max) => (typeof raw[k] === "string" ? raw[k].replace(/\s+/g, " ").trim().slice(0, max) : "");
  const name = clean("name", 80);
  const line1 = clean("line1", 120);
  const line2 = clean("line2", 120);
  const city = clean("city", 80);
  const stateIn = clean("state", 40);
  const zipIn = clean("zip", 20);
  const label = clean("label", 30);
  if (!name) return { error: "Enter the full name for this address", field: "name" };
  if (!line1) return { error: "Enter the street address", field: "line1" };
  if (!city) return { error: "Enter the city", field: "city" };
  if (!stateIn) return { error: "Choose a state", field: "state" };
  if (!zipIn) return { error: "Enter the ZIP code", field: "zip" };
  if (isUsCountry(raw.country)) {
    const state = normalizeUsState(stateIn);
    if (!state) return { error: "Choose a valid US state (for example OR or Oregon)", field: "state" };
    const zip = normalizeZip(zipIn);
    if (!zip) return { error: "Enter a valid ZIP code: 5 digits, or ZIP+4 like 97201-1234", field: "zip" };
    // Feature 46: a ZIP that belongs to a different state is almost always a typo. Refuse it with a clear message unless
    // the person confirms (`confirm_zip_state`), because a few real ZIPs straddle a border.
    const fit = checkZipState(zip, state);
    if (!fit.ok && !(raw.confirm_zip_state === true || raw.confirm_zip_state === "true" || raw.confirm_zip_state === 1)) {
      return { error: fit.message, field: "zip", code: "zip_state_mismatch", expected: fit.expected, can_override: true };
    }
    return { address: { name, line1, line2, city, state, zip, country: "US", label } };
  }
  const country = clean("country", 40).toUpperCase();
  return { address: { name, line1, line2, city, state: stateIn, zip: zipIn, country, label } };
};
