-- Seller dashboard + escrow-style payouts
-- orders.payout_status: pending (funds held) -> due (buyer just confirmed) -> paid (credited to seller balance)
ALTER TABLE orders ADD COLUMN payout_status TEXT NOT NULL DEFAULT 'pending';
-- listing views (incremented by POST /api/lots/:id/view)
ALTER TABLE lots ADD COLUMN views INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_lots_seller ON lots(seller_id, status);
