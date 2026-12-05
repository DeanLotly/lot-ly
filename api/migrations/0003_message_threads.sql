-- Message threads: read receipts + indexes for conversation queries
ALTER TABLE messages ADD COLUMN read_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_messages_to ON messages(to_user, read_at);
CREATE INDEX IF NOT EXISTS idx_messages_from ON messages(from_user, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_lot ON messages(lot_id, created_at);
