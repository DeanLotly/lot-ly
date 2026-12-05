-- Feature 30: card payments with Stripe Connect (built, OFF by default: STRIPE_ENABLED=false).
-- Everything below is additive. Existing ledger orders keep payment_method = 'ledger' (the default),
-- so the current checkout, wallet and payout flow is untouched until the flag is flipped.

ALTER TABLE orders ADD COLUMN payment_method TEXT NOT NULL DEFAULT 'ledger';  -- ledger | stripe
ALTER TABLE orders ADD COLUMN payment_status TEXT;                              -- stripe: unpaid | paid | failed | refunded
ALTER TABLE orders ADD COLUMN payment_expires_at INTEGER;                       -- unpaid card orders release the item after this
ALTER TABLE orders ADD COLUMN payment_error TEXT;
ALTER TABLE orders ADD COLUMN paid_at INTEGER;
ALTER TABLE orders ADD COLUMN stripe_session_id TEXT;
ALTER TABLE orders ADD COLUMN stripe_payment_intent TEXT;
ALTER TABLE orders ADD COLUMN stripe_charge_id TEXT;
ALTER TABLE orders ADD COLUMN stripe_transfer_id TEXT;
ALTER TABLE orders ADD COLUMN stripe_refund_id TEXT;
ALTER TABLE orders ADD COLUMN admin_flag TEXT;                                  -- e.g. dispute, refunded_in_stripe, amount_mismatch
ALTER TABLE orders ADD COLUMN admin_flag_note TEXT;
ALTER TABLE orders ADD COLUMN admin_flagged_at INTEGER;
ALTER TABLE orders ADD COLUMN stripe_dispute_id TEXT;

CREATE INDEX IF NOT EXISTS idx_orders_stripe_pi ON orders(stripe_payment_intent);
CREATE INDEX IF NOT EXISTS idx_orders_payment_pending ON orders(payment_expires_at) WHERE status = 'awaiting_payment';
CREATE INDEX IF NOT EXISTS idx_orders_admin_flag ON orders(admin_flagged_at) WHERE admin_flag IS NOT NULL;

-- Seller payout (Connect Express) state, kept in sync by account.updated webhooks.
ALTER TABLE users ADD COLUMN stripe_account_id TEXT;
ALTER TABLE users ADD COLUMN stripe_details_submitted INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN stripe_payouts_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN stripe_transfers_active INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN stripe_disabled_reason TEXT;
ALTER TABLE users ADD COLUMN stripe_requirements_due INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN stripe_synced_at INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_stripe_account ON users(stripe_account_id) WHERE stripe_account_id IS NOT NULL;

-- Webhook idempotency: one row per Stripe event id.
CREATE TABLE IF NOT EXISTS stripe_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'processing',   -- processing | processed | failed
  note TEXT,
  received_at INTEGER NOT NULL,
  processed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_stripe_events_received ON stripe_events(received_at);
