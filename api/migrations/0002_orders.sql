-- Order tracking: pending -> shipped -> delivered -> confirmed
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  lot_id TEXT NOT NULL,
  buyer_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  amount INTEGER NOT NULL,          -- item price, cents
  fee INTEGER NOT NULL DEFAULT 0,   -- buyer protection / service fee, cents
  total INTEGER NOT NULL,           -- amount + fee, cents
  source TEXT NOT NULL DEFAULT 'purchase', -- purchase | offer
  status TEXT NOT NULL DEFAULT 'pending',  -- pending | shipped | delivered | confirmed
  carrier TEXT,
  tracking_number TEXT,
  created_at INTEGER NOT NULL,
  shipped_at INTEGER,
  delivered_at INTEGER,
  confirmed_at INTEGER,
  updated_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_lot ON orders(lot_id);
CREATE INDEX IF NOT EXISTS idx_orders_buyer ON orders(buyer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_seller ON orders(seller_id, created_at DESC);
