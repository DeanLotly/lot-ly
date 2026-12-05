-- Feature 24: eBay-style proxy bidding, anti-snipe extensions, and hidden maxes.

ALTER TABLE lots ADD COLUMN original_ends_at INTEGER;
ALTER TABLE lots ADD COLUMN extension_seconds INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lots ADD COLUMN leading_bidder_id TEXT;
ALTER TABLE lots ADD COLUMN auction_rev INTEGER NOT NULL DEFAULT 0;

ALTER TABLE bids ADD COLUMN kind TEXT NOT NULL DEFAULT 'user';

CREATE TABLE IF NOT EXISTS auction_maxes (
  lot_id TEXT NOT NULL,
  bidder_id TEXT NOT NULL,
  max_amount INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (lot_id, bidder_id)
);

CREATE INDEX IF NOT EXISTS idx_auction_maxes_lot ON auction_maxes(lot_id, max_amount DESC, created_at ASC);

UPDATE lots SET original_ends_at = ends_at WHERE original_ends_at IS NULL AND ends_at IS NOT NULL;

UPDATE lots SET leading_bidder_id = (
  SELECT b.bidder_id FROM bids b
  WHERE b.lot_id = lots.id AND b.bidder_id != lots.seller_id
  ORDER BY b.amount DESC, b.created_at ASC LIMIT 1
) WHERE (listing_type IS NULL OR listing_type != 'fixed') AND status = 'active' AND leading_bidder_id IS NULL
  AND EXISTS (SELECT 1 FROM bids b WHERE b.lot_id = lots.id);
