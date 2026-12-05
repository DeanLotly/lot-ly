-- Feature 17: recently viewed (signed-in) and recent search history.
CREATE TABLE IF NOT EXISTS recent_views (
  user_id TEXT NOT NULL,
  lot_id TEXT NOT NULL,
  viewed_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, lot_id)
);
CREATE INDEX IF NOT EXISTS idx_recent_views_user ON recent_views(user_id, viewed_at DESC);

CREATE TABLE IF NOT EXISTS recent_searches (
  user_id TEXT NOT NULL,
  query TEXT NOT NULL,
  searched_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, query)
);
CREATE INDEX IF NOT EXISTS idx_recent_searches_user ON recent_searches(user_id, searched_at DESC);
