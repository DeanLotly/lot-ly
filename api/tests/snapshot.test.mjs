import test from "node:test";
import assert from "node:assert/strict";
import { servePublic, snapshotKey, isD1Failure, _resetSnapshotMemory } from "../src/snapshot.js";

const fakeR2 = () => {
  const m = new Map();
  return {
    m,
    async put(key, body, opts) { m.set(key, { body: String(body), customMetadata: opts && opts.customMetadata }); },
    async get(key) { const v = m.get(key); return v ? { text: async () => v.body, customMetadata: v.customMetadata } : null; },
  };
};
const ctx = () => { const p = []; return { waitUntil: (x) => p.push(x), done: () => Promise.all(p) }; };
const okRes = (obj) => Response.json(obj, { status: 200 });
const url = new URL("https://x.test/api/lots?limit=20&q=mat");

test("snapshotKey ignores query order and cache busters", () => {
  const a = snapshotKey(new URL("https://x.test/api/lots?b=2&a=1&_=99"));
  const b = snapshotKey(new URL("https://x.test/api/lots?a=1&b=2"));
  assert.equal(a, b);
  assert.notEqual(a, snapshotKey(new URL("https://x.test/api/lots?a=1&b=3")));
});

test("isD1Failure recognises the free-tier read cap and ignores plain errors", () => {
  assert.equal(isD1Failure(new Error("D1_ERROR: Your account has exceeded D1's free tier daily row read limit")), true);
  assert.equal(isD1Failure(new Error("Bad filter")), false);
});

test("anonymous reads are reused from memory without calling produce again", async () => {
  _resetSnapshotMemory();
  let calls = 0;
  const env = { IMAGES: fakeR2() };
  const run = () => servePublic({ env, ctx: ctx(), url, ttl: 20, produce: async () => { calls++; return okRes({ lots: [1] }); }, now: 1_000_000 });
  await (await run()).json();
  const second = await run();
  assert.equal(calls, 1);
  assert.equal(second.headers.get("X-Lotly-Cache"), "mem");
});

test("a D1 failure serves the last good snapshot with a stale marker", async () => {
  _resetSnapshotMemory();
  const env = { IMAGES: fakeR2() };
  const c = ctx();
  await servePublic({ env, ctx: c, url, ttl: 20, produce: async () => okRes({ lots: [{ id: "a" }], total: 1 }), now: 2_000_000 });
  await c.done();
  assert.equal(env.IMAGES.m.size, 1);
  _resetSnapshotMemory(); // simulate a cold isolate: only R2 remains
  const res = await servePublic({ env, ctx: ctx(), url, ttl: 20, produce: async () => { throw new Error("D1_ERROR: exceeded D1's free tier daily row read limit"); }, now: 9_000_000 });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("X-Lotly-Stale"), "1");
  const body = await res.json();
  assert.equal(body.stale, true);
  assert.equal(body.lots[0].id, "a");
});

test("a 500 from the handler also falls back to the snapshot", async () => {
  _resetSnapshotMemory();
  const env = { IMAGES: fakeR2() };
  const c = ctx();
  await servePublic({ env, ctx: c, url, ttl: 0, produce: async () => okRes({ ok: true }), now: 3_000_000 });
  await c.done();
  const res = await servePublic({ env, ctx: ctx(), url, ttl: 0, produce: async () => Response.json({ error: "x" }, { status: 500 }), now: 3_100_000 });
  assert.equal(res.headers.get("X-Lotly-Stale"), "1");
});

test("no snapshot yet: a D1 failure becomes a friendly 503, other errors propagate", async () => {
  _resetSnapshotMemory();
  const env = { IMAGES: fakeR2() };
  const res = await servePublic({ env, ctx: ctx(), url, ttl: 20, produce: async () => { throw new Error("D1_ERROR: exceeded"); }, now: 4_000_000 });
  assert.equal(res.status, 503);
  await assert.rejects(servePublic({ env, ctx: ctx(), url, ttl: 20, produce: async () => { throw new Error("boom"); }, now: 4_000_001 }), /boom/);
});

test("authenticated or private requests are never memoised or snapshotted", async () => {
  _resetSnapshotMemory();
  const env = { IMAGES: fakeR2() };
  const c = ctx();
  await servePublic({ env, ctx: c, url, ttl: 20, anon: false, produce: async () => okRes({ me: "private" }), now: 5_000_000 });
  await servePublic({ env, ctx: c, url, ttl: 20, cacheable: false, produce: async () => okRes({ f: 1 }), now: 5_000_001 });
  await c.done();
  assert.equal(env.IMAGES.m.size, 0);
});

test("?fresh bypasses the in-isolate reuse but still refreshes it", async () => {
  _resetSnapshotMemory();
  const env = { IMAGES: fakeR2() };
  let n = 0;
  const base = new URL("https://x.test/api/lots/abc");
  const withFresh = new URL("https://x.test/api/lots/abc?fresh=1");
  assert.equal(snapshotKey(base), snapshotKey(withFresh));
  const produce = async () => okRes({ n: ++n });
  await servePublic({ env, ctx: ctx(), url: base, ttl: 20, produce, now: 6_000_000 });
  const hit = await servePublic({ env, ctx: ctx(), url: base, ttl: 20, produce, now: 6_001_000 });
  assert.equal((await hit.json()).n, 1);
  const fresh = await servePublic({ env, ctx: ctx(), url: withFresh, ttl: 20, bypass: true, produce, now: 6_002_000 });
  assert.equal((await fresh.json()).n, 2);
  const again = await servePublic({ env, ctx: ctx(), url: base, ttl: 20, produce, now: 6_003_000 });
  assert.equal((await again.json()).n, 2);
});
