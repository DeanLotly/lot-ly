-- Indexes used by filtered / paginated listing browse
CREATE INDEX IF NOT EXISTS idx_lots_status_category ON lots(status, category);
CREATE INDEX IF NOT EXISTS idx_lots_status_price ON lots(status, current_bid);
CREATE INDEX IF NOT EXISTS idx_lots_status_views ON lots(status, views);
CREATE INDEX IF NOT EXISTS idx_lots_seller_status ON lots(seller_id, status);
