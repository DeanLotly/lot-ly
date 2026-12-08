// Parcel sizes for label rates, like Vinted's small / medium / large, with weight limits.
// Sellers pick a size once (or a shipping preset does); the rate quote and the label both read the same numbers.
// Pure functions only. Inches and ounces, the units the carriers' rate APIs use.

export const PARCEL_SIZES = {
  small: { key: "small", label: "Small", hint: "Up to 1 lb. A tee, a pair of jeans, a few small items.", length_in: 8, width_in: 6, height_in: 4, max_weight_oz: 16 },
  medium: { key: "medium", label: "Medium", hint: "Up to 3 lb. A sweater, shoes, a few books.", length_in: 12, width_in: 10, height_in: 8, max_weight_oz: 48 },
  large: { key: "large", label: "Large", hint: "Up to 10 lb. A coat, boots, a bundle of kids' clothes.", length_in: 18, width_in: 14, height_in: 12, max_weight_oz: 160 },
};
export const PARCEL_ORDER = ["small", "medium", "large"];
export const MAX_PARCEL_WEIGHT_OZ = 1120; // 70 lb, the Ground Advantage / Priority limit
export const DEFAULT_PARCEL_SIZE = "small";

const pos = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** The smallest size whose weight limit covers `weightOz`, or null when it is over the Large limit (a custom parcel). */
export const sizeForWeight = (weightOz) => {
  const w = pos(weightOz);
  if (!w) return DEFAULT_PARCEL_SIZE;
  for (const k of PARCEL_ORDER) if (w <= PARCEL_SIZES[k].max_weight_oz) return k;
  return null;
};

/** A seller-chosen size that is too light for the real weight is bumped up, so a label is never under-quoted. */
export const fitSize = (chosen, weightOz) => {
  const need = sizeForWeight(weightOz);
  if (!PARCEL_SIZES[chosen]) return need;
  if (need == null) return null;
  return PARCEL_ORDER.indexOf(need) > PARCEL_ORDER.indexOf(chosen) ? need : chosen;
};

/**
 * One parcel for an order. `lines` are { weight_oz, length_in, width_in, height_in, package_preset, quantity }.
 * A line with no package facts uses its preset (or Small). Weights add up; the box takes the widest length and width and
 * stacks the heights. Returns { length_in, width_in, height_in, weight_oz, size_class, custom, error? }.
 */
export const parcelForLines = (lines) => {
  const list = Array.isArray(lines) && lines.length ? lines : [{}];
  let weight = 0, length = 0, width = 0, height = 0, bump = null;
  for (const l of list) {
    const q = Math.max(1, parseInt(l.quantity, 10) || 1);
    const base = PARCEL_SIZES[String(l.package_preset || "").toLowerCase()] || PARCEL_SIZES[DEFAULT_PARCEL_SIZE];
    const w = pos(l.weight_oz) || base.max_weight_oz;
    weight += w * q;
    length = Math.max(length, pos(l.length_in) || base.length_in);
    width = Math.max(width, pos(l.width_in) || base.width_in);
    height += (pos(l.height_in) || base.height_in) * (list.length > 1 || q > 1 ? q : 1);
    if (PARCEL_SIZES[l.package_preset] && (bump == null || PARCEL_ORDER.indexOf(l.package_preset) > PARCEL_ORDER.indexOf(bump))) bump = l.package_preset;
  }
  weight = Math.round(weight * 10) / 10;
  if (weight > MAX_PARCEL_WEIGHT_OZ) return { error: "This parcel is over the 70 lb carrier limit.", weight_oz: weight };
  const size = fitSize(bump || DEFAULT_PARCEL_SIZE, weight);
  const box = size ? PARCEL_SIZES[size] : null;
  const dims = [length, width, height].sort((a, b) => b - a);
  const L = box ? Math.max(box.length_in, dims[0]) : dims[0];
  return {
    length_in: Math.round(L * 10) / 10, width_in: Math.round(Math.max(box ? box.width_in : 0, dims[1]) * 10) / 10, height_in: Math.round(Math.max(box ? box.height_in : 0, dims[2]) * 10) / 10,
    weight_oz: weight, size_class: size, custom: size == null,
  };
};

/** Rate-cache bucket: the same size, weight band and route get the same quote for a few minutes. */
export const weightBucket = (weightOz) => {
  const w = Math.max(1, Math.ceil(Number(weightOz) || 1));
  return w <= 16 ? w : Math.ceil(w / 4) * 4;
};
