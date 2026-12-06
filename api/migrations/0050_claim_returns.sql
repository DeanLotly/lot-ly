-- F55: a return opened from a Buyer Protection claim (ship-back tracking and confirm received).
-- returns.claim_id already exists when a declined return is escalated to a claim. This adds the
-- reverse path (claim → return) and a cheap lookup.
ALTER TABLE returns ADD COLUMN source TEXT;
CREATE INDEX IF NOT EXISTS idx_returns_claim ON returns(claim_id);
