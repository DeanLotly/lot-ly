-- Feature 58: a shop-wide sale is stored on its own, not by changing listing prices.
CREATE TABLE IF NOT EXISTS shop_sales (
  id TEXT PRIMARY KEY,
  seller_id TEXT NOT NULL,
  percent INTEGER NOT NULL,
  min_price_cents INTEGER,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  ended_at INTEGER,
  created_at INTEGER NOT NULL
);

-- At most one open sale row per seller (expired rows are closed before a new sale starts).
CREATE UNIQUE INDEX IF NOT EXISTS idx_shop_sales_open ON shop_sales(seller_id) WHERE ended_at IS NULL;

-- Lookup of the live sale for a seller (cards, item page, checkout).
CREATE INDEX IF NOT EXISTS idx_shop_sales_live ON shop_sales(seller_id, ends_at) WHERE ended_at IS NULL;
