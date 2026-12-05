-- Feature 41: multi-quantity listings and variations (fixed price only).
-- lots.quantity is NULL for a classic single item (unchanged behaviour). For a stocked listing it is the number of units left;
-- with variations it is the sum of the variants' quantities, kept in step in the same batch as every sale and restock.
ALTER TABLE lots ADD COLUMN quantity INTEGER;
ALTER TABLE lots ADD COLUMN variant_dims TEXT;   -- JSON array of dimension names, e.g. ["Size","Colour"]
ALTER TABLE lots ADD COLUMN price_from INTEGER;  -- lowest variant price when overrides differ from the listing price

CREATE TABLE IF NOT EXISTS lot_variants (
  id TEXT PRIMARY KEY,
  lot_id TEXT NOT NULL,
  opt1 TEXT NOT NULL,
  opt2 TEXT NOT NULL DEFAULT '',
  size TEXT,                                     -- normalised value of the Size dimension, for the search filter
  quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  price_cents INTEGER,
  image_key TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_lot_variants_combo ON lot_variants(lot_id, opt1, opt2);
CREATE INDEX IF NOT EXISTS idx_lot_variants_size ON lot_variants(size, lot_id) WHERE size IS NOT NULL AND quantity > 0;

-- Order lines remember the variant and quantity. price stays the line total so every existing sum keeps working.
ALTER TABLE order_items ADD COLUMN variant_id TEXT;
ALTER TABLE order_items ADD COLUMN variant_label TEXT;
ALTER TABLE order_items ADD COLUMN quantity INTEGER NOT NULL DEFAULT 1;
ALTER TABLE order_items ADD COLUMN unit_price INTEGER;
ALTER TABLE order_items ADD COLUMN stock_line INTEGER; -- 1 when the line came out of a stocked listing

-- A classic listing still sells at most once; a stocked listing can have many lines.
DROP INDEX IF EXISTS idx_order_items_lot;
CREATE UNIQUE INDEX IF NOT EXISTS idx_order_items_lot ON order_items(lot_id) WHERE stock_line IS NULL;
CREATE INDEX IF NOT EXISTS idx_order_items_lot_stock ON order_items(lot_id) WHERE stock_line IS NOT NULL;

-- Orders: a classic listing still belongs to at most one order; a stocked listing can head many.
ALTER TABLE orders ADD COLUMN stock_line INTEGER;
DROP INDEX IF EXISTS idx_orders_lot;
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_lot ON orders(lot_id) WHERE stock_line IS NULL;
CREATE INDEX IF NOT EXISTS idx_orders_lot_stock ON orders(lot_id) WHERE stock_line IS NOT NULL;

-- Offers on a variation listing are for one chosen variant (one unit); the label is kept for display.
ALTER TABLE offers ADD COLUMN variant_id TEXT;
ALTER TABLE offers ADD COLUMN variant_label TEXT;
ALTER TABLE offer_items ADD COLUMN variant_id TEXT;
ALTER TABLE offer_items ADD COLUMN variant_label TEXT;

-- Sold price for research is the unit price.
DROP TRIGGER IF EXISTS trg_order_items_sold;
CREATE TRIGGER IF NOT EXISTS trg_order_items_sold AFTER INSERT ON order_items
BEGIN
  UPDATE lots SET
    sold_at = COALESCE(NEW.created_at, CAST(strftime('%s', 'now') AS INTEGER)),
    sold_price = COALESCE(NEW.unit_price, NEW.price)
  WHERE id = NEW.lot_id;
END;

-- A refund un-sells a classic listing (as before). Stocked listings keep their last sale date.
DROP TRIGGER IF EXISTS trg_orders_unsold;
CREATE TRIGGER IF NOT EXISTS trg_orders_unsold AFTER UPDATE OF status ON orders
WHEN NEW.status = 'refunded' AND OLD.status != 'refunded'
BEGIN
  UPDATE lots SET sold_at = NULL, sold_price = NULL
  WHERE id IN (SELECT lot_id FROM order_items WHERE order_id = NEW.id AND stock_line IS NULL);
END;

-- Restock on cancel or refund (every cancel/refund path ends with status = 'refunded'), atomically with that update.
-- A sold-out listing comes back to 'active'.
CREATE TRIGGER IF NOT EXISTS trg_orders_restock AFTER UPDATE OF status ON orders
WHEN NEW.status = 'refunded' AND OLD.status != 'refunded'
BEGIN
  UPDATE lot_variants SET quantity = quantity + (
      SELECT COALESCE(SUM(oi.quantity), 0) FROM order_items oi WHERE oi.order_id = NEW.id AND oi.variant_id = lot_variants.id AND oi.stock_line = 1)
  WHERE id IN (SELECT variant_id FROM order_items WHERE order_id = NEW.id AND stock_line = 1 AND variant_id IS NOT NULL);
  UPDATE lots SET
    quantity = quantity + (SELECT COALESCE(SUM(oi.quantity), 0) FROM order_items oi WHERE oi.order_id = NEW.id AND oi.lot_id = lots.id AND oi.stock_line = 1),
    status = CASE WHEN status = 'sold' THEN 'active' ELSE status END
  WHERE id IN (SELECT lot_id FROM order_items WHERE order_id = NEW.id AND stock_line = 1) AND quantity IS NOT NULL;
END;

-- An unpaid card order that expires deletes its lines: put that stock back too.
CREATE TRIGGER IF NOT EXISTS trg_order_items_restock_delete AFTER DELETE ON order_items
WHEN OLD.stock_line = 1 AND COALESCE((SELECT status FROM orders WHERE id = OLD.order_id), 'gone') NOT IN ('refunded', 'gone')
BEGIN
  UPDATE lot_variants SET quantity = quantity + OLD.quantity WHERE id = OLD.variant_id;
  UPDATE lots SET quantity = quantity + OLD.quantity, status = CASE WHEN status = 'sold' THEN 'active' ELSE status END
  WHERE id = OLD.lot_id AND quantity IS NOT NULL;
END;
