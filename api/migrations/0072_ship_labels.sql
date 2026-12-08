-- Shipping labels bought through an aggregator (EasyPost). Everything is additive and stays empty until EASYPOST_API_KEY is set.
-- label_status: NULL (no label yet) | buying | purchased | needs_address | address_problem | failed | void_requested | voided | void_rejected | void_failed
ALTER TABLE orders ADD COLUMN label_provider TEXT;
ALTER TABLE orders ADD COLUMN label_status TEXT;
ALTER TABLE orders ADD COLUMN label_shipment_id TEXT;
ALTER TABLE orders ADD COLUMN label_tracker_id TEXT;
ALTER TABLE orders ADD COLUMN label_service TEXT;
ALTER TABLE orders ADD COLUMN label_cost_cents INTEGER;
ALTER TABLE orders ADD COLUMN label_pdf_url TEXT;
ALTER TABLE orders ADD COLUMN label_qr_url TEXT;
ALTER TABLE orders ADD COLUMN label_error TEXT;
ALTER TABLE orders ADD COLUMN label_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN label_next_attempt_at INTEGER;
ALTER TABLE orders ADD COLUMN label_bought_at INTEGER;
ALTER TABLE orders ADD COLUMN label_voided_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_orders_label_shipment ON orders(label_shipment_id);
CREATE INDEX IF NOT EXISTS idx_orders_label_due ON orders(label_status, status);

-- Webhook events already handled (EasyPost retries up to 6 times and may send an event twice). Pruned after a few days.
CREATE TABLE IF NOT EXISTS ship_webhook_events (
  id TEXT PRIMARY KEY,
  received_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ship_webhook_events_at ON ship_webhook_events(received_at);
