-- Feature 44: saved addresses (labels), seller shipping presets, and the per-listing fields the USPS label flow will read.

-- A short nickname for a saved address ("Home", "Work"). Optional.
ALTER TABLE addresses ADD COLUMN label TEXT;

-- Seller shipping presets (like eBay shipping profiles): a named bundle of package, handling, ship-from and price.
CREATE TABLE IF NOT EXISTS shipping_presets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  size_class TEXT NOT NULL,            -- 'small' | 'medium' | 'large' (same keys as lots.package_preset)
  length_in REAL,
  width_in REAL,
  height_in REAL,
  weight_oz REAL,
  handling_days INTEGER,               -- 1..5, NULL = not stated
  ship_from_zip TEXT,                  -- 5-digit ZIP the parcel leaves from (private to the seller)
  price_mode TEXT NOT NULL DEFAULT 'flat',  -- 'flat' | 'free' | 'calculated'
  price_cents INTEGER NOT NULL DEFAULT 0,   -- flat price, or the placeholder estimate for 'calculated'
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shipping_presets_user ON shipping_presets(user_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_shipping_presets_name ON shipping_presets(user_id, name COLLATE NOCASE);

-- A listing keeps a copy of what its preset said (so editing a preset never changes live listings by surprise)
-- plus the link back, the ship-from ZIP, and whether the price is a placeholder until real USPS rates exist.
ALTER TABLE lots ADD COLUMN shipping_preset_id TEXT;
ALTER TABLE lots ADD COLUMN ship_from_zip TEXT;
ALTER TABLE lots ADD COLUMN shipping_calc TEXT;      -- NULL | 'placeholder'
CREATE INDEX IF NOT EXISTS idx_lots_shipping_preset ON lots(shipping_preset_id) WHERE shipping_preset_id IS NOT NULL;
