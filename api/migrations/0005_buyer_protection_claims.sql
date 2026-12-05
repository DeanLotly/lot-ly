-- Buyer protection claims
ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;
-- orders.status gains 'refunded'; orders.payout_status gains due/paid (seller) and refund_due/refunded (buyer)
ALTER TABLE orders ADD COLUMN refunded_at INTEGER;

CREATE TABLE IF NOT EXISTS claims (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  lot_id TEXT NOT NULL,
  buyer_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  reason TEXT NOT NULL,        -- not_received | not_as_described | damaged | counterfeit | other
  description TEXT NOT NULL,
  photo_urls TEXT,             -- JSON array of URLs
  status TEXT NOT NULL DEFAULT 'open',
    -- open | return_offered | return_accepted | disputed | escalated   (active: blocks confirm/payout)
    -- resolved_refund | resolved_release | withdrawn                    (terminal)
  resolution TEXT,             -- refund | release
  resolved_by TEXT,
  resolved_at INTEGER,
  escalated_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_claims_order ON claims(order_id);
CREATE INDEX IF NOT EXISTS idx_claims_buyer ON claims(buyer_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_claims_seller ON claims(seller_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_claims_status ON claims(status);
-- at most one active claim per order (race-safe)
CREATE UNIQUE INDEX IF NOT EXISTS idx_claims_one_active ON claims(order_id)
  WHERE status IN ('open','return_offered','return_accepted','disputed','escalated');

CREATE TABLE IF NOT EXISTS claim_messages (
  id TEXT PRIMARY KEY,
  claim_id TEXT NOT NULL,
  user_id TEXT,
  role TEXT NOT NULL,          -- buyer | seller | admin | system
  kind TEXT NOT NULL DEFAULT 'message', -- message | event
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_claim_messages_claim ON claim_messages(claim_id, created_at);
