import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { makeD1 } from "./helpers/d1-shim.mjs";
import {
  REFRESH_COOLDOWN_SECS, REFRESH_DAILY_CAP, NEWEST_SORT_SQL, NEWEST_SORT_EXPR,
  hoursUntil, refreshButtonLabel, refreshState, attachRefresh,
  countRecentRefreshes, refreshListing,
} from "../src/listing-refresh.js";

const now = 1_800_000_000;

const memory = () => {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE lots (
      id TEXT PRIMARY KEY,
      seller_id TEXT,
      status TEXT,
      title TEXT,
      created_at INTEGER,
      bumped_at INTEGER
    );
  `);
  db.exec(readFileSync(new URL("../migrations/0052_listing_refresh.sql", import.meta.url), "utf8").replace(/^ALTER TABLE lots ADD COLUMN bumped_at INTEGER;\s*/m, ""));
  return db;
};

test("refresh button wording is plain and uses whole hours", () => {
  assert.equal(refreshButtonLabel({ can_refresh: true, now }), "Refresh to top");
  assert.equal(hoursUntil(now + 1, now), 1);
  assert.equal(hoursUntil(now + 3600, now), 1);
  assert.equal(hoursUntil(now + 3601, now), 2);
  assert.equal(hoursUntil(now + REFRESH_COOLDOWN_SECS, now), 24);
  assert.equal(refreshButtonLabel({ can_refresh: false, next_at: now + REFRESH_COOLDOWN_SECS, now }, now), "You can refresh again in 24h");
  assert.equal(refreshButtonLabel({ can_refresh: false, next_at: now + 3 * 3600, now }, now), "You can refresh again in 3h");
});

test("an active listing can be refreshed immediately, then waits 24 hours", () => {
  const fresh = refreshState({ status: "active", bumped_at: null }, { used: 0, oldest: null }, now);
  assert.equal(fresh.can_refresh, true);
  assert.equal(fresh.next_at, null);
  assert.equal(fresh.remaining, REFRESH_DAILY_CAP);

  const cooled = refreshState({ status: "active", bumped_at: now }, { used: 1, oldest: now }, now);
  assert.equal(cooled.can_refresh, false);
  assert.equal(cooled.reason, "cooldown");
  assert.equal(cooled.next_at, now + REFRESH_COOLDOWN_SECS);
  assert.equal(cooled.remaining, REFRESH_DAILY_CAP - 1);

  const ready = refreshState({ status: "active", bumped_at: now - REFRESH_COOLDOWN_SECS }, { used: 0, oldest: null }, now);
  assert.equal(ready.can_refresh, true);

  const ended = refreshState({ status: "sold", bumped_at: null }, { used: 0, oldest: null }, now);
  assert.equal(ended.can_refresh, false);
  assert.equal(ended.reason, "inactive");
});

test("the daily cap blocks further refreshes until the oldest one ages out", () => {
  const oldest = now - 5 * 3600;
  const cap = refreshState({ status: "active", bumped_at: null }, { used: REFRESH_DAILY_CAP, oldest }, now);
  assert.equal(cap.can_refresh, false);
  assert.equal(cap.reason, "cap");
  assert.equal(cap.remaining, 0);
  assert.equal(cap.next_at, oldest + REFRESH_COOLDOWN_SECS);
  assert.equal(refreshButtonLabel(cap, now), "You can refresh again in 19h");
});

test("attachRefresh writes seller-only fields used by the UI", () => {
  const lot = attachRefresh({ id: "l1", status: "active", bumped_at: null }, { used: 2, oldest: now - 100 }, now);
  assert.equal(lot.can_refresh, true);
  assert.equal(lot.refresh_remaining, REFRESH_DAILY_CAP - 2);
  assert.equal(lot.refresh_label, "Refresh to top");
  assert.equal(lot.refresh_next_at, null);
});

test("migration adds the newest and daily-cap indexes, and Newest uses bumped_at without changing created_at", () => {
  const db = memory();
  const idx = db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name IN ('idx_lots_status_newest', 'idx_lots_seller_bumped')").all().map((r) => r.name).sort();
  assert.deepEqual(idx, ["idx_lots_seller_bumped", "idx_lots_status_newest"]);

  db.exec(`
    INSERT INTO lots (id, seller_id, status, title, created_at, bumped_at) VALUES
      ('old', 's1', 'active', 'Older chair', 100, NULL),
      ('new', 's1', 'active', 'Newer lamp', 200, NULL),
      ('sold', 's1', 'sold', 'Sold vase', 300, 9000);
  `);
  const before = db.prepare(`SELECT id FROM lots l WHERE l.status = 'active' ORDER BY ${NEWEST_SORT_SQL}`).all().map((r) => r.id);
  assert.deepEqual(before, ["new", "old"]);

  const env = { DB: makeD1(db) };
  // refresh the older listing
  return refreshListing(env, { userId: "s1", lotId: "old", now: 500 }).then(async (out) => {
    assert.equal(out.ok, true);
    assert.equal(out.bumped_at, 500);
    assert.equal(out.created_at, 100);
    assert.equal(out.can_refresh, false);
    const row = db.prepare("SELECT created_at, bumped_at FROM lots WHERE id = 'old'").get();
    assert.equal(row.created_at, 100);
    assert.equal(row.bumped_at, 500);
    const after = db.prepare(`SELECT id, ${NEWEST_SORT_EXPR} AS newest_at FROM lots l WHERE l.status = 'active' ORDER BY ${NEWEST_SORT_SQL}`).all();
    assert.deepEqual(after.map((r) => r.id), ["old", "new"]);
    assert.equal(after[0].newest_at, 500);
    assert.equal(after[1].newest_at, 200);

    const again = await refreshListing(env, { userId: "s1", lotId: "old", now: 501 });
    assert.equal(again.status, 429);
    assert.match(again.error, /You can refresh again in 24h/);
    assert.equal(db.prepare("SELECT bumped_at FROM lots WHERE id = 'old'").get().bumped_at, 500);

    const notOwner = await refreshListing(env, { userId: "other", lotId: "old", now: 800 });
    assert.equal(notOwner.status, 403);
    const missing = await refreshListing(env, { userId: "s1", lotId: "nope", now: 800 });
    assert.equal(missing.status, 404);
    const sold = await refreshListing(env, { userId: "s1", lotId: "sold", now: 800 });
    assert.equal(sold.status, 409);
  });
});

test("the daily cap is counted from bumped_at in the last 24 hours only", async () => {
  const db = memory();
  const env = { DB: makeD1(db) };
  for (let i = 0; i < REFRESH_DAILY_CAP; i++) {
    db.prepare("INSERT INTO lots (id, seller_id, status, title, created_at, bumped_at) VALUES (?, 's1', 'active', ?, ?, ?)").run("l" + i, "Item " + i, now - 10000 + i, now - 1000 + i);
  }
  db.prepare("INSERT INTO lots (id, seller_id, status, title, created_at, bumped_at) VALUES ('extra', 's1', 'active', 'Extra', ?, NULL)").run(now);
  // A stale bump from yesterday must not count toward the cap.
  db.prepare("INSERT INTO lots (id, seller_id, status, title, created_at, bumped_at) VALUES ('oldbump', 's1', 'active', 'Old bump', ?, ?)").run(now - 3 * REFRESH_COOLDOWN_SECS, now - REFRESH_COOLDOWN_SECS - 10);

  const usage = await countRecentRefreshes(env, "s1", now);
  assert.equal(usage.used, REFRESH_DAILY_CAP);
  const blocked = await refreshListing(env, { userId: "s1", lotId: "extra", now });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.refresh_remaining, 0);
  assert.match(blocked.error, /You can refresh again in /);

  // After the oldest bump (now - 1000) ages past 24 hours, one slot opens.
  const later = now - 1000 + REFRESH_COOLDOWN_SECS + 1;
  const usage2 = await countRecentRefreshes(env, "s1", later);
  assert.equal(usage2.used, REFRESH_DAILY_CAP - 1);
  const ok = await refreshListing(env, { userId: "s1", lotId: "extra", now: later });
  assert.equal(ok.ok, true);
  assert.equal(ok.bumped_at, later);
});

test("newest cursor uses the coalesced sort key so a refreshed listing paginates correctly", () => {
  const db = memory();
  db.exec(`
    INSERT INTO lots (id, seller_id, status, title, created_at, bumped_at) VALUES
      ('a', 's1', 'active', 'A', 100, 400),
      ('b', 's1', 'active', 'B', 200, NULL),
      ('c', 's1', 'active', 'C', 300, NULL),
      ('d', 's1', 'active', 'D', 50, 350);
  `);
  const page1 = db.prepare(`SELECT id, ${NEWEST_SORT_EXPR} AS newest_at FROM lots l WHERE status = 'active' ORDER BY ${NEWEST_SORT_SQL} LIMIT 2`).all();
  assert.deepEqual(page1.map((r) => r.id), ["a", "d"]);
  const last = page1[1];
  const page2 = db.prepare(`
    SELECT id FROM lots l
    WHERE status = 'active' AND (${NEWEST_SORT_EXPR} < ? OR (${NEWEST_SORT_EXPR} = ? AND l.id < ?))
    ORDER BY ${NEWEST_SORT_SQL} LIMIT 2
  `).all(last.newest_at, last.newest_at, last.id);
  assert.deepEqual(page2.map((r) => r.id), ["c", "b"]);
});
