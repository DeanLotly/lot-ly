-- Speeds the default catalog sort and type filters used by GET /api/lots.
CREATE INDEX IF NOT EXISTS idx_lots_status_created ON lots(status, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_lots_status_type_created ON lots(status, listing_type, created_at DESC);
