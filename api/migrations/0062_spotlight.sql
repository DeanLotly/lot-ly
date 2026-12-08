-- Spotlight: a listing shown in the home page Spotlight row and near the top of matching results for 3 days.
-- spotlight_until is the end of the current Spotlight (unix seconds). NULL or in the past = not in Spotlight.
ALTER TABLE lots ADD COLUMN spotlight_until INTEGER;
CREATE INDEX IF NOT EXISTS idx_lots_spotlight ON lots(spotlight_until) WHERE spotlight_until IS NOT NULL;

-- Invites: each member has one invite code; a member who signed up through a link remembers who invited them.
ALTER TABLE users ADD COLUMN invite_code TEXT;
ALTER TABLE users ADD COLUMN invited_by TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_invite_code ON users(invite_code) WHERE invite_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_users_invited_by ON users(invited_by) WHERE invited_by IS NOT NULL;

-- Spotlight credits are a ledger. The balance is SUM(delta). UNIQUE(user_id, kind, ref) makes every award idempotent:
--   earned       ref 'milestone'      +3  (listed 5 and made 1 sale; once per account; first 500 members only)
--   invite_bonus ref <invitee id>     +1  (someone you invited reached the same milestone)
--   used         ref <spotlight id>   -1  (a credit put one listing in Spotlight)
-- Credits have no cash value and are never paid out.
CREATE TABLE IF NOT EXISTS spotlight_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  ref TEXT NOT NULL,
  delta INTEGER NOT NULL,
  lot_id TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(user_id, kind, ref)
);
CREATE INDEX IF NOT EXISTS idx_spotlight_ledger_kind ON spotlight_ledger(kind);
