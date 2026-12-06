import test from "node:test";
import assert from "node:assert/strict";
import { becauseYouTitle, pickBecauseSeed, shortFavoriteTitle } from "../../shared/home-personal.js";
import { sameSavedFilters, matchingSavedSearch, normalizeSavedFilters } from "../../shared/saved-search.js";

test("short favorite titles stay short and keep whole words", () => {
  assert.equal(shortFavoriteTitle("Blue lamp"), "Blue lamp");
  assert.equal(shortFavoriteTitle(""), "a favorite");
  assert.equal(shortFavoriteTitle("   "), "a favorite");
  const long = "Loose interlocking building bricks, mixed colors, in a large storage bin";
  const short = shortFavoriteTitle(long);
  assert.ok(short.endsWith("…"));
  assert.ok(short.length <= 37);
  assert.equal(short.includes("bin"), false);
});

test("the Because you favorited line uses the shortened title", () => {
  assert.equal(becauseYouTitle({ title: "Blue lamp" }), "Because you favorited Blue lamp");
  assert.equal(becauseYouTitle({}), "Because you favorited a favorite");
});

test("the seed is the most recent favorite with a category or brand", () => {
  assert.equal(pickBecauseSeed([]), null);
  assert.equal(pickBecauseSeed([{ id: "a", title: "X" }]).id, "a");
  const seed = pickBecauseSeed([
    { id: "a", title: "Odd one" },
    { id: "b", title: "Lamp", category: "home" },
    { id: "c", title: "Nike tee", brand: "Nike" },
  ]);
  assert.equal(seed.id, "b");
});

test("saved-search filters match even when empty fields and All are present", () => {
  const a = { q: "lamp", category: "home", sort: "newest", type: "" };
  const b = { q: "lamp", category: "home" };
  assert.equal(sameSavedFilters(a, b), true);
  assert.equal(sameSavedFilters({ q: "lamp" }, { q: "Lamp" }), false);
  assert.equal(sameSavedFilters({ q: "lamp", category: "All" }, { q: "lamp" }), true);
  assert.equal(sameSavedFilters({ q: "lamp", color: "blue" }, { q: "lamp" }), false);
  assert.deepEqual(normalizeSavedFilters({ q: " lamp ", category: "All", sort: "price" }), { q: "lamp" });
});

test("matchingSavedSearch finds the stored row", () => {
  const searches = [
    { id: "1", name: "Mugs", filters: { q: "mug" } },
    { id: "2", name: "Lamps", filters: { q: "lamp", category: "home" } },
  ];
  assert.equal(matchingSavedSearch({ q: "lamp", category: "home", sort: "newest" }, searches).id, "2");
  assert.equal(matchingSavedSearch({ q: "chair" }, searches), null);
});
