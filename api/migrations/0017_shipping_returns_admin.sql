-- Feature 18: handling time, pickup city, return policy, suspensions, returns, late-ship flag.
ALTER TABLE lots ADD COLUMN pickup_city TEXT;
ALTER TABLE lots ADD COLUMN handling_days INTEGER;
ALTER TABLE lots ADD COLUMN return_policy TEXT;

ALTER TABLE users ADD COLUMN suspended_at INTEGER;
ALTER TABLE users ADD COLUMN suspend_reason TEXT;
ALTER TABLE users ADD COLUMN suspended_by TEXT;

ALTER TABLE orders ADD COLUMN late_ship_reminded_at INTEGER;
ALTER TABLE orders ADD COLUMN picked_up_at INTEGER;

CREATE TABLE IF NOT EXISTS returns (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE,
  lot_id TEXT,
  buyer_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  status TEXT NOT NULL,
  reason TEXT,
  policy_days INTEGER,
  decline_reason TEXT,
  carrier TEXT,
  tracking_number TEXT,
  claim_id TEXT,
  requested_at INTEGER NOT NULL,
  accepted_at INTEGER,
  declined_at INTEGER,
  shipped_at INTEGER,
  received_at INTEGER,
  refunded_at INTEGER,
  escalated_at INTEGER,
  updated_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_returns_seller ON returns(seller_id, status);
CREATE INDEX IF NOT EXISTS idx_returns_status ON returns(status);
CREATE INDEX IF NOT EXISTS idx_returns_buyer ON returns(buyer_id, requested_at);
CREATE INDEX IF NOT EXISTS idx_users_suspended ON users(suspended_at);
