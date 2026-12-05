-- Feature 20: wallet ledger + precomputed seller ratings/badges
CREATE TABLE IF NOT EXISTS wallet_transactions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  amount INTEGER NOT NULL,
  order_id TEXT,
  lot_id TEXT,
  description TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_wallet_tx_user_created ON wallet_transactions(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_tx_order ON wallet_transactions(order_id);

ALTER TABLE users ADD COLUMN seller_rating_avg REAL;
ALTER TABLE users ADD COLUMN seller_rating_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN badge_fast_shipper INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN badge_top_rated INTEGER NOT NULL DEFAULT 0;

UPDATE users SET
  seller_rating_avg = (SELECT AVG(r.rating) FROM reviews r WHERE r.reviewee_id = users.id AND r.role = 'buyer'),
  seller_rating_count = (SELECT COUNT(*) FROM reviews r WHERE r.reviewee_id = users.id AND r.role = 'buyer');

UPDATE users SET badge_top_rated = CASE
  WHEN COALESCE(seller_rating_count, 0) >= 10 AND COALESCE(seller_rating_avg, 0) >= 4.8 THEN 1
  ELSE 0
END;

-- Sale credits: confirmed/paid orders, and refunded orders that had already been confirmed
INSERT OR IGNORE INTO wallet_transactions (id, user_id, type, amount, order_id, lot_id, description, created_at)
SELECT 'wt_sc_' || id, seller_id, 'sale_credit', COALESCE(amount, 0) + COALESCE(shipping, 0), id, lot_id,
  'Sale credit', COALESCE(confirmed_at, updated_at, created_at)
FROM orders
WHERE seller_id IS NOT NULL
  AND (payout_status = 'paid' OR status = 'confirmed' OR (status = 'refunded' AND confirmed_at IS NOT NULL));

-- Reversals when a paid-out sale was later refunded
INSERT OR IGNORE INTO wallet_transactions (id, user_id, type, amount, order_id, lot_id, description, created_at)
SELECT 'wt_rv_' || id, seller_id, 'reversal', -(COALESCE(amount, 0) + COALESCE(shipping, 0)), id, lot_id,
  'Payout reversal', COALESCE(refunded_at, updated_at, created_at)
FROM orders
WHERE seller_id IS NOT NULL AND status = 'refunded' AND confirmed_at IS NOT NULL;

-- Buyer refunds (includes item, shipping, and buyer protection fee)
INSERT OR IGNORE INTO wallet_transactions (id, user_id, type, amount, order_id, lot_id, description, created_at)
SELECT 'wt_rf_' || id, buyer_id, 'refund', COALESCE(total, COALESCE(amount, 0) + COALESCE(fee, 0) + COALESCE(shipping, 0)), id, lot_id,
  'Refund', COALESCE(refunded_at, updated_at, created_at)
FROM orders
WHERE buyer_id IS NOT NULL AND status = 'refunded';
