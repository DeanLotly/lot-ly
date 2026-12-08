-- Welcome email series (3 short emails for new members). One row per member per step makes every send idempotent.
--   step 1 welcome (right after the email is verified), step 2 "list your first item" (day 2, only if nothing is listed),
--   step 3 "your progress" (day 5, only if listed but the 5 listed + 1 sale milestone isn't reached yet).
-- status: sending (claimed), sent, retry (send failed, tried again later, up to 3 tries), skipped (not needed; reason in note).
CREATE TABLE IF NOT EXISTS welcome_emails (
  user_id TEXT NOT NULL,
  step INTEGER NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  provider_id TEXT,
  created_at INTEGER NOT NULL,
  sent_at INTEGER,
  PRIMARY KEY (user_id, step)
);
-- Only members who sign up after this moment ever get the series, so launching it never emails existing members.
CREATE TABLE IF NOT EXISTS welcome_config (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
INSERT OR IGNORE INTO welcome_config (key, value) VALUES ('start_at', CAST(strftime('%s', 'now') AS INTEGER));
-- The cron looks at recent sign-ups by date.
CREATE INDEX IF NOT EXISTS idx_users_created_at ON users(created_at);
