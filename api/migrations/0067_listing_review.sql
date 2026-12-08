-- Listing review: why a listing was held or removed (shown to the seller in-app), and a log of blocked publish attempts
-- so repeat offenders can be held automatically.
ALTER TABLE lots ADD COLUMN review_state TEXT;        -- NULL | 'held' (waiting for a person) | 'removed' (taken down by a person)
ALTER TABLE lots ADD COLUMN review_reason TEXT;       -- plain sentence the seller sees
ALTER TABLE lots ADD COLUMN review_at INTEGER;
ALTER TABLE lots ADD COLUMN review_prev_status TEXT;  -- status to restore on Approve ('active' or 'scheduled')
CREATE INDEX IF NOT EXISTS idx_lots_review ON lots(review_state, review_at) WHERE review_state IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_lots_seller_removed ON lots(seller_id, review_state, review_at);

-- One row per publish that was blocked as a banned item. Category and rule only, never the listing text.
CREATE TABLE IF NOT EXISTS listing_guard_blocks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  category TEXT,
  rule TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_guard_blocks_user ON listing_guard_blocks(user_id, created_at DESC);
