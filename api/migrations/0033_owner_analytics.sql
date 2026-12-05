-- Feature 35: first-party owner analytics (no cookies, no third parties, no PII in events).
-- Events store only an event name, optional lot id, optional search query, and a timestamp.

CREATE TABLE IF NOT EXISTS analytics_events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,               -- listing_view | checkout_started | search_zero
  lot_id TEXT,
  query TEXT,                       -- normalized (lowercased, trimmed) search text for search_zero
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_analytics_events_name_created ON analytics_events(name, created_at);
CREATE INDEX IF NOT EXISTS idx_analytics_events_lot_created ON analytics_events(lot_id, created_at);
CREATE INDEX IF NOT EXISTS idx_analytics_events_query_created ON analytics_events(name, query, created_at);

-- Daily rollup written by cron (UTC days). include_demo=0 is the default dashboard.
CREATE TABLE IF NOT EXISTS analytics_daily (
  day TEXT NOT NULL,                -- YYYY-MM-DD (UTC)
  include_demo INTEGER NOT NULL,    -- 0 | 1
  metric TEXT NOT NULL,             -- gmv_confirmed, orders, signups, listings, views, active_listings, open_tickets, moderation_queue
  value INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, include_demo, metric)
);

-- Query helpers for period filters and previous-period comparisons.
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_orders_confirmed_at ON orders(confirmed_at);
CREATE INDEX IF NOT EXISTS idx_users_created_at ON users(created_at);
CREATE INDEX IF NOT EXISTS idx_favorites_created_at ON favorites(created_at);
CREATE INDEX IF NOT EXISTS idx_offers_created_at ON offers(created_at);
CREATE INDEX IF NOT EXISTS idx_claims_created_at ON claims(created_at);
CREATE INDEX IF NOT EXISTS idx_returns_requested_at ON returns(requested_at);
