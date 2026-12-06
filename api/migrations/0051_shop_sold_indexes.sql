-- Feature 56: public shop Sold tab and the site-wide sold feed, newest real sale first.
CREATE INDEX IF NOT EXISTS idx_lots_sold_at ON lots(sold_at DESC, id DESC) WHERE status = 'sold' AND sold_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_lots_seller_sold_at ON lots(seller_id, sold_at DESC, id DESC) WHERE status = 'sold' AND sold_at IS NOT NULL;
