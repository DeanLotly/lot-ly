// Site Worker side of the Meta JPEG photo copies: path rules, edge cache, negative cache, nothing else gets converted.
import test from "node:test";
import assert from "node:assert/strict";
import worker, { parseFeedImageRequest } from "../src/index.js";

test("only non-JPEG/PNG stored photo names are accepted", () => {
  assert.deepEqual(parseFeedImageRequest("/feeds/img/0a1b2c3d-1111-2222-3333-444455556666.webp.jpg"), { key: "0a1b2c3d-1111-2222-3333-444455556666.webp" });
  assert.deepEqual(parseFeedImageRequest("/feeds/img/abc.gif.jpg"), { key: "abc.gif" });
  assert.equal(parseFeedImageRequest("/feeds/img/abc.jpg.jpg"), null, "JPEG originals are served by img.lot-ly.com");
  assert.equal(parseFeedImageRequest("/feeds/img/abc.png.jpg"), null);
  assert.equal(parseFeedImageRequest("/feeds/img/abc.webp"), null, "must end in .jpg");
  assert.equal(parseFeedImageRequest("/feeds/img/../etc.webp.jpg"), null);
  assert.equal(parseFeedImageRequest("/feeds/img/abc__w640.webp.jpg"), null, "size variants are not converted");
  assert.equal(parseFeedImageRequest("/feeds/img/a/b.webp.jpg"), null);
  assert.equal(parseFeedImageRequest("/feeds/img/.webp.jpg"), null);
  assert.equal(parseFeedImageRequest("/feeds/meta.csv"), null);
});

const makeCaches = () => { const m = new Map(); return { default: { match: async (r) => { const v = m.get(r.url); return v ? v.clone() : undefined; }, put: async (r, res) => { m.set(r.url, res.clone()); } }, size: () => m.size }; };
const ctx = () => { const p = []; return { waitUntil: (x) => p.push(x), done: () => Promise.all(p) }; };
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

test("a miss asks the API once, then the edge cache answers; JPEG bytes and a one-year cache header", async () => {
  globalThis.caches = makeCaches();
  let calls = 0; let seen = "";
  const env = { API: { fetch: async (req) => { calls++; seen = new URL(req.url).pathname; return new Response(JPEG, { headers: { "content-type": "image/jpeg" } }); } } };
  const c = ctx();
  const r1 = await worker.fetch(new Request("https://lot-ly.com/feeds/img/abc123.webp.jpg"), env, c);
  await c.done();
  assert.equal(r1.status, 200);
  assert.equal(r1.headers.get("content-type"), "image/jpeg");
  assert.match(r1.headers.get("cache-control"), /max-age=31536000/);
  assert.equal(seen, "/api/feeds/img/abc123.webp.jpg");
  assert.deepEqual([...new Uint8Array(await r1.arrayBuffer())], [...JPEG]);
  const r2 = await worker.fetch(new Request("https://lot-ly.com/feeds/img/abc123.webp.jpg"), env, ctx());
  assert.equal(r2.status, 200);
  assert.equal(r2.headers.get("X-Lotly-Cache"), "img-hit");
  assert.equal(calls, 1);
});

test("unknown names are remembered for 5 minutes (one lookup), and a failing converter is a 503 that is not cached", async () => {
  globalThis.caches = makeCaches();
  let calls = 0;
  const env = { API: { fetch: async () => { calls++; return new Response("Not found", { status: 404 }); } } };
  const c = ctx();
  const a = await worker.fetch(new Request("https://lot-ly.com/feeds/img/nope.webp.jpg"), env, c);
  await c.done();
  assert.equal(a.status, 404);
  const b = await worker.fetch(new Request("https://lot-ly.com/feeds/img/nope.webp.jpg"), env, ctx());
  assert.equal(b.status, 404);
  assert.equal(calls, 1, "second guess never reached the API");
  let fails = 0;
  const env2 = { API: { fetch: async () => { fails++; return new Response("busy", { status: 503 }); } } };
  const c2 = ctx();
  const d = await worker.fetch(new Request("https://lot-ly.com/feeds/img/over.webp.jpg"), env2, c2);
  await c2.done();
  assert.equal(d.status, 503);
  assert.equal(d.headers.get("cache-control"), "no-store");
  await worker.fetch(new Request("https://lot-ly.com/feeds/img/over.webp.jpg"), env2, ctx());
  assert.equal(fails, 2, "a failure is retried, not remembered");
});

test("an API answer that is not a JPEG is never passed on", async () => {
  globalThis.caches = makeCaches();
  const env = { API: { fetch: async () => new Response("<html>oops</html>", { headers: { "content-type": "text/html" } }) } };
  const r = await worker.fetch(new Request("https://lot-ly.com/feeds/img/x1.webp.jpg"), env, ctx());
  assert.equal(r.status, 503);
});
