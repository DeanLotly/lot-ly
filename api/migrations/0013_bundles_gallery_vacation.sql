-- Feature 12: bundles (order_items), multi-photo listings (no schema change), vacation mode.

-- Seller settings: bundle discounts + vacation mode
ALTER TABLE users ADD COLUMN bundle_tiers TEXT;            -- JSON [{"min":2,"pct":10},...]; NULL = no discount
ALTER TABLE users ADD COLUMN bundle_shipping_cents INTEGER; -- NULL = max of item shipping
ALTER TABLE users ADD COLUMN vacation_mode INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN vacation_until INTEGER;
ALTER TABLE users ADD COLUMN vacation_message TEXT;

-- Orders: bundle summary columns. orders.amount stays the discounted item total (what the seller earns),
-- so refunds (total), payouts (amount + shipping) and stats keep working unchanged.
ALTER TABLE orders ADD COLUMN subtotal INTEGER;                          -- sum of item prices before discount
ALTER TABLE orders ADD COLUMN discount INTEGER NOT NULL DEFAULT 0;       -- bundle discount, cents
ALTER TABLE orders ADD COLUMN discount_percent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN item_count INTEGER NOT NULL DEFAULT 1;

-- One row per lot sold. UNIQUE(lot_id) guarantees a lot can only ever belong to one order.
CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  lot_id TEXT NOT NULL,
  price INTEGER NOT NULL,        -- item price before any bundle discount, cents
  position INTEGER NOT NULL DEFAULT 0,
  title TEXT,
  image_keys TEXT,
  created_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_order_items_lot ON order_items(lot_id);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id, position);

-- Backfill every legacy order as a one-item order
INSERT OR IGNORE INTO order_items (id, order_id, lot_id, price, position, title, image_keys, created_at)
  SELECT 'oi_' || o.id, o.id, o.lot_id, o.amount, 0, l.title, l.image_keys, o.created_at
  FROM orders o LEFT JOIN lots l ON l.id = o.lot_id;
UPDATE orders SET subtotal = amount WHERE subtotal IS NULL;
