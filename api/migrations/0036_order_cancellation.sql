-- Feature 37: order cancellation (buyer request, seller cancel, automatic cancel when nothing ships).
-- A cancelled order is stored as status 'refunded' (so every existing refund, relist and stats path keeps working) with
-- cancelled_at set. Nothing here is read on a hot path.
ALTER TABLE orders ADD COLUMN cancelled_at INTEGER;
ALTER TABLE orders ADD COLUMN cancel_by TEXT;            -- buyer | seller | system
ALTER TABLE orders ADD COLUMN cancel_reason TEXT;
ALTER TABLE orders ADD COLUMN cancel_note TEXT;
ALTER TABLE orders ADD COLUMN cancel_requested_at INTEGER;
ALTER TABLE orders ADD COLUMN cancel_request_reason TEXT;
ALTER TABLE orders ADD COLUMN cancel_request_note TEXT;
ALTER TABLE orders ADD COLUMN cancel_request_declined_at INTEGER;
-- Seller-fault cancellations in the last 90 days (seller dashboard) and the auto-cancel scan.
CREATE INDEX IF NOT EXISTS idx_orders_seller_cancelled ON orders(seller_id, cancelled_at) WHERE cancelled_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_orders_unshipped ON orders(checkout_completed_at) WHERE status = 'pending';
