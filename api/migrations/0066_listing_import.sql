-- Listing import (Feature 66): drafts created from a seller's own listing on another site.
-- lots.import_source marks the draft (poshmark, mercari, depop, ebay, etsy, vinted) so category, condition and price
-- must be chosen before it can go live. listing_imports is the audit trail: who imported which link, and that they
-- confirmed "This is my own listing and I own these photos".
ALTER TABLE lots ADD COLUMN import_source TEXT;

CREATE TABLE IF NOT EXISTS listing_imports (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  lot_id TEXT NOT NULL,
  site TEXT NOT NULL,
  source_url TEXT NOT NULL,
  photos INTEGER NOT NULL DEFAULT 0,
  attested_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_listing_imports_user_url ON listing_imports(user_id, source_url);
CREATE INDEX IF NOT EXISTS idx_listing_imports_lot ON listing_imports(lot_id);
