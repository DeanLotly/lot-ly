-- Lot-ly D1 Schema (SQLite)

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  username TEXT UNIQUE,
  created_at INTEGER DEFAULT (strftime('%s','now'))
);

CREATE TABLE lots (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  brand TEXT,
  category TEXT,
  starting_bid INTEGER NOT NULL, -- cents
  current_bid INTEGER DEFAULT 0,
  ends_at INTEGER NOT NULL, -- unix timestamp
  status TEXT DEFAULT 'active', -- active, ended, sold
  image_keys TEXT, -- JSON array of R2 keys
  created_at INTEGER DEFAULT (strftime('%s','now')),
  FOREIGN KEY (seller_id) REFERENCES users(id)
);

CREATE TABLE bids (
  id TEXT PRIMARY KEY,
  lot_id TEXT NOT NULL,
  bidder_id TEXT NOT NULL,
  amount INTEGER NOT NULL, -- cents
  created_at INTEGER DEFAULT (strftime('%s','now')),
  FOREIGN KEY (lot_id) REFERENCES lots(id),
  FOREIGN KEY (bidder_id) REFERENCES users(id)
);

CREATE INDEX idx_lots_status_ends ON lots(status, ends_at);
CREATE INDEX idx_bids_lot ON bids(lot_id, created_at DESC);

-- Added after the initial schema (see api/migrations/ for the incremental versions):
-- users: password_hash TEXT, name TEXT, balance INTEGER DEFAULT 0
-- lots: condition, listing_type, order_status (legacy), views, size, shipping, shipping_type, shipping_cents, reserve_price, closed_reason, relisted_from, relisted_to
-- users: password_hash, name, balance, is_admin, is_demo
-- sessions, offers, messages (kind: user|system), orders (shipping + address snapshot, awaiting_checkout), claims, reviews, follows, favorites, addresses, reports, blocks: see api/migrations/
-- notifications + notification_prefs: see api/migrations/0011_notifications.sql and docs/NOTIFICATIONS.md
-- offers negotiation (chain/round/expiry), lots.min_offer_cents/previous_price/price_dropped_at, saved_searches: see api/migrations/0012_negotiation_alerts.sql
-- SHOW_DEMO Worker var hides demo sellers/listings/reviews site-wide when false
-- Demo catalog: scripts/seed-listings.mjs (idempotent; no passwords in the repo)
-- Browse: GET /api/lots filters + pagination; public GET /api/lots/:id and /api/sellers/:id; SPA routes + OG rewrite on the site Worker

-- Feature 12 (bundles, order_items, vacation mode, multi-photo): see api/migrations/0013_bundles_gallery_vacation.sql and docs/BUNDLES.md
