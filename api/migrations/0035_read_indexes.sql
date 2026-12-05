-- D1 read-budget indexes. The code no longer needs them to be safe (maintenance runs from the cron only),
-- but they turn the remaining periodic scans into index range reads. Idempotent; no data changes.
CREATE INDEX IF NOT EXISTS idx_rate_limits_window ON rate_limits(window_start);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_expires ON auth_tokens(expires_at);
CREATE INDEX IF NOT EXISTS idx_notifications_type_created ON notifications(type, created_at);
CREATE INDEX IF NOT EXISTS idx_users_vacation_until ON users(vacation_until) WHERE vacation_mode = 1;
CREATE INDEX IF NOT EXISTS idx_orders_late_ship ON orders(checkout_completed_at) WHERE status = 'pending' AND late_ship_reminded_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_lots_missing_dims ON lots(created_at) WHERE image_width IS NULL OR image_width = 0;
CREATE INDEX IF NOT EXISTS idx_bids_lot_count ON bids(lot_id);
