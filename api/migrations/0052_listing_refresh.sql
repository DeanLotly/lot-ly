-- Feature 57: refresh an active listing to the top of Newest without changing created_at.
ALTER TABLE lots ADD COLUMN bumped_at INTEGER;

-- Newest browse and search use COALESCE so un-refreshed listings keep their created_at order.
CREATE INDEX IF NOT EXISTS idx_lots_status_newest ON lots(status, COALESCE(bumped_at, created_at) DESC, id DESC);

-- Per-seller daily cap: count refreshes in the last 24 hours.
CREATE INDEX IF NOT EXISTS idx_lots_seller_bumped ON lots(seller_id, bumped_at) WHERE bumped_at IS NOT NULL;
