-- Extra listing fields + a flag so demo/seed sellers can be removed later
ALTER TABLE users ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lots ADD COLUMN size TEXT;
ALTER TABLE lots ADD COLUMN shipping TEXT;
CREATE INDEX IF NOT EXISTS idx_users_is_demo ON users(is_demo);
CREATE INDEX IF NOT EXISTS idx_lots_category ON lots(category, status);
