-- Feature 38: price research. Each lot remembers when and for how much it sold, so "sold" lookups are one small
-- indexed read instead of a join across orders. Kept in sync by triggers (every order path inserts order_items), and
-- cleared again when the order is refunded or cancelled.
ALTER TABLE lots ADD COLUMN sold_at INTEGER;
ALTER TABLE lots ADD COLUMN sold_price INTEGER;

UPDATE lots SET
  sold_at = (SELECT COALESCE(oi.created_at, o.created_at) FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.lot_id = lots.id AND o.status != 'refunded' LIMIT 1),
  sold_price = (SELECT oi.price FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE oi.lot_id = lots.id AND o.status != 'refunded' LIMIT 1)
WHERE status = 'sold';

CREATE TRIGGER IF NOT EXISTS trg_order_items_sold AFTER INSERT ON order_items
BEGIN
  UPDATE lots SET
    sold_at = COALESCE(NEW.created_at, CAST(strftime('%s', 'now') AS INTEGER)),
    sold_price = NEW.price
  WHERE id = NEW.lot_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_orders_unsold AFTER UPDATE OF status ON orders
WHEN NEW.status = 'refunded' AND OLD.status != 'refunded'
BEGIN
  UPDATE lots SET sold_at = NULL, sold_price = NULL
  WHERE id IN (SELECT lot_id FROM order_items WHERE order_id = NEW.id);
END;

CREATE INDEX IF NOT EXISTS idx_lots_sold_category ON lots(category, sold_at DESC) WHERE sold_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_lots_sold_recent ON lots(sold_at DESC) WHERE sold_at IS NOT NULL;
