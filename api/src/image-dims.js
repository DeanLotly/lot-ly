// Photo width/height for listings: parse client hints, persist image_meta, and copy the first photo onto the lot.
import { imageSize } from "./auth.js";

export const parseImageDims = (src) => {
  if (src == null || typeof src !== "object") return null;
  const w = Math.round(Number(src.image_width ?? src.width));
  const h = Math.round(Number(src.image_height ?? src.height));
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1 || w > 20000 || h > 20000) return null;
  return { width: w, height: h };
};

export const recordImageMeta = async (env, key, dim, now) => {
  const parsed = parseImageDims(dim);
  if (!key || !parsed) return parsed;
  try {
    await env.DB.prepare("INSERT OR REPLACE INTO image_meta (key, width, height, created_at) VALUES (?, ?, ?, ?)").bind(key, parsed.width, parsed.height, now).run();
  } catch (_e) { /* table may not exist on a stale deploy */ }
  return parsed;
};

export const readImageHead = async (env, key) => {
  try {
    if (/^https?:\/\//i.test(key)) {
      const res = await fetch(key, { headers: { Range: "bytes=0-65535", "User-Agent": "Lot-ly/1.0" } });
      if (!res.ok && res.status !== 206) return null;
      const buf = new Uint8Array(await res.arrayBuffer());
      return buf.byteLength > 65536 ? buf.subarray(0, 65536) : buf;
    }
    let obj = null;
    try { obj = await env.IMAGES.get(key, { range: { offset: 0, length: 65536 } }); } catch (_e) { obj = null; }
    if (!obj) obj = await env.IMAGES.get(key);
    if (!obj) return null;
    const buf = new Uint8Array(await obj.arrayBuffer());
    return buf.byteLength > 65536 ? buf.subarray(0, 65536) : buf;
  } catch (_e) {
    return null;
  }
};

const firstOfKeys = (raw) => String(raw == null ? "" : raw).split(",").map((s) => s.trim()).filter(Boolean);

/** Probe image_meta and the object store, then fall back to a client-supplied hint. Never clears existing lot dims. */
export const syncLotImageDims = async (env, lotId, keysStr, now, hint) => {
  const keys = firstOfKeys(keysStr);
  let first = null;
  for (const key of keys) {
    let row = null;
    try { row = parseImageDims(await env.DB.prepare("SELECT width, height FROM image_meta WHERE key = ?").bind(key).first()); } catch (_e) { row = null; }
    if (!row) {
      const head = await readImageHead(env, key);
      const dim = head && imageSize(head);
      if (dim) {
        await recordImageMeta(env, key, dim, now);
        row = dim;
      }
    }
    if (row && !first) first = row;
  }
  if (!first) first = parseImageDims(hint);
  if (!first) return null;
  try {
    await env.DB.prepare("UPDATE lots SET image_width = ?, image_height = ? WHERE id = ?").bind(first.width, first.height, lotId).run();
  } catch (_e) {}
  return first;
};
