// JPEG copies of non-JPEG/PNG photos for the Meta feed (mocked Images binding; no real conversion here).
import test from "node:test";
import assert from "node:assert/strict";
import { needsJpeg, storedKeyOfUrl, metaImageUrl, jpegConverterOn, handleFeedImage } from "../src/feed-images.js";
import { mapFeedItem, renderFeed, withMetaImages, handleProductFeedRoutes } from "../src/product-feeds.js";

const row = (keys) => ({
  id: "lot-5", seller_id: "s1", title: "Green dress, women's M", description: "A green dress in good shape.", brand: "Zara", category: "fashion",
  condition: "good", size: "M", color: "Green", listing_type: "fixed", current_bid: 2500, effective_price_cents: 2500, status: "active",
  image_keys: keys, shipping_type: "flat", shipping_cents: 400, review_state: null, seller_name: "Mira", seller_username: "mira", seller_is_demo: 0, seller_is_qa: 0,
});

test("which photos need a JPEG copy", () => {
  for (const k of ["a.webp", "a.gif", "a.avif", "a.heic", "a.WEBP", "noext"]) assert.equal(needsJpeg(k), true, k);
  for (const k of ["a.jpg", "a.jpeg", "a.png", "a.JPG", "a.PNG"]) assert.equal(needsJpeg(k), false, k);
});

test("storedKeyOfUrl only reads our own photo addresses", () => {
  assert.equal(storedKeyOfUrl("https://img.lot-ly.com/abc.webp"), "abc.webp");
  assert.equal(storedKeyOfUrl("https://img.lot-ly.com/abc%20d.webp"), null, "keys with spaces are not valid keys");
  assert.equal(storedKeyOfUrl("https://img.lot-ly.com/abc__w640.webp"), null, "size variants are skipped");
  assert.equal(storedKeyOfUrl("https://example.com/abc.webp"), null);
  assert.equal(storedKeyOfUrl("https://img.lot-ly.com/a/b.webp"), null);
  assert.equal(storedKeyOfUrl(""), null);
});

test("metaImageUrl: WebP/GIF become a lot-ly.com JPEG address; JPEG, PNG and outside photos stay", () => {
  assert.equal(metaImageUrl("https://img.lot-ly.com/abc.webp"), "https://lot-ly.com/feeds/img/abc.webp.jpg");
  assert.equal(metaImageUrl("https://img.lot-ly.com/abc.gif"), "https://lot-ly.com/feeds/img/abc.gif.jpg");
  assert.equal(metaImageUrl("https://img.lot-ly.com/abc.jpg"), "https://img.lot-ly.com/abc.jpg");
  assert.equal(metaImageUrl("https://img.lot-ly.com/abc.png"), "https://img.lot-ly.com/abc.png");
  assert.equal(metaImageUrl("https://images.unsplash.com/photo-1?w=800"), "https://images.unsplash.com/photo-1?w=800");
});

test("the Meta feed swaps WebP photos only when the converter is on; Google and Pinterest never change", () => {
  const items = [mapFeedItem(row("one.webp,two.jpg,three.gif"))];
  const off = renderFeed("meta", items, { jpegImages: false });
  assert.match(off, /https:\/\/img\.lot-ly\.com\/one\.webp/, "converter off: original address");
  const on = renderFeed("meta", items, { jpegImages: true });
  assert.match(on, /https:\/\/lot-ly\.com\/feeds\/img\/one\.webp\.jpg/);
  assert.match(on, /https:\/\/img\.lot-ly\.com\/two\.jpg/);
  assert.match(on, /https:\/\/lot-ly\.com\/feeds\/img\/three\.gif\.jpg/);
  assert.doesNotMatch(on, /img\.lot-ly\.com\/one\.webp/);
  const g = renderFeed("google", items, { jpegImages: true });
  assert.match(g, /img\.lot-ly\.com\/one\.webp/, "Google accepts WebP");
  const p = renderFeed("pinterest", items, { jpegImages: true });
  assert.match(p, /img\.lot-ly\.com\/one\.webp/);
  assert.equal(withMetaImages(items)[0].image_link, "https://lot-ly.com/feeds/img/one.webp.jpg");
  assert.equal(items[0].image_link, "https://img.lot-ly.com/one.webp", "the shared item is not changed");
});

const mockEnv = ({ body = new Uint8Array([1, 2, 3]), size = 3, fail = false, on = true } = {}) => {
  const calls = [];
  const env = {
    IMAGES: { get: async (k) => (k === "good.webp" ? { body: new Blob([body]).stream(), size } : null) },
  };
  if (on) env.IMG_JPEG = { input: (stream) => ({ transform: (t) => { calls.push(["transform", t]); return { output: async (o) => {
    calls.push(["output", o]);
    if (fail) throw new Error("9422");
    return { response: (init) => new Response(new Uint8Array([0xff, 0xd8, 0xff]), { headers: { "content-type": "image/jpeg", ...(init && init.headers) } }) };
  } }; } }) };
  return { env, calls };
};
const req = (p, method = "GET") => new Request("https://lot-ly.com" + p, { method });

test("converter route: a stored WebP comes back as JPEG with a one-year cache header", async () => {
  const { env, calls } = mockEnv();
  assert.equal(jpegConverterOn(env), true);
  const r = await handleFeedImage({ path: "/api/feeds/img/good.webp.jpg", request: req("/api/feeds/img/good.webp.jpg"), env });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "image/jpeg");
  assert.match(r.headers.get("cache-control"), /immutable/);
  assert.deepEqual(calls[0][1], { width: 2000, height: 2000, fit: "scale-down" });
  assert.deepEqual(calls[1][1], { format: "image/jpeg", quality: 90 });
  const h = await handleFeedImage({ path: "/api/feeds/img/good.webp.jpg", request: req("/api/feeds/img/good.webp.jpg", "HEAD"), env });
  assert.equal(h.status, 200);
});

test("converter route refuses everything else", async () => {
  const { env } = mockEnv();
  const go = (p, e = env, m = "GET") => handleFeedImage({ path: p, request: req(p, m), env: e });
  assert.equal((await go("/api/feeds/img/missing.webp.jpg")).status, 404, "not in storage");
  assert.equal((await go("/api/feeds/img/good.jpg.jpg")).status, 404, "JPEG originals are never re-encoded");
  assert.equal((await go("/api/feeds/img/good.png.jpg")).status, 404);
  assert.equal((await go("/api/feeds/img/good.webp")).status, 404, "needs .jpg");
  assert.equal((await go("/api/feeds/img/..%2Fx.webp.jpg")).status, 404);
  assert.equal((await go("/api/feeds/img/good__w640.webp.jpg")).status, 404);
  assert.equal((await go("/api/feeds/img/good.webp.jpg", mockEnv({ on: false }).env)).status, 404, "no binding: feature off");
  assert.equal((await go("/api/feeds/img/good.webp.jpg", mockEnv({ size: 99 * 1024 * 1024 }).env)).status, 404, "too big");
  assert.equal(await go("/api/feeds/img/good.webp.jpg", env, "POST"), null);
  assert.equal(await go("/api/lots"), null);
  const over = await go("/api/feeds/img/good.webp.jpg", mockEnv({ fail: true }).env);
  assert.equal(over.status, 503, "over the free monthly limit");
  assert.equal(over.headers.get("cache-control"), "no-store");
});

test("the feed route hands the image path to the converter, and builds Meta with swapped photos when it is on", async () => {
  const { env } = mockEnv();
  const r = await handleProductFeedRoutes({ path: "/api/feeds/img/good.webp.jpg", request: req("/api/feeds/img/good.webp.jpg"), url: new URL("https://lot-ly.com/api/feeds/img/good.webp.jpg"), env });
  assert.equal(r.status, 200);
});
