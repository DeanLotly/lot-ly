-- Feature 36: optional per-photo alt text, and an outbox so instant emails
-- can wait until a member's quiet hours end.
ALTER TABLE lots ADD COLUMN image_alts TEXT;

CREATE TABLE IF NOT EXISTS email_outbox (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  send_after INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_outbox_due ON email_outbox (send_after, created_at);
CREATE INDEX IF NOT EXISTS idx_email_outbox_user ON email_outbox (user_id, created_at);
