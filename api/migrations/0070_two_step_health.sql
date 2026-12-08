-- 0070: two-step sign-in (TOTP + backup codes), API error log, cron last-run times, uptime self-checks and health alerts.
ALTER TABLE users ADD COLUMN totp_secret_enc TEXT;
ALTER TABLE users ADD COLUMN totp_pending_enc TEXT;
ALTER TABLE users ADD COLUMN totp_pending_at INTEGER;
ALTER TABLE users ADD COLUMN totp_enabled_at INTEGER;
ALTER TABLE users ADD COLUMN totp_last_step INTEGER;
ALTER TABLE users ADD COLUMN totp_backup TEXT;
-- Set when this session passed two-step sign-in (or turned it on). Admin tools need it.
ALTER TABLE sessions ADD COLUMN mfa_at INTEGER;

-- Password accepted, waiting for the authenticator code. Only the SHA-256 of the challenge is stored.
CREATE TABLE IF NOT EXISTS login_challenges (
  id_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_login_challenges_exp ON login_challenges(expires_at);

-- Unhandled API errors and 5xx responses. Pruned hourly: 14 days, at most 5000 rows.
CREATE TABLE IF NOT EXISTS api_errors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  method TEXT,
  route TEXT,
  status INTEGER,
  message TEXT,
  ray TEXT
);
CREATE INDEX IF NOT EXISTS idx_api_errors_at ON api_errors(at);

CREATE TABLE IF NOT EXISTS cron_runs (
  job TEXT PRIMARY KEY,
  last_run_at INTEGER,
  last_ok_at INTEGER,
  last_error TEXT,
  last_error_at INTEGER,
  last_ms INTEGER
);

-- Self-check results every 5 minutes. Pruned hourly to 14 days.
CREATE TABLE IF NOT EXISTS uptime_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  check_name TEXT NOT NULL,
  ok INTEGER NOT NULL,
  status INTEGER,
  ms INTEGER,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS idx_uptime_checks_at ON uptime_checks(at);
CREATE INDEX IF NOT EXISTS idx_uptime_checks_name_at ON uptime_checks(check_name, at);

-- One row per issue (a failing check or an error spike): streak, open/ok state, alert dedupe.
CREATE TABLE IF NOT EXISTS health_alerts (
  issue TEXT PRIMARY KEY,
  state TEXT NOT NULL DEFAULT 'ok',
  fail_streak INTEGER NOT NULL DEFAULT 0,
  opened_at INTEGER,
  last_alert_at INTEGER,
  alert_count INTEGER NOT NULL DEFAULT 0,
  resolved_at INTEGER,
  detail TEXT,
  updated_at INTEGER
);
