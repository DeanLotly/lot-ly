import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { makeD1 } from "./helpers/d1-shim.mjs";
import { imageSize } from "../src/auth.js";
import { parseImageDims, recordImageMeta, syncLotImageDims } from "../src/image-dims.js";
import { makePng } from "../../e2e/lib/png.mjs";

const NOW = 1_800_000_000;

const setup = () => {
  const raw = new DatabaseSync(":memory:");
  raw.exec(`
    CREATE TABLE image_meta (key TEXT PRIMARY KEY, width INTEGER NOT NULL, height INTEGER NOT NULL, created_at INTEGER);
    CREATE TABLE lots (id TEXT PRIMARY KEY, image_keys TEXT, image_width INTEGER, image_height INTEGER);
  `);
  const store = new Map();
  const IMAGES = {
    async get(key) {
      const buf = store.get(key);
      if (!buf) return null;
      return { arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
    },
    async put(key, buf) { store.set(key, buf instanceof Uint8Array ? buf : new Uint8Array(buf)); },
  };
  return { raw, env: { DB: makeD1(raw), IMAGES }, store };
};

test("parseImageDims accepts width/height or image_width/image_height and rejects junk", () => {
  assert.deepEqual(parseImageDims({ width: 240, height: 180 }), { width: 240, height: 180 });
  assert.deepEqual(parseImageDims({ image_width: "800", image_height: "600" }), { width: 800, height: 600 });
  assert.equal(parseImageDims({ width: 0, height: 10 }), null);
  assert.equal(parseImageDims({ width: 100, height: 99999 }), null);
  assert.equal(parseImageDims({ width: "nope", height: 10 }), null);
  assert.equal(parseImageDims(null), null);
  assert.equal(parseImageDims("800x600"), null);
});

test("imageSize reads the e2e 240x180 PNG header", () => {
  const png = makePng(240, 180, [10, 20, 30]);
  assert.deepEqual(imageSize(png), { width: 240, height: 180 });
});

test("upload-style recordImageMeta plus create-time sync stores lot dims without a backfill", async () => {
  const { raw, env, store } = setup();
  const key = "qa-240.png";
  const png = makePng(240, 180);
  store.set(key, png);
  const dim = imageSize(png);
  await recordImageMeta(env, key, dim, NOW);
  raw.prepare("INSERT INTO lots (id, image_keys) VALUES (?, ?)").run("lot-1", key);
  const out = await syncLotImageDims(env, "lot-1", key, NOW);
  assert.deepEqual(out, { width: 240, height: 180 });
  const row = raw.prepare("SELECT image_width, image_height FROM lots WHERE id = 'lot-1'").get();
  assert.equal(row.image_width, 240);
  assert.equal(row.image_height, 180);
  const meta = raw.prepare("SELECT width, height FROM image_meta WHERE key = ?").get(key);
  assert.equal(meta.width, 240);
});

test("sync falls back to a client hint when image_meta and the object store miss, and never clears existing dims", async () => {
  const { raw, env } = setup();
  raw.prepare("INSERT INTO lots (id, image_keys, image_width, image_height) VALUES ('lot-2', 'missing.png', 800, 600)").run();
  const missed = await syncLotImageDims(env, "lot-2", "missing.png", NOW);
  assert.equal(missed, null);
  const kept = raw.prepare("SELECT image_width, image_height FROM lots WHERE id = 'lot-2'").get();
  assert.equal(kept.image_width, 800);
  assert.equal(kept.image_height, 600);

  raw.prepare("INSERT INTO lots (id, image_keys) VALUES ('lot-3', 'also-missing.png')").run();
  const hinted = await syncLotImageDims(env, "lot-3", "also-missing.png", NOW, { image_width: 1024, image_height: 768 });
  assert.deepEqual(hinted, { width: 1024, height: 768 });
  const row = raw.prepare("SELECT image_width, image_height FROM lots WHERE id = 'lot-3'").get();
  assert.equal(row.image_width, 1024);
  assert.equal(row.image_height, 768);
});

test("sync probes the object store when image_meta is empty", async () => {
  const { raw, env, store } = setup();
  const key = "probed.png";
  store.set(key, makePng(320, 240));
  raw.prepare("INSERT INTO lots (id, image_keys) VALUES ('lot-4', ?)").run(key);
  const out = await syncLotImageDims(env, "lot-4", key, NOW);
  assert.deepEqual(out, { width: 320, height: 240 });
  assert.equal(raw.prepare("SELECT width FROM image_meta WHERE key = ?").get(key).width, 320);
});

test("listing create in the API writes image_width on INSERT and syncs with the request body as a hint", () => {
  const src = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  assert.match(src, /parseImageDims, recordImageMeta, syncLotImageDims/);
  assert.match(src, /image_keys, image_alts, image_width, image_height, min_offer_cents/);
  assert.match(src, /createDims && createDims\.width, createDims && createDims\.height/);
  assert.match(src, /syncLotImageDims\(env, id, imgs\.keys, now, body\)/);
  assert.match(src, /if \(dim\) await recordImageMeta\(env, key, dim, now\)/);
});
