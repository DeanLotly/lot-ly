-- Feature 48: saved-search alert controls and the email-digest queue, plus a cheap "needs shipping" count for sellers.
-- Per search: in-app alerts (on by default, as before) and an opt-in email digest (off by default).
ALTER TABLE saved_searches ADD COLUMN alerts INTEGER NOT NULL DEFAULT 1;
ALTER TABLE saved_searches ADD COLUMN email_digest INTEGER NOT NULL DEFAULT 0;
-- The search's category, copied out of the filters JSON so a new listing only reads the searches that could match it.
ALTER TABLE saved_searches ADD COLUMN category TEXT NOT NULL DEFAULT '';
ALTER TABLE saved_searches ADD COLUMN last_match_at INTEGER;
UPDATE saved_searches SET category = COALESCE(NULLIF(json_extract(filters, '$.category'), 'All'), '') WHERE json_valid(filters);
CREATE INDEX IF NOT EXISTS idx_saved_searches_match ON saved_searches(category) WHERE alerts = 1;

-- One row per (search, listing) match for searches that asked for the email digest. The cron reads only the rows still waiting.
CREATE TABLE IF NOT EXISTS saved_search_hits (
  search_id TEXT NOT NULL,
  lot_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  search_name TEXT,
  title TEXT,
  price_cents INTEGER,
  created_at INTEGER NOT NULL,
  emailed_at INTEGER,
  PRIMARY KEY (search_id, lot_id)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_ss_hits_waiting ON saved_search_hits(created_at) WHERE emailed_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_ss_hits_user ON saved_search_hits(user_id);
CREATE INDEX IF NOT EXISTS idx_ss_hits_done ON saved_search_hits(emailed_at) WHERE emailed_at IS NOT NULL;

-- The seller's paid-and-not-yet-shipped orders, counted from the index alone for the nav badge.
CREATE INDEX IF NOT EXISTS idx_orders_seller_pending ON orders(seller_id) WHERE status = 'pending';
