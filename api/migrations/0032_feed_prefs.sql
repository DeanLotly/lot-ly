-- Feature 33: personalized home feed prefs and lookup indexes.
-- Favorites, follows, recent views, and saved searches already exist.
CREATE TABLE IF NOT EXISTS feed_prefs (
  user_id TEXT PRIMARY KEY,
  categories TEXT,
  sizes TEXT,
  brands TEXT,
  min_price INTEGER,
  max_price INTEGER,
  onboarded_at INTEGER,
  updated_at INTEGER NOT NULL
);

-- Followed-shop lookups and category recency for the For you candidate pool.
CREATE INDEX IF NOT EXISTS idx_lots_status_seller_created ON lots(status, seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lots_status_category_created ON lots(status, category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_favorites_user_created ON favorites(user_id, created_at DESC);
