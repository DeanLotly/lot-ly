-- Unique shop usernames for /shop/:username URLs (Feature 27).
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users (username) WHERE username IS NOT NULL AND username != '';
