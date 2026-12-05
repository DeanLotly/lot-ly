-- Feature 11: counter-offers, saved searches, price-drop alerts, editable listings.

ALTER TABLE offers ADD COLUMN chain_id TEXT;
ALTER TABLE offers ADD COLUMN round INTEGER NOT NULL DEFAULT 1;
ALTER TABLE offers ADD COLUMN parent_id TEXT;
ALTER TABLE offers ADD COLUMN from_role TEXT NOT NULL DEFAULT 'buyer';
ALTER TABLE offers ADD COLUMN expires_at INTEGER;
ALTER TABLE offers ADD COLUMN updated_at INTEGER;

UPDATE offers SET chain_id = id WHERE chain_id IS NULL;
UPDATE offers SET expires_at = created_at + (48 * 3600) WHERE expires_at IS NULL AND status = 'pending' AND created_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_offers_lot_buyer ON offers(lot_id, buyer_id, created_at);
CREATE INDEX IF NOT EXISTS idx_offers_chain ON offers(chain_id, round);
CREATE INDEX IF NOT EXISTS idx_offers_pending_expires ON offers(status, expires_at);

ALTER TABLE lots ADD COLUMN min_offer_cents INTEGER;
ALTER TABLE lots ADD COLUMN previous_price INTEGER;
ALTER TABLE lots ADD COLUMN price_dropped_at INTEGER;

CREATE TABLE IF NOT EXISTS saved_searches (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  filters TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER,
  FOREIGN KEY (user_id) REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_saved_searches_user ON saved_searches(user_id, created_at DESC);
