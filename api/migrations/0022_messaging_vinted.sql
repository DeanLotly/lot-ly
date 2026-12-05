-- Feature 23: chat photo attachments, offer bubbles, archive state.

ALTER TABLE messages ADD COLUMN image_key TEXT;
ALTER TABLE messages ADD COLUMN offer_id TEXT;

CREATE TABLE IF NOT EXISTS conversation_state (
  user_id TEXT NOT NULL,
  other_id TEXT NOT NULL,
  lot_id TEXT NOT NULL DEFAULT '',
  archived_at INTEGER,
  PRIMARY KEY (user_id, other_id, lot_id)
);

CREATE INDEX IF NOT EXISTS idx_messages_offer ON messages(offer_id);
CREATE INDEX IF NOT EXISTS idx_conversation_state_user ON conversation_state(user_id, archived_at);
