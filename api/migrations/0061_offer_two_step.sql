-- Offers in two steps: the seller accepts, the buyer then presses Buy within 24 hours.
-- two_step = 1 marks an offer accepted this way (older accepted offers already became orders and are left alone).
-- expires_at on such an offer is the end of the buyer's 24 hours; bought_at / order_id are set once, when the buyer buys.
ALTER TABLE offers ADD COLUMN two_step INTEGER NOT NULL DEFAULT 0;
ALTER TABLE offers ADD COLUMN bought_at INTEGER;
ALTER TABLE offers ADD COLUMN order_id TEXT;
CREATE INDEX IF NOT EXISTS idx_offers_hold_due ON offers(expires_at) WHERE status = 'accepted' AND two_step = 1 AND bought_at IS NULL;
