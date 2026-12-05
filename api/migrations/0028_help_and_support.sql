-- Feature 29: Help Center feedback and support tickets.

CREATE TABLE IF NOT EXISTS help_feedback (
  id TEXT PRIMARY KEY,
  article TEXT NOT NULL,
  helpful INTEGER NOT NULL,
  user_id TEXT,
  ip TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_help_feedback_article ON help_feedback(article, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_help_feedback_user_article ON help_feedback(user_id, article) WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  topic TEXT NOT NULL,
  order_id TEXT,
  body TEXT NOT NULL,
  photo_key TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_support_tickets_user ON support_tickets(user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS support_replies (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  is_staff INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL,
  photo_key TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_support_replies_ticket ON support_replies(ticket_id, created_at);
