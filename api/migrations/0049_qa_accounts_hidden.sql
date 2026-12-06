-- Feature 50: throwaway QA accounts (qa-e2e-*@lot-ly.test) never show on public surfaces.
-- is_qa holds the time the account was marked (0 = a real member), so a sweep can drop stale ones from an interrupted run.
ALTER TABLE users ADD COLUMN is_qa INTEGER NOT NULL DEFAULT 0;
UPDATE users SET is_qa = CAST(strftime('%s', 'now') AS INTEGER) WHERE email LIKE 'qa-e2e-%@lot-ly.test';
CREATE INDEX IF NOT EXISTS idx_users_qa ON users(is_qa) WHERE is_qa > 0;
