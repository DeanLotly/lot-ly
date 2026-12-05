-- Feature 14: transactional email (password reset, verification, notification emails)
ALTER TABLE users ADD COLUMN email_verified_at INTEGER;

-- Single-use hashed tokens (kind = 'reset' | 'verify'). Raw token only ever lives in the email link.
CREATE TABLE IF NOT EXISTS auth_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  email TEXT,
  expires_at INTEGER NOT NULL,
  used_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auth_tokens_user ON auth_tokens(user_id, kind, created_at);

-- Fixed-window rate limiter used by forgot / resend / reset / verify endpoints.
CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL
);

-- Per-user email preferences (prefs JSON: {type: false} turns a type off; unsub_all = 1 stops all notification emails).
CREATE TABLE IF NOT EXISTS email_prefs (
  user_id TEXT PRIMARY KEY,
  prefs TEXT,
  unsub_all INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER
);

-- Audit/throttle log. No bodies, tokens, or full addresses are stored.
CREATE TABLE IF NOT EXISTS email_log (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  type TEXT NOT NULL,
  thread_key TEXT,
  to_domain TEXT,
  status TEXT NOT NULL,          -- queued | sent | failed | skipped
  provider_id TEXT,
  error TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_log_user ON email_log(user_id, type, created_at);
CREATE INDEX IF NOT EXISTS idx_email_log_created ON email_log(created_at);
