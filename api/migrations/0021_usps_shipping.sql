-- Feature 22: optional listing package dimensions, USPS tracking state, event timeline, token cache.

ALTER TABLE lots ADD COLUMN package_preset TEXT;
ALTER TABLE lots ADD COLUMN package_length_in REAL;
ALTER TABLE lots ADD COLUMN package_width_in REAL;
ALTER TABLE lots ADD COLUMN package_height_in REAL;
ALTER TABLE lots ADD COLUMN package_weight_oz REAL;

ALTER TABLE orders ADD COLUMN usps_status TEXT;
ALTER TABLE orders ADD COLUMN usps_status_category TEXT;
ALTER TABLE orders ADD COLUMN usps_last_poll_at INTEGER;
ALTER TABLE orders ADD COLUMN usps_next_poll_at INTEGER;
ALTER TABLE orders ADD COLUMN usps_backoff_sec INTEGER;
ALTER TABLE orders ADD COLUMN usps_accepted_at INTEGER;
ALTER TABLE orders ADD COLUMN usps_flagged_at INTEGER;
ALTER TABLE orders ADD COLUMN usps_flag_reason TEXT;

CREATE TABLE IF NOT EXISTS shipment_events (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  tracking_number TEXT,
  event_code TEXT,
  event_type TEXT,
  event_at INTEGER,
  city TEXT,
  state TEXT,
  zip TEXT,
  country TEXT,
  status TEXT,
  status_category TEXT,
  unique_key TEXT NOT NULL,
  raw_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_shipment_events_unique ON shipment_events(order_id, unique_key);
CREATE INDEX IF NOT EXISTS idx_shipment_events_order ON shipment_events(order_id, event_at);
CREATE INDEX IF NOT EXISTS idx_orders_usps_poll ON orders(usps_next_poll_at);

CREATE TABLE IF NOT EXISTS app_cache (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
