// Feature 41: multi-quantity listings and variations (eBay-style, fixed price only). Pure helpers shared by the API, the
// SPA and the tests. No I/O.
//
// Model: a classic listing has lots.quantity = NULL and sells once. A stocked listing has lots.quantity = units left (for a
// listing with variations, the sum over its variants). Variations have up to two dimensions (for example Size and Colour);
// every combination is a lot_variants row with its own quantity, an optional price override and an optional photo.

export const MAX_QUANTITY = 999;
export const MAX_DIMS = 2;
export const MAX_VALUES_PER_DIM = 12;
export const MAX_VARIANTS = 40;
export const MAX_BUY_QTY = 10; // per checkout
const MAX_PRICE = 10_000_000; // $100,000

const clean = (s, n) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);
const intOr = (v, d) => { const n = Number(v); return Number.isFinite(n) && Number.isInteger(n) ? n : d; };

/** Quantity for a listing without variations: '' / null means a classic single item. */
export const parseQuantity = (raw) => {
  if (raw === "" || raw == null) return { value: null };
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1) return { error: "Quantity must be a whole number of at least 1" };
  if (n > MAX_QUANTITY) return { error: `Quantity can be at most ${MAX_QUANTITY}` };
  return { value: n };
};

/** Is this a dimension that should feed the size filter? */
export const isSizeDim = (name) => /\bsize\b|^sizes?$|taille|größe/i.test(String(name || ""));
export const normSize = (v) => clean(v, 30).toLowerCase();

export const variantKey = (o1, o2) => `${clean(o1, 30).toLowerCase()}\u0001${clean(o2, 30).toLowerCase()}`;

/**
 * Validates the variations editor payload: { dims: ["Size", "Colour"], variants: [{ opt1, opt2, quantity, price_cents, image_key }] }.
 * `imageKeys` are the listing's photos (a variant photo must be one of them). Returns { dims, rows, total, priceFrom } or { error }.
 */
export const parseVariants = (input, { basePrice = 0, imageKeys = [] } = {}) => {
  if (!input || !Array.isArray(input.dims) || input.dims.length === 0) return { dims: null, rows: [] };
  const dims = input.dims.map((d) => clean(d, 24));
  if (dims.length > MAX_DIMS) return { error: `Use at most ${MAX_DIMS} variation types (for example Size and Colour)` };
  if (dims.some((d) => !d)) return { error: "Give each variation type a name, such as Size or Colour" };
  if (dims.length === 2 && dims[0].toLowerCase() === dims[1].toLowerCase()) return { error: "The two variation types need different names" };
  const list = Array.isArray(input.variants) ? input.variants : [];
  if (!list.length) return { error: "Add at least one variation" };
  if (list.length > MAX_VARIANTS) return { error: `A listing can have up to ${MAX_VARIANTS} variations` };
  const keys = new Set((imageKeys || []).map(String));
  const seen = new Set();
  const values = [new Set(), new Set()];
  const rows = [];
  for (const [i, v] of list.entries()) {
    const opt1 = clean(v && v.opt1, 30), opt2 = dims.length === 2 ? clean(v && v.opt2, 30) : "";
    if (!opt1 || (dims.length === 2 && !opt2)) return { error: `Variation ${i + 1} needs a value for ${!opt1 ? dims[0] : dims[1]}` };
    const key = variantKey(opt1, opt2);
    if (seen.has(key)) return { error: `${opt2 ? opt1 + " / " + opt2 : opt1} is listed twice` };
    seen.add(key);
    values[0].add(opt1.toLowerCase()); if (opt2) values[1].add(opt2.toLowerCase());
    const quantity = intOr(v && v.quantity, NaN);
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_QUANTITY) return { error: `Quantity for ${opt2 ? opt1 + " / " + opt2 : opt1} must be a whole number from 0 to ${MAX_QUANTITY}` };
    let price = null;
    if (v && v.price_cents != null && v.price_cents !== "") {
      price = Math.round(Number(v.price_cents));
      if (!Number.isFinite(price) || price < 100 || price > MAX_PRICE) return { error: `Price for ${opt2 ? opt1 + " / " + opt2 : opt1} must be at least $1.00` };
      if (price === Number(basePrice)) price = null; // same as the listing price: no override needed
    }
    let image = v && v.image_key ? String(v.image_key) : null;
    if (image && !keys.has(image)) return { error: `The photo for ${opt2 ? opt1 + " / " + opt2 : opt1} must be one of the listing's photos` };
    rows.push({ key, opt1, opt2, quantity, price_cents: price, image_key: image, position: i, size: null });
  }
  if (values[0].size > MAX_VALUES_PER_DIM || values[1].size > MAX_VALUES_PER_DIM) return { error: `Use at most ${MAX_VALUES_PER_DIM} values per variation type` };
  const sizeAt = dims.findIndex(isSizeDim);
  if (sizeAt >= 0) for (const r of rows) r.size = normSize(sizeAt === 0 ? r.opt1 : r.opt2);
  const total = rows.reduce((n, r) => n + r.quantity, 0);
  if (total < 1) return { error: "At least one variation needs a quantity of 1 or more" };
  return { dims, rows, total, priceFrom: priceFromOf(rows, basePrice) };
};

/** Lowest price across variants when it differs from the listing price (for "from $X" on cards), else null. */
export const priceFromOf = (rows, basePrice) => {
  const prices = (rows || []).filter((r) => Number(r.quantity) > 0 || r.quantity == null).map((r) => (r.price_cents != null ? Number(r.price_cents) : Number(basePrice)));
  const all = (rows || []).map((r) => (r.price_cents != null ? Number(r.price_cents) : Number(basePrice)));
  if (!all.length || all.every((p) => p === Number(basePrice))) return null;
  const pool = prices.length ? prices : all;
  return Math.min(...pool);
};

export const parseDims = (raw) => {
  if (!raw) return null;
  try { const d = typeof raw === "string" ? JSON.parse(raw) : raw; return Array.isArray(d) && d.length ? d.map(String) : null; } catch { return null; }
};

/** "Size: M · Colour: Blue" */
export const variantLabel = (dims, v) => {
  if (!v) return "";
  const d = parseDims(dims) || [];
  const parts = [v.opt1, v.opt2].filter(Boolean).map((val, i) => (d[i] ? `${d[i]}: ${val}` : val));
  return parts.join(" · ");
};

export const unitPriceOf = (lot, variant) => (variant && variant.price_cents != null ? Number(variant.price_cents) : Number(lot && lot.current_bid) || 0);

export const isStocked = (lot) => !!lot && lot.quantity != null;
export const hasVariants = (lot) => !!parseDims(lot && lot.variant_dims);

/**
 * Picker state for the item page. `picked` is [value1, value2] (either may be null). For every value of every dimension,
 * says whether picking it can still lead to an in-stock combination given the other dimension's current pick.
 */
export const optionState = (dims, variants, picked = []) => {
  const d = parseDims(dims) || [];
  const vs = variants || [];
  const out = d.map((_, i) => {
    const vals = [];
    for (const v of vs) { const val = i === 0 ? v.opt1 : v.opt2; if (val && !vals.includes(val)) vals.push(val); }
    return vals.map((val) => {
      const other = i === 0 ? picked[1] : picked[0];
      const matches = vs.filter((v) => (i === 0 ? v.opt1 : v.opt2) === val && (!other || d.length < 2 || (i === 0 ? v.opt2 : v.opt1) === other));
      return { value: val, available: matches.some((v) => Number(v.quantity) > 0) };
    });
  });
  return out;
};

/** The variant matching a full pick, or null. */
export const findVariant = (dims, variants, picked = []) => {
  const d = parseDims(dims) || [];
  if (!d.length || !picked[0] || (d.length === 2 && !picked[1])) return null;
  return (variants || []).find((v) => v.opt1 === picked[0] && (d.length < 2 || v.opt2 === picked[1])) || null;
};

/** How many units a buyer may pick in one checkout. */
export const maxBuyQty = (stock) => Math.max(0, Math.min(MAX_BUY_QTY, Number(stock) || 0));

export const parseBuyQty = (raw, stock) => {
  const q = raw == null || raw === "" ? 1 : Number(raw);
  if (!Number.isInteger(q) || q < 1) return { error: "Quantity must be a whole number of at least 1" };
  if (q > MAX_BUY_QTY) return { error: `You can buy up to ${MAX_BUY_QTY} at a time` };
  if (stock != null && q > Number(stock)) return { error: Number(stock) > 0 ? `Only ${stock} left` : "Sold out", code: "out_of_stock" };
  return { value: q };
};

/** "Size: M · Colour: Blue × 2" for orders, notifications and threads. */
export const lineLabel = (label, qty) => {
  const q = Number(qty) || 1;
  if (!label && q === 1) return "";
  return [label, q > 1 ? `× ${q}` : ""].filter(Boolean).join(" ");
};

/** Variation rows edited in the form: merge new rows onto existing ones by combination so ids (and past sales) survive. */
export const planVariantSync = (existing, rows) => {
  const byKey = new Map((existing || []).map((v) => [variantKey(v.opt1, v.opt2), v]));
  const keep = new Set();
  const updates = [], inserts = [];
  for (const r of rows) {
    const old = byKey.get(r.key);
    if (old) { keep.add(old.id); updates.push({ id: old.id, ...r }); } else inserts.push(r);
  }
  const removes = (existing || []).filter((v) => !keep.has(v.id)).map((v) => v.id);
  return { updates, inserts, removes };
};
