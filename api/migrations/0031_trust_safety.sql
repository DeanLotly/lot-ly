-- Feature 32: trust and safety (message flags, prohibited-item review, moderation queue).
-- Reports, blocks, admin hide/suspend and rate limits already exist (migrations 0010, 0017).
ALTER TABLE messages ADD COLUMN safety_flag TEXT;

CREATE TABLE IF NOT EXISTS moderation_flags (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  subject_type TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  user_id TEXT,
  signal TEXT,
  note TEXT,
  score INTEGER,
  source TEXT NOT NULL DEFAULT 'auto',
  report_id TEXT,
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  reviewed_by TEXT,
  review_note TEXT
);
CREATE INDEX IF NOT EXISTS idx_mod_flags_status ON moderation_flags(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mod_flags_user ON moderation_flags(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mod_flags_subject ON moderation_flags(subject_type, subject_id);
CREATE INDEX IF NOT EXISTS idx_mod_flags_open_kind ON moderation_flags(kind, status, created_at DESC);

CREATE TABLE IF NOT EXISTS moderation_audit (
  id TEXT PRIMARY KEY,
  flag_id TEXT,
  admin_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  note TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mod_audit_created ON moderation_audit(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_mod_audit_flag ON moderation_audit(flag_id);
