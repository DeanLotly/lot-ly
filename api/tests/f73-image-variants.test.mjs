import test from "node:test";
import assert from "node:assert/strict";
import { checkVariant, VARIANT_MAX_BYTES } from "../src/image-variants.js";
import { bodyTooLarge } from "../src/abuse.js";
import { classify, VARIANTS_BODY_CAP } from "../../src/guard.js";

// Minimal WebP (VP8X) header with the given canvas size.
const webp = (w, h, pad = 64) => {
  const b = new Uint8Array(30 + pad);
  b.set([0x52, 0x49, 0x46, 0x46], 0); b.set([0x57, 0x45, 0x42, 0x50], 8); b.set([0x56, 0x50, 0x38, 0x58], 12);
  const put24 = (v, i) => { b[i] = v & 255; b[i + 1] = (v >> 8) & 255; b[i + 2] = (v >> 16) & 255; };
  put24(w - 1, 24); put24(h - 1, 27);
  return b;
};
// Minimal AVIF: ftyp box + ispe box.
const avif = (w, h, pad = 64) => {
  const b = new Uint8Array(48 + pad);
  b.set([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66], 0);
  b.set([0, 0, 0, 20, 0x69, 0x73, 0x70, 0x65], 24); // size + "ispe", then 4 bytes version/flags
  const put32 = (v, i) => { b[i] = (v >>> 24) & 255; b[i + 1] = (v >> 16) & 255; b[i + 2] = (v >> 8) & 255; b[i + 3] = v & 255; };
  put32(w, 36); put32(h, 40);
  return b;
};
const png = () => { const b = new Uint8Array(64); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); return b; };

test("variant check accepts a real WebP/AVIF of the labelled width", () => {
  assert.equal(checkVariant(webp(320, 240), "webp", 320).ok, true);
  assert.equal(checkVariant(avif(640, 480), "avif", 640).ok, true);
  assert.equal(checkVariant(webp(1280, 1700), "webp", 1280).ok, true, "portrait");
});

test("variant check rejects wrong format, wrong width, oversize and junk", () => {
  assert.equal(checkVariant(png(), "avif", 320).reason, "type", "a PNG labelled AVIF (browsers that cannot encode AVIF)");
  assert.equal(checkVariant(webp(320, 240), "avif", 320).reason, "type");
  assert.equal(checkVariant(webp(1280, 900), "webp", 320).reason, "too_wide");
  assert.equal(checkVariant(webp(320, 240), "webp", 500).reason, "width", "not one of the variant widths");
  const big = webp(320, 240, VARIANT_MAX_BYTES);
  assert.equal(checkVariant(big, "webp", 320).reason, "large");
  assert.equal(checkVariant(new Uint8Array(10), "webp", 320).ok, false);
});

test("the body caps: variants get 6 MB, other writes stay at 128 KB, uploads at 9 MB", () => {
  const req = (n) => new Request("https://lot-ly.com/x", { method: "POST", headers: { "content-length": String(n) }, body: "x" });
  assert.equal(bodyTooLarge(req(3 * 1024 * 1024), "/api/image-variants"), false);
  assert.equal(bodyTooLarge(req(7 * 1024 * 1024), "/api/image-variants"), true);
  assert.equal(bodyTooLarge(req(200 * 1024), "/api/messages"), true);
  assert.equal(classify("POST", "/api/image-variants").cap, VARIANTS_BODY_CAP);
  assert.equal(classify("POST", "/api/image-variants").cls, "RL_UPLOAD");
  assert.equal(classify("POST", "/api/messages").cap, 128 * 1024);
});
