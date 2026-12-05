-- Auction close (reserve, close reason) + relist pointers + system messages
ALTER TABLE lots ADD COLUMN reserve_price INTEGER;
ALTER TABLE lots ADD COLUMN relisted_from TEXT;
ALTER TABLE lots ADD COLUMN relisted_to TEXT;
ALTER TABLE lots ADD COLUMN closed_reason TEXT;
ALTER TABLE messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'user';
CREATE INDEX IF NOT EXISTS idx_lots_relisted_from ON lots(relisted_from);
CREATE INDEX IF NOT EXISTS idx_lots_close ON lots(status, listing_type, ends_at);
