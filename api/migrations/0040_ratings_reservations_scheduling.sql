-- Feature 42: detailed seller ratings, reserve for a buyer, scheduled listings.

-- (a) Optional 1-5 sub-ratings on a review. NULL on every existing review, so old reviews are untouched.
ALTER TABLE reviews ADD COLUMN rating_item INTEGER;
ALTER TABLE reviews ADD COLUMN rating_shipping INTEGER;
ALTER TABLE reviews ADD COLUMN rating_comms INTEGER;
-- Per-seller averages and counts over visible buyer reviews, kept in step when a review is added, hidden or unhidden.
ALTER TABLE users ADD COLUMN sub_item_avg REAL;
ALTER TABLE users ADD COLUMN sub_item_n INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN sub_ship_avg REAL;
ALTER TABLE users ADD COLUMN sub_ship_n INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN sub_comm_avg REAL;
ALTER TABLE users ADD COLUMN sub_comm_n INTEGER NOT NULL DEFAULT 0;

-- (b) A seller holds a listing (or some units of it) for one buyer for 24 or 48 hours.
CREATE TABLE IF NOT EXISTS reservations (
  id TEXT PRIMARY KEY,
  lot_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  buyer_id TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'item',       -- item = the whole single-item listing, units = some units of a stocked listing
  variant_id TEXT,                          -- the held variant (stocked listings with variations)
  quantity INTEGER NOT NULL DEFAULT 1,      -- units held (always 1 for scope item)
  hours INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',    -- active | completed (the buyer bought) | released | expired
  offer_id TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ended_at INTEGER
);
-- One live hold per buyer per listing, and only one whole-item hold per listing.
CREATE UNIQUE INDEX IF NOT EXISTS idx_resv_active_buyer ON reservations(lot_id, buyer_id) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS idx_resv_active_item ON reservations(lot_id) WHERE status = 'active' AND scope = 'item';
CREATE INDEX IF NOT EXISTS idx_resv_lot_active ON reservations(lot_id, status);
CREATE INDEX IF NOT EXISTS idx_resv_expiry ON reservations(expires_at) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS idx_resv_buyer ON reservations(buyer_id, status);

-- (c) Scheduled listings: status 'scheduled' until scheduled_at (UTC seconds); scheduled_tz is the seller's zone for display.
ALTER TABLE lots ADD COLUMN scheduled_at INTEGER;
ALTER TABLE lots ADD COLUMN scheduled_tz TEXT;
CREATE INDEX IF NOT EXISTS idx_lots_scheduled ON lots(scheduled_at) WHERE status = 'scheduled';
