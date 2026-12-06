-- Feature 59: public questions and answers on a listing.
CREATE TABLE IF NOT EXISTS listing_questions (
  id TEXT PRIMARY KEY,
  lot_id TEXT NOT NULL,
  asker_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  question TEXT NOT NULL,
  answer TEXT,
  answered_at INTEGER,
  hidden_at INTEGER,
  hidden_by TEXT,
  deleted_at INTEGER,
  deleted_by TEXT,
  created_at INTEGER NOT NULL
);

-- Lists for one listing (public answered, plus the seller's and asker's own unanswered).
CREATE INDEX IF NOT EXISTS idx_lq_lot_created ON listing_questions(lot_id, created_at) WHERE deleted_at IS NULL;

-- Selling badge: unanswered questions waiting on a seller.
CREATE INDEX IF NOT EXISTS idx_lq_seller_unanswered ON listing_questions(seller_id, created_at)
  WHERE deleted_at IS NULL AND hidden_at IS NULL AND answer IS NULL;

-- Per-user and per-listing caps.
CREATE INDEX IF NOT EXISTS idx_lq_asker_lot ON listing_questions(asker_id, lot_id, created_at) WHERE deleted_at IS NULL;
