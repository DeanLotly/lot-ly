-- Feature 62: Save for later, and a quantity on each cart line (for listings with stock above 1).
-- saved = 1 means the row sits under Saved for later and is left out of totals and checkout.
ALTER TABLE cart_items ADD COLUMN saved INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cart_items ADD COLUMN qty INTEGER NOT NULL DEFAULT 1;
CREATE INDEX IF NOT EXISTS idx_cart_items_lot ON cart_items(lot_id);
CREATE INDEX IF NOT EXISTS idx_cart_items_user_saved ON cart_items(user_id, saved);
