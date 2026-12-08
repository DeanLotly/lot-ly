// JPEG copies of photos for the Meta catalog feed. Meta does not accept WebP (or GIF/AVIF), and a seller can upload
// those, so for such photos the Meta feed points at https://lot-ly.com/feeds/img/<key>.jpg, which this module makes.
//
// How it is made: the Cloudflare Images binding (IMG_JPEG) re-encodes the stored original as JPEG. That is the Free
// Images plan: 5,000 unique transformations a month, never billed; past that a new conversion fails and the site
// Worker keeps serving the ones it already cached. Zone-level Image Resizing (cdn-cgi/image, cf.image) is switched off for
// lot-ly.com and cannot be switched on with the API token, so the binding is the free route that needs no dashboard step.
// With no binding (IMG_JPEG) nothing here is active and the feed keeps the original photo URLs.
import { validImageKey } from "./abuse.js";
const SITE_ORIGIN = "https://lot-ly.com";

export const FEED_IMG_API_PREFIX = "/api/feeds/img/";
export const FEED_IMG_SITE_PREFIX = "/feeds/img/";
export const MAX_SOURCE_BYTES = 12 * 1024 * 1024;
const MAX_EDGE = 2000; // larger than any listing photo needs; Meta wants at least 500

/** Meta takes JPEG and PNG. Everything else needs a JPEG copy. */
export const needsJpeg = (key) => !/\.(jpe?g|png)$/i.test(String(key || ""));

/** The stored-photo key behind an img.lot-ly.com URL, or null for any other URL. */
export const storedKeyOfUrl = (url) => {
  const m = String(url || "").match(/^https:\/\/img\.lot-ly\.com\/([^/?#]+)$/);
  if (!m) return null;
  let key = "";
  try { key = decodeURIComponent(m[1]); } catch (_e) { return null; }
  return validImageKey(key) && !key.includes("__w") ? key : null;
};

/** The URL the Meta feed should carry for a photo URL: unchanged for JPEG/PNG and outside photos. */
export const metaImageUrl = (url, { origin = SITE_ORIGIN } = {}) => {
  const key = storedKeyOfUrl(url);
  return key && needsJpeg(key) ? `${origin}${FEED_IMG_SITE_PREFIX}${encodeURIComponent(key)}.jpg` : url;
};

/** Is the converter switched on (the IMG_JPEG Images binding exists)? */
export const jpegConverterOn = (env) => !!(env && env.IMG_JPEG && typeof env.IMG_JPEG.input === "function");

const plain = (status, body = "Not found") => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": status === 404 ? "public, max-age=300" : "no-store" } });

/** GET /api/feeds/img/<key>.jpg: the stored photo as a JPEG. Null when the path is not this route. */
export async function handleFeedImage({ path, request, env }) {
  if (!path.startsWith(FEED_IMG_API_PREFIX) || (request.method !== "GET" && request.method !== "HEAD")) return null;
  const m = path.slice(FEED_IMG_API_PREFIX.length).match(/^([A-Za-z0-9][A-Za-z0-9._-]{0,120})\.jpg$/);
  if (!m) return plain(404);
  const key = m[1];
  // Only photos that were not JPEG/PNG to begin with (so this can never be used to re-encode every image), and only real keys.
  if (!validImageKey(key) || key.includes("__w") || !needsJpeg(key) || !jpegConverterOn(env)) return plain(404);
  const obj = await env.IMAGES.get(key);
  if (!obj || !obj.body) return plain(404);
  if (Number(obj.size) > MAX_SOURCE_BYTES) return plain(404);
  try {
    const out = await env.IMG_JPEG.input(obj.body).transform({ width: MAX_EDGE, height: MAX_EDGE, fit: "scale-down" }).output({ format: "image/jpeg", quality: 90 });
    return out.response({ headers: { "cache-control": "public, max-age=31536000, immutable", "x-robots-tag": "noindex" } });
  } catch (_e) {
    // Over the free monthly limit, or a file the converter cannot read: say so plainly; the caller keeps what it has cached.
    return plain(503, "Could not make a JPEG copy of this photo right now.");
  }
}
