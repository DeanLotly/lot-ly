// Feature 52: compare and clean saved-search filters. Shared by the API and the app.

export const SAVED_FILTER_KEYS = ["q", "category", "min_price", "max_price", "condition", "size", "brand", "color", "material", "type"];

export const normalizeSavedFilters = (input) => {
  const src = input && typeof input === "object" ? (input.filters || input) : {};
  const out = {};
  for (const k of SAVED_FILTER_KEYS) {
    if (src[k] == null) continue;
    const s = String(src[k]).trim();
    if (!s || (k === "category" && (s === "All" || s === "all"))) continue;
    out[k] = s.slice(0, 80);
  }
  return out;
};

export const sameSavedFilters = (a, b) => {
  const x = normalizeSavedFilters(a);
  const y = normalizeSavedFilters(b);
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  for (const k of keys) if (x[k] !== y[k]) return false;
  return true;
};

export const matchingSavedSearch = (filters, searches) =>
  (searches || []).find((s) => sameSavedFilters(filters, s && s.filters)) || null;
