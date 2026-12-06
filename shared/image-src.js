// Feature 53: pre-generated photo variants on img.lot-ly.com.
// Keys: `{original}__w{width}.webp` and `{original}__w{width}.avif`. Originals stay as-is for fallback.

export const IMG_ORIGIN = "https://img.lot-ly.com";
export const VARIANT_WIDTHS = [320, 400, 640, 960, 1280];
export const CARD_SIZES = "(max-width: 767px) 50vw, (max-width: 1023px) 33vw, 220px";
export const RAIL_SIZES = "(max-width: 767px) 42vw, 160px";
export const HERO_SIZES = "(max-width: 899px) 100vw, 50vw";
export const THUMB_SIZES = "64px";

export const firstImageKey = (keys, i = 0) => {
  const k = String(keys || "").split(",").map((s) => s.trim()).filter(Boolean)[i];
  return k || "";
};

export const isStoredKey = (key) => !!(key && !/^https?:\/\//i.test(key));

export const variantKey = (key, width, format) => `${key}__w${width}.${format}`;

export const imageUrl = (origin, key) => {
  if (!key) return "";
  if (/^https?:\/\//i.test(key)) return key;
  return `${origin}/${encodeURIComponent(key)}`;
};

export const widthsFor = (naturalWidth, widths = VARIANT_WIDTHS) => {
  const n = Number(naturalWidth) || 0;
  // Only advertise variants when we know the stored width. Unknown or tiny photos
  // (under the smallest size) keep the original, so the browser does not request
  // files that were never generated (a 404 HTML body from the public R2 domain trips ORB).
  if (!n) return [];
  return widths.filter((w) => w <= n + 16);
};

export const srcSetFor = (origin, key, format, naturalWidth, widths = VARIANT_WIDTHS) => {
  if (!isStoredKey(key)) return "";
  return widthsFor(naturalWidth, widths)
    .map((w) => `${origin}/${encodeURIComponent(variantKey(key, w, format))} ${w}w`)
    .join(", ");
};
