-- Feature 61: a maintained sale (or list) price on each listing, so price filters and the
-- price sort can use the amount a buyer actually pays, without a join on every search.
ALTER TABLE lots ADD COLUMN effective_price_cents INTEGER;

-- Start from the listed price, then apply any sale that is running right now.
UPDATE lots SET effective_price_cents = current_bid WHERE effective_price_cents IS NULL;

UPDATE lots
SET effective_price_cents = MIN(
  current_bid,
  MAX(
    COALESCE((
      SELECT CASE WHEN s.min_price_cents IS NOT NULL AND s.min_price_cents > 0 THEN s.min_price_cents END
      FROM shop_sales s
      WHERE s.seller_id = lots.seller_id AND s.ended_at IS NULL
        AND s.starts_at <= CAST(strftime('%s','now') AS INTEGER)
        AND s.ends_at > CAST(strftime('%s','now') AS INTEGER)
      ORDER BY s.starts_at DESC LIMIT 1
    ), 0),
    MAX(1, CAST(ROUND(current_bid * (100.0 - (
      SELECT s.percent
      FROM shop_sales s
      WHERE s.seller_id = lots.seller_id AND s.ended_at IS NULL
        AND s.starts_at <= CAST(strftime('%s','now') AS INTEGER)
        AND s.ends_at > CAST(strftime('%s','now') AS INTEGER)
      ORDER BY s.starts_at DESC LIMIT 1
    )) / 100.0) AS INTEGER))
  )
)
WHERE status = 'active'
  AND listing_type = 'fixed'
  AND EXISTS (
    SELECT 1 FROM shop_sales s
    WHERE s.seller_id = lots.seller_id AND s.ended_at IS NULL
      AND s.starts_at <= CAST(strftime('%s','now') AS INTEGER)
      AND s.ends_at > CAST(strftime('%s','now') AS INTEGER)
  );

CREATE INDEX IF NOT EXISTS idx_lots_active_effective_price
  ON lots(effective_price_cents, id) WHERE status = 'active';

-- Cheap lookup for the per-minute cron that closes expired sales and restores list prices.
CREATE INDEX IF NOT EXISTS idx_shop_sales_open_ends
  ON shop_sales(ends_at) WHERE ended_at IS NULL;
