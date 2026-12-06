-- Feature 60: a multi-seller cart saved on the server for signed-in shoppers.
-- One row per listing per shopper (a listing can only be bought once), capped in code at 50 rows per shopper.
CREATE TABLE IF NOT EXISTS cart_items (
  user_id TEXT NOT NULL,
  lot_id TEXT NOT NULL,
  variant_id TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, lot_id)
);
