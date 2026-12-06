import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { attachSellerFollow, shapeShopSoldItem, SHOP_SOLD_WHERE, SHOP_SOLD_ORDER } from "../src/shop-sold.js";
import { qaHideSql, withQaView } from "../src/qa-hide.js";

test("attachSellerFollow adds the public follower count and whether this viewer follows the seller", () => {
  const lot = attachSellerFollow({ id: "l1", title: "Lamp" }, { follower_count: 3, following: true });
  assert.equal(lot.id, "l1");
  assert.equal(lot.seller_follower_count, 3);
  assert.equal(lot.seller_following, true);
  const empty = attachSellerFollow({ id: "l1" }, {});
  assert.equal(empty.seller_follower_count, 0);
  assert.equal(empty.seller_following, false);
  assert.equal(attachSellerFollow(null, { follower_count: 2 }), null);
});

test("shapeShopSoldItem keeps photo, title, sold price and date, and is not buyable", () => {
  const row = shapeShopSoldItem({
    id: "l1",
    seller_id: "s1",
    seller_name: "Ada",
    seller_username: "ada",
    title: "Brass lamp",
    image_keys: "k1",
    image_width: 800,
    image_height: 600,
    sold_at: 1_800_000_000,
    sold_price: 2500,
    current_bid: 2500,
    buy_now_cents: 2500,
    starting_bid: 2000,
    status: "sold",
  });
  assert.equal(row.id, "l1");
  assert.equal(row.title, "Brass lamp");
  assert.equal(row.image_keys, "k1");
  assert.equal(row.sold_at, 1_800_000_000);
  assert.equal(row.sold_price, 2500);
  assert.equal(row.status, "sold");
  assert.equal(row.buyable, false);
  assert.equal(row.buy_now_cents, undefined);
  assert.equal(row.current_bid, undefined);
  assert.equal(shapeShopSoldItem(null), null);
  assert.equal(shapeShopSoldItem({}), null);
});

test("shop sold query is newest real sale first, skips sales with no date, hides QA sellers, and paginates", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, is_qa INTEGER DEFAULT 0, is_demo INTEGER DEFAULT 0);
    CREATE TABLE lots (id TEXT PRIMARY KEY, seller_id TEXT, status TEXT, sold_at INTEGER, sold_price INTEGER, title TEXT);
    CREATE INDEX idx_lots_seller_status ON lots(seller_id, status);
  `);
  db.exec(readFileSync(new URL("../migrations/0051_shop_sold_indexes.sql", import.meta.url), "utf8"));
  const idx = db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_lots_%sold%'").all().map((r) => r.name).sort();
  assert.deepEqual(idx, ["idx_lots_seller_sold_at", "idx_lots_sold_at"]);

  db.exec(`
    INSERT INTO users VALUES ('s1', 0, 0), ('qa1', 1, 0);
    INSERT INTO lots VALUES
      ('a', 's1', 'sold', 100, 1000, 'First'),
      ('b', 's1', 'sold', 300, 2000, 'Newest'),
      ('c', 's1', 'sold', 200, 1500, 'Middle'),
      ('d', 's1', 'sold', NULL, NULL, 'Sold elsewhere'),
      ('e', 's1', 'active', NULL, NULL, 'For sale'),
      ('q', 'qa1', 'sold', 400, 900, 'QA sale');
  `);

  const listSql = `SELECT l.id FROM lots l LEFT JOIN users u ON u.id = l.seller_id
    WHERE ${SHOP_SOLD_WHERE}${qaHideSql({}, "u")}
    ORDER BY ${SHOP_SOLD_ORDER} LIMIT ?`;
  const rows = db.prepare(listSql).all("s1", 24).map((r) => r.id);
  assert.deepEqual(rows, ["b", "c", "a"]);

  const page1 = db.prepare(`SELECT l.id, l.sold_at FROM lots l WHERE ${SHOP_SOLD_WHERE} ORDER BY ${SHOP_SOLD_ORDER} LIMIT 2`).all("s1");
  assert.deepEqual(page1.map((r) => r.id), ["b", "c"]);
  const last = page1[1];
  const page2 = db.prepare(`
    SELECT l.id FROM lots l
    WHERE ${SHOP_SOLD_WHERE} AND (l.sold_at < ? OR (l.sold_at = ? AND l.id < ?))
    ORDER BY ${SHOP_SOLD_ORDER} LIMIT 2
  `).all("s1", last.sold_at, last.sold_at, last.id);
  assert.deepEqual(page2.map((r) => r.id), ["a"]);

  const qaPublic = db.prepare(`
    SELECT l.id FROM lots l LEFT JOIN users u ON u.id = l.seller_id
    WHERE ${SHOP_SOLD_WHERE}${qaHideSql({}, "u")}
    ORDER BY ${SHOP_SOLD_ORDER}
  `).all("qa1");
  assert.deepEqual(qaPublic.map((r) => r.id), []);

  const qaKey = db.prepare(`
    SELECT l.id FROM lots l LEFT JOIN users u ON u.id = l.seller_id
    WHERE ${SHOP_SOLD_WHERE}${qaHideSql(withQaView({}, true), "u")}
    ORDER BY ${SHOP_SOLD_ORDER}
  `).all("qa1");
  assert.deepEqual(qaKey.map((r) => r.id), ["q"]);
});
