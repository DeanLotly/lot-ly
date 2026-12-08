import test from "node:test";
import assert from "node:assert/strict";
import { isSmallPhoto, smallPhotoCount, smallPhotoText, MIN_PHOTO_PX } from "../frontend/src/photo-size74.js";

test("a photo is small when either side is under 500 pixels; unknown sizes are never flagged", () => {
  assert.equal(MIN_PHOTO_PX, 500);
  assert.equal(isSmallPhoto(499, 800), true);
  assert.equal(isSmallPhoto(800, 499), true);
  assert.equal(isSmallPhoto(100, 100), true);
  assert.equal(isSmallPhoto(500, 500), false);
  assert.equal(isSmallPhoto(1200, 900), false);
  assert.equal(isSmallPhoto(undefined, undefined), false);
  assert.equal(isSmallPhoto(0, 0), false);
  assert.equal(isSmallPhoto("x", 10), false);
});

test("counting and wording", () => {
  const photos = [{ width: 300, height: 300 }, { width: 900, height: 900 }, {}, { width: 200, height: 1000 }, null];
  assert.equal(smallPhotoCount(photos), 2);
  assert.equal(smallPhotoCount([]), 0);
  assert.equal(smallPhotoCount(undefined), 0);
  assert.match(smallPhotoText(1), /This photo is small/);
  assert.match(smallPhotoText(3), /3 of these photos are small/);
  assert.match(smallPhotoText(1), /January 31, 2027/);
  assert.doesNotMatch(smallPhotoText(1) + smallPhotoText(2), /stall|aisle/i);
});
