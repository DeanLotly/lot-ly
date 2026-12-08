// "Who it's for" (gender and age group) on listings: validation, saving, and what the product feeds say.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import { normalizeGender, normalizeAgeGroup, whoForError, saveWhoFor } from "../src/who-for.js";
import { mapFeedItem, feedGenderOf, feedAgeOf } from "../src/product-feeds.js";

const base = {
  id: "lot-9", seller_id: "s1", title: "Blue denim jacket", description: "Warm denim jacket.", brand: "Levi's", category: "fashion",
  condition: "good", size: "M", color: "Blue", listing_type: "fixed", current_bid: 3000, effective_price_cents: 3000, status: "active",
  image_keys: "a.jpg", shipping_type: "flat", shipping_cents: 500, review_state: null, seller_name: "Mira", seller_username: "mira",
  seller_is_demo: 0, seller_is_qa: 0,
};

test("normalize accepts the form values and a few plain synonyms, blank stays blank, nonsense is refused", () => {
  assert.equal(normalizeGender("women"), "women");
  assert.equal(normalizeGender(" Men "), "men");
  assert.equal(normalizeGender("UNISEX"), "unisex");
  assert.equal(normalizeGender("female"), "women");
  assert.equal(normalizeGender(""), "");
  assert.equal(normalizeGender(null), "");
  assert.equal(normalizeGender("robots"), null);
  assert.equal(normalizeAgeGroup("kids"), "kids");
  assert.equal(normalizeAgeGroup("Adult"), "adult");
  assert.equal(normalizeAgeGroup("toddler"), "baby");
  assert.equal(normalizeAgeGroup(""), "");
  assert.equal(normalizeAgeGroup("seniors"), null);
});

test("whoForError only complains about fields that are present", () => {
  assert.equal(whoForError({}), null);
  assert.equal(whoForError({ gender: "women", age_group: "kids" }), null);
  assert.equal(whoForError({ gender: "" }), null);
  assert.match(whoForError({ gender: "x" }), /women, men or unisex/);
  assert.match(whoForError({ age_group: "x" }), /adult, kids or baby/);
});

test("saveWhoFor writes what is present, clears on blank, and leaves the other field alone", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE lots (id TEXT PRIMARY KEY, gender TEXT, age_group TEXT)");
  db.prepare("INSERT INTO lots (id) VALUES ('a')").run();
  const env = { DB: makeD1(db) };
  await saveWhoFor(env, "a", { gender: "men", age_group: "kids" });
  assert.deepEqual({ ...db.prepare("SELECT gender, age_group FROM lots WHERE id='a'").get() }, { gender: "men", age_group: "kids" });
  await saveWhoFor(env, "a", { gender: "" });
  assert.deepEqual({ ...db.prepare("SELECT gender, age_group FROM lots WHERE id='a'").get() }, { gender: null, age_group: "kids" });
  await saveWhoFor(env, "a", {});
  assert.equal(db.prepare("SELECT age_group FROM lots WHERE id='a'").get().age_group, "kids");
  await saveWhoFor({ DB: makeD1(new DatabaseSync(":memory:")) }, "a", { gender: "men" }); // no such table/column: quiet
});

test("feed words: the seller's pick maps to Google/Pinterest/Meta values", () => {
  assert.equal(feedGenderOf("women"), "female");
  assert.equal(feedGenderOf("men"), "male");
  assert.equal(feedGenderOf("unisex"), "unisex");
  assert.equal(feedGenderOf(null), "");
  assert.equal(feedAgeOf("adult", "x"), "adult");
  assert.equal(feedAgeOf("kids", "x"), "kids");
  assert.equal(feedAgeOf("baby", "Cute romper"), "infant");
  assert.equal(feedAgeOf("baby", "Newborn sleeper"), "newborn");
  assert.equal(feedAgeOf("baby", "Toddler boots"), "toddler");
  assert.equal(feedAgeOf("", "x"), "");
});

test("a stored choice wins over the title; no choice falls back to guessing from the title", () => {
  let it = mapFeedItem({ ...base, gender: "women", age_group: "adult" });
  assert.equal(it.gender, "female");
  assert.equal(it.age_group, "adult");
  it = mapFeedItem({ ...base, title: "Men's denim jacket", gender: "women", age_group: "kids" });
  assert.equal(it.gender, "female", "the seller's pick beats the title");
  assert.equal(it.age_group, "kids");
  it = mapFeedItem({ ...base, title: "Men's denim jacket" });
  assert.equal(it.gender, "male", "guessed from the title");
  assert.equal(it.age_group, "adult");
  it = mapFeedItem({ ...base, title: "Men's denim jacket", gender: null, age_group: null });
  assert.equal(it.gender, "male");
  it = mapFeedItem({ ...base });
  assert.equal(it.gender, "", "nothing to go on");
  it = mapFeedItem({ ...base, gender: "unisex" });
  assert.equal(it.gender, "unisex");
  assert.equal(it.age_group, "", "only the gender was picked");
  it = mapFeedItem({ ...base, gender: "men", age_group: "baby", title: "Baby boy romper" });
  assert.equal(it.age_group, "infant");
  it = mapFeedItem({ ...base, category: "home", gender: "women" });
  assert.equal(it.gender, "female", "a pick is sent even outside clothing");
});

test("the other feed formats carry the stored values", async () => {
  const { csvFeed, googleFeedXml } = await import("../src/product-feeds.js");
  const items = [mapFeedItem({ ...base, gender: "men", age_group: "kids" })];
  const xml = googleFeedXml(items);
  assert.match(xml, /<g:gender>male<\/g:gender>/);
  assert.match(xml, /<g:age_group>kids<\/g:age_group>/);
  const csv = csvFeed(items, "pinterest");
  assert.match(csv, /male/);
  assert.match(csv, /kids/);
});
