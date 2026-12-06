import test from "node:test";
import assert from "node:assert/strict";
import { variantKey, srcSetFor, widthsFor, imageUrl, firstImageKey, isStoredKey } from "../../shared/image-src.js";

test("variant keys keep the original filename and add width plus format", () => {
  assert.equal(variantKey("abc.jpg", 640, "webp"), "abc.jpg__w640.webp");
  assert.equal(firstImageKey("a.jpg, b.jpg", 1), "b.jpg");
  assert.equal(isStoredKey("a.jpg"), true);
  assert.equal(isStoredKey("https://img.lot-ly.com/a.jpg"), false);
});

test("srcset only includes widths that fit the stored photo", () => {
  assert.deepEqual(widthsFor(400), [320, 400]);
  assert.deepEqual(widthsFor(640), [320, 400, 640]);
  assert.deepEqual(widthsFor(0), []);
  assert.deepEqual(widthsFor(240), []);
  const set = srcSetFor("https://img.lot-ly.com", "abc.jpg", "avif", 800);
  assert.equal(set.includes("abc.jpg__w320.avif 320w"), true);
  assert.equal(set.includes("w640.avif 640w"), true);
  assert.equal(set.includes("w960"), false);
  assert.equal(imageUrl("https://img.lot-ly.com", "abc.jpg"), "https://img.lot-ly.com/abc.jpg");
  assert.equal(srcSetFor("https://img.lot-ly.com", "abc.jpg", "avif", 0), "");
  assert.equal(srcSetFor("https://img.lot-ly.com", "tiny.png", "avif", 240), "");
});
