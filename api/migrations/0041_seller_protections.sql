-- Feature 43: seller protections (buyer requirements, unpaid strikes), second-chance offers, unpaid-order deadlines.

-- Shop-wide buyer requirements (all optional, off by default).
ALTER TABLE users ADD COLUMN req_unpaid_block INTEGER NOT NULL DEFAULT 0;        -- 1 = refuse buyers with 2+ unpaid-item strikes in 90 days
ALTER TABLE users ADD COLUMN req_verified_email INTEGER NOT NULL DEFAULT 0;      -- 1 = bidders must have a verified email
ALTER TABLE users ADD COLUMN req_prior_purchase INTEGER NOT NULL DEFAULT 0;      -- 1 = bidders must have completed at least one purchase
ALTER TABLE users ADD COLUMN req_bid_threshold_cents INTEGER NOT NULL DEFAULT 0; -- the two bidding rules apply to bids above this amount (0 = every auction)

-- One strike per unpaid order: the awaiting-checkout window ran out, or the seller cancelled it as unpaid.
CREATE TABLE IF NOT EXISTS buyer_strikes (
  id TEXT PRIMARY KEY,
  buyer_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  lot_id TEXT,
  amount INTEGER,
  reason TEXT NOT NULL,            -- 'expired' | 'seller_cancelled'
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_strikes_order ON buyer_strikes(order_id, buyer_id);
CREATE INDEX IF NOT EXISTS idx_strikes_buyer ON buyer_strikes(buyer_id, created_at);
CREATE INDEX IF NOT EXISTS idx_strikes_lot ON buyer_strikes(lot_id);

-- Awaiting-checkout orders now have a deadline (stamped by the cron, three days after the order was made).
ALTER TABLE orders ADD COLUMN checkout_due_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_orders_checkout_due ON orders(checkout_due_at) WHERE status = 'awaiting_checkout';
-- Orders already waiting get a fresh three days rather than being cancelled the moment this ships.
UPDATE orders SET checkout_due_at = CAST(strftime('%s', 'now') AS INTEGER) + 259200 WHERE status = 'awaiting_checkout' AND checkout_due_at IS NULL;

-- A listing belongs to one live order. A cancelled-for-nonpayment order no longer counts, so a second-chance sale can
-- create the next one for the same listing.
DROP INDEX IF EXISTS idx_orders_lot;
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_lot ON orders(lot_id)
  WHERE stock_line IS NULL AND (status != 'refunded' OR COALESCE(cancel_reason, '') != 'nonpayment');

-- Second-chance offers: the seller offers an ended auction to a runner-up at that bidder's highest bid, for 48 hours.
CREATE TABLE IF NOT EXISTS second_chance_offers (
  id TEXT PRIMARY KEY,
  lot_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  buyer_id TEXT NOT NULL,
  amount INTEGER NOT NULL,
  kind TEXT NOT NULL,              -- 'nonpayment' | 'reserve_not_met'
  status TEXT NOT NULL DEFAULT 'pending',  -- pending | accepted | declined | expired | withdrawn
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  responded_at INTEGER,
  order_id TEXT
);
-- Only one live offer per listing, enforced by the database.
CREATE UNIQUE INDEX IF NOT EXISTS idx_sco_one_pending ON second_chance_offers(lot_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_sco_expiry ON second_chance_offers(expires_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_sco_buyer ON second_chance_offers(buyer_id, status);
CREATE INDEX IF NOT EXISTS idx_sco_seller ON second_chance_offers(seller_id, status);
