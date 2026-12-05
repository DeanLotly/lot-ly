// Feature 25: structured listing attributes and filter matching (Vinted-style).
// Amounts and ids are plain strings; conditions use stable slugs.

export const CONDITIONS = [
  { id: "new_with_tags", label: "New with tags", legacy: ["new"] },
  { id: "new_without_tags", label: "New without tags", legacy: [] },
  { id: "very_good", label: "Very good", legacy: ["like-new", "like_new", "like new"] },
  { id: "good", label: "Good", legacy: [] },
  { id: "satisfactory", label: "Satisfactory", legacy: ["fair"] },
];

const CONDITION_INDEX = (() => {
  const map = new Map();
  for (const c of CONDITIONS) {
    map.set(c.id, c);
    map.set(c.id.replace(/_/g, "-"), c);
    for (const leg of c.legacy) map.set(String(leg).toLowerCase(), c);
    map.set(c.label.toLowerCase(), c);
  }
  return map;
})();

export const normalizeCondition = (raw) => {
  if (raw == null || raw === "") return null;
  const key = String(raw).trim().toLowerCase().replace(/\s+/g, "_").replace(/-/g, "_");
  const hit = CONDITION_INDEX.get(key) || CONDITION_INDEX.get(String(raw).trim().toLowerCase());
  return hit ? hit.id : null;
};

export const conditionLabel = (raw) => {
  const id = normalizeCondition(raw);
  if (id) return CONDITIONS.find((c) => c.id === id).label;
  if (!raw) return "";
  return String(raw).replace(/[_-]/g, " ");
};

export const conditionAliases = (raw) => {
  const id = normalizeCondition(raw);
  if (!id) return raw ? [String(raw)] : [];
  const c = CONDITIONS.find((x) => x.id === id);
  const out = new Set([c.id, c.id.replace(/_/g, "-"), ...c.legacy]);
  return [...out];
};

export const COLORS = [
  "Black", "White", "Grey", "Beige", "Cream", "Brown", "Tan", "Red", "Orange",
  "Yellow", "Green", "Blue", "Navy", "Purple", "Pink", "Gold", "Silver", "Multicolor",
];

export const MATERIALS = [
  "Cotton", "Wool", "Cashmere", "Silk", "Linen", "Leather", "Suede", "Denim",
  "Polyester", "Nylon", "Canvas", "Velvet", "Wood", "Metal", "Ceramic", "Glass",
  "Marble", "Brass", "Plastic", "Other",
];

export const CLOTHING_SIZES = [
  "XXS", "XS", "S", "M", "L", "XL", "XXL", "3XL", "4XL",
  "US 0", "US 2", "US 4", "US 6", "US 8", "US 10", "US 12", "US 14", "US 16", "US 18",
  "26", "27", "28", "29", "30", "31", "32", "33", "34", "36", "38", "40",
  "38R", "40R", "42R", "44R",
  "One size",
];

export const SHOE_SIZES = [
  "US 5", "US 5.5", "US 6", "US 6.5", "US 7", "US 7.5", "US 8", "US 8.5",
  "US 9", "US 9.5", "US 10", "US 10.5", "US 11", "US 11.5", "US 12", "US 13", "US 14",
];

export const KIDS_SIZES = [
  "0-3m", "3-6m", "6-12m", "12-18m", "18-24m",
  "2Y", "3Y", "4Y", "5Y", "6Y", "7Y", "8Y", "9Y", "10Y", "12Y", "14Y",
];

export const SIZE_SETS = {
  clothing: { id: "clothing", label: "Clothing", sizes: CLOTHING_SIZES },
  shoes: { id: "shoes", label: "Shoes", sizes: SHOE_SIZES },
  kids: { id: "kids", label: "Kids", sizes: KIDS_SIZES },
};

export const sizeSetForCategory = (category) => {
  const c = String(category || "").toLowerCase();
  if (c === "shoes") return "shoes";
  if (c === "toys") return "kids";
  if (c === "fashion" || c === "vintage") return "clothing";
  return null;
};

export const usesMaterial = (category) => {
  const c = String(category || "").toLowerCase();
  return ["fashion", "shoes", "home", "vintage", "sports", "toys"].includes(c);
};

export const CATALOG_BRANDS = [
  "Adidas", "Birkenstock", "Carhartt", "Coach", "Converse", "Dr. Martens", "Gap",
  "H&M", "J.Crew", "Levi's", "Madewell", "New Balance", "Nike", "Patagonia",
  "Ralph Lauren", "The North Face", "Uniqlo", "Vans", "Zara", "Unmarked",
];

export const parseMultiParam = (q, key) => {
  if (!q || !key) return [];
  const raw = [];
  if (typeof q.getAll === "function") raw.push(...q.getAll(key));
  else if (q.get) {
    const one = q.get(key);
    if (one != null) raw.push(one);
  }
  const out = [];
  const seen = new Set();
  for (const part of raw) {
    for (const bit of String(part).split(",")) {
      const s = bit.trim();
      if (!s) continue;
      const k = s.toLowerCase();
      if (seen.has(k) || out.length >= 20) continue;
      seen.add(k);
      out.push(s);
    }
  }
  return out;
};

export const splitFilter = (v) => {
  if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean);
  return String(v || "").split(",").map((s) => s.trim()).filter(Boolean);
};

export const joinFilter = (arr) => (arr || []).map((s) => String(s).trim()).filter(Boolean).join(",");

const eqInsensitive = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

export const lotMatchesFilters = (lot, filters) => {
  const f = filters && typeof filters === "object" ? filters : {};
  if (f.category && f.category !== "All" && String(lot.category || "") !== String(f.category)) return false;

  const conditions = splitFilter(f.condition);
  if (conditions.length) {
    const aliases = new Set();
    for (const c of conditions) for (const a of conditionAliases(c)) aliases.add(String(a).toLowerCase());
    if (!aliases.has(String(lot.condition || "").toLowerCase()) && !aliases.has(normalizeCondition(lot.condition) || "")) return false;
  }

  const sizes = splitFilter(f.size);
  // Feature 41: a listing with a Size variation matches any size it still has in stock (lot.variant_sizes).
  if (sizes.length && !sizes.some((s) => eqInsensitive(lot.size, s) || (Array.isArray(lot.variant_sizes) && lot.variant_sizes.some((v) => eqInsensitive(v, s))))) return false;

  const colors = splitFilter(f.color);
  if (colors.length && !colors.some((s) => eqInsensitive(lot.color, s))) return false;

  const materials = splitFilter(f.material);
  if (materials.length && !materials.some((s) => eqInsensitive(lot.material, s))) return false;

  const brands = splitFilter(f.brand);
  if (brands.length) {
    const hay = String(lot.brand || "").toLowerCase();
    if (!brands.some((b) => hay.includes(String(b).toLowerCase()))) return false;
  }

  const type = String(f.type || f.listing_type || "").toLowerCase();
  const lt = String(lot.listing_type || "auction");
  if (type === "fixed" && lt !== "fixed") return false;
  if ((type === "auction" || type === "bid") && lt === "fixed") return false;

  const price = Number(lot.current_bid) || 0;
  const minP = f.min_price != null && f.min_price !== "" ? parseInt(f.min_price, 10) : null;
  const maxP = f.max_price != null && f.max_price !== "" ? parseInt(f.max_price, 10) : null;
  if (minP != null && !Number.isNaN(minP) && price < minP) return false;
  if (maxP != null && !Number.isNaN(maxP) && price > maxP) return false;

  const text = String(f.q || f.query || "").trim().toLowerCase();
  if (text) {
    const blob = [lot.title, lot.description, lot.brand, lot.color, lot.material].map((x) => String(x || "").toLowerCase()).join(" ");
    if (!blob.includes(text)) return false;
  }
  return true;
};

export const extractStructuredSize = (category, sizeText) => {
  const text = String(sizeText || "").trim();
  if (!text) return null;
  const setId = sizeSetForCategory(category);
  const upper = text;
  if (/one size/i.test(upper) || /\b(scarf|shawl)\b/i.test(upper)) return "One size";
  if (setId === "shoes") {
    const m = text.match(/\bUS\s*(\d{1,2}(?:\.\d)?)\b/i);
    if (m) {
      const code = "US " + m[1];
      const hit = SHOE_SIZES.find((s) => s.toLowerCase() === code.toLowerCase());
      if (hit) return hit;
    }
    return null;
  }
  if (setId === "clothing") {
    const r = text.match(/\b(3[6-9]|4[0-4])R\b/i);
    if (r) return r[1] + "R";
    const letter = text.match(/(?:men'?s|women'?s|unisex|size)\s+(XXXXL|XXXL|XXL|XL|XXS|XS|3XL|4XL|S|M|L)\b/i)
      || text.match(/(?:^|[\s,;/—-])(XXS|XS|XXL|XL|3XL|4XL|S|M|L)(?:\s*[—,/]|$)/);
    if (letter) {
      const raw = letter[1].toUpperCase();
      const map = { XXXXL: "4XL", XXXL: "3XL" };
      const code = map[raw] || raw;
      if (CLOTHING_SIZES.includes(code)) return code;
    }
    const us = text.match(/\bUS\s*(\d{1,2})\b/i);
    if (us) {
      const code = "US " + us[1];
      if (CLOTHING_SIZES.includes(code)) return code;
    }
    const waist = text.match(/\b(?:tagged\s+)?(\d{2})\s*[x×]/i) || text.match(/\bwaist\s*(\d{2})\b/i);
    if (waist && CLOTHING_SIZES.includes(waist[1])) return waist[1];
  }
  return null;
};

export const normalizeColor = (raw) => {
  if (raw == null || raw === "") return null;
  const s = String(raw).trim();
  const hit = COLORS.find((c) => c.toLowerCase() === s.toLowerCase());
  return hit || (s.length <= 40 ? s : s.slice(0, 40));
};

export const normalizeMaterial = (raw) => {
  if (raw == null || raw === "") return null;
  const s = String(raw).trim();
  const hit = MATERIALS.find((c) => c.toLowerCase() === s.toLowerCase());
  return hit || (s.length <= 40 ? s : s.slice(0, 40));
};
