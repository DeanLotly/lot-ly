// Photo size variants (`{key}__w{width}.webp|avif`) that the browser makes after an upload and posts to /api/image-variants.
// Pure checks, so they can be unit tested: is the file really the format it claims, and is it really that size?

export const VARIANT_WIDTHS = [320, 400, 640, 960, 1280];
export const VARIANT_MAX_BYTES = 600 * 1024; // one variant
export const VARIANTS_MAX_PARTS = 12;

const u32 = (b, i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
const u16le = (b, i) => b[i] | (b[i + 1] << 8);
const u24le = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);

const isAvif = (b) => b.length >= 12 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70 &&
  ((b[8] === 0x61 && b[9] === 0x76 && b[10] === 0x69 && (b[11] === 0x66 || b[11] === 0x73)));
const isWebp = (b) => b.length >= 30 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;

const webpDims = (b) => {
  const tag = String.fromCharCode(b[12], b[13], b[14], b[15]);
  if (tag === "VP8X" && b.length >= 30) return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
  if (tag === "VP8L" && b.length >= 25 && b[20] === 0x2f) {
    const bits = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (tag === "VP8 ") {
    for (let i = 20; i + 10 < Math.min(b.length, 64); i++) {
      if (b[i] === 0x9d && b[i + 1] === 0x01 && b[i + 2] === 0x2a) return { width: u16le(b, i + 3) & 0x3fff, height: u16le(b, i + 5) & 0x3fff };
    }
  }
  return null;
};

/** AVIF: the first `ispe` (image spatial extents) box holds width and height. */
const avifDims = (b) => {
  for (let i = 4; i + 16 <= b.length; i++) {
    if (b[i] === 0x69 && b[i + 1] === 0x73 && b[i + 2] === 0x70 && b[i + 3] === 0x65 && u32(b, i - 4) === 20) {
      return { width: u32(b, i + 8), height: u32(b, i + 12) };
    }
  }
  return null;
};

/**
 * Check one posted variant. `format` is "webp" or "avif", `width` the width in the part name.
 * Returns { ok: true } or { ok: false, reason }.
 */
export const checkVariant = (bytes, format, width) => {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!VARIANT_WIDTHS.includes(Number(width))) return { ok: false, reason: "width" };
  if (b.byteLength < 32) return { ok: false, reason: "small" };
  if (b.byteLength > VARIANT_MAX_BYTES) return { ok: false, reason: "large" };
  const real = isAvif(b) ? "avif" : isWebp(b) ? "webp" : null;
  if (real !== format) return { ok: false, reason: "type" }; // e.g. a PNG that the browser labelled AVIF
  const dim = real === "avif" ? avifDims(b) : webpDims(b);
  if (!dim || !dim.width || !dim.height) return { ok: false, reason: "dims" };
  // The browser scales by width; allow a couple of pixels of rounding, never a bigger picture than its label.
  if (dim.width > Number(width) + 2) return { ok: false, reason: "too_wide" };
  if (dim.height > 4 * Number(width) + 8) return { ok: false, reason: "too_tall" };
  return { ok: true, width: dim.width, height: dim.height };
};
