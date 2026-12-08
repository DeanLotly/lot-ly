-- USPS home pickup for a prepaid label (EasyPost Pickup API). Separate table so the orders table does not grow.
-- status: scheduling | scheduled | canceled | failed. At most one scheduling/scheduled row per order. No phone number is stored.
CREATE TABLE IF NOT EXISTS order_pickups (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  provider TEXT NOT NULL DEFAULT 'easypost',
  provider_pickup_id TEXT,
  status TEXT NOT NULL,
  pickup_date TEXT NOT NULL,
  instructions TEXT,
  confirmation TEXT,
  service TEXT,
  cost_cents INTEGER,
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  canceled_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_order_pickups_active ON order_pickups(order_id) WHERE status IN ('scheduling', 'scheduled');
CREATE INDEX IF NOT EXISTS idx_order_pickups_order ON order_pickups(order_id, created_at);
