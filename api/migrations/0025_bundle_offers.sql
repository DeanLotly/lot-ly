-- Feature 26: bundle offers (a buyer can offer on several buy-now items at once).
-- offers.lot_id stays the first item so existing threads and FKs keep working.
CREATE TABLE IF NOT EXISTS offer_items (
  offer_id TEXT NOT NULL,
  lot_id TEXT NOT NULL,
  price INTEGER NOT NULL,
  position INTEGER NOT NULL,
  title TEXT,
  image_keys TEXT,
  PRIMARY KEY (offer_id, lot_id)
);
CREATE INDEX IF NOT EXISTS idx_offer_items_lot ON offer_items(lot_id);
CREATE INDEX IF NOT EXISTS idx_offer_items_offer ON offer_items(offer_id);
