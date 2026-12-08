-- Sales-tax groundwork (marketplace facilitator): per-state sales tracking, threshold alerts, a per-state "collecting" switch,
-- and the order columns for a collected sales-tax line. Everything that needs Stripe stays off until keys exist.

-- One row per tracked ship-to state, refreshed hourly by the cron. gross_* are cents (order totals minus any sales tax),
-- orders_* are counts. r12 = rolling 12 months, cy = this calendar year, py = last calendar year.
CREATE TABLE IF NOT EXISTS sales_tax_states (
  state TEXT PRIMARY KEY,
  gross_r12 INTEGER NOT NULL DEFAULT 0,
  orders_r12 INTEGER NOT NULL DEFAULT 0,
  gross_cy INTEGER NOT NULL DEFAULT 0,
  orders_cy INTEGER NOT NULL DEFAULT 0,
  gross_py INTEGER NOT NULL DEFAULT 0,
  orders_py INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ok',        -- ok | approaching | crossed (never goes back down by itself)
  pct REAL NOT NULL DEFAULT 0,              -- progress toward the threshold, whole-state basis below
  basis TEXT,                               -- r12 | cy | py: which window drives status
  approaching_at INTEGER,
  crossed_at INTEGER,
  collecting INTEGER NOT NULL DEFAULT 0,    -- admin switch: add sales tax at checkout (needs Stripe Tax); Oklahoma: 0 = notice and reporting
  updated_at INTEGER,
  collecting_changed_at INTEGER,
  collecting_changed_by TEXT
);

-- A record each time a state moves up a level. Nothing is emailed; the admin screen reads this.
CREATE TABLE IF NOT EXISTS sales_tax_alerts (
  id TEXT PRIMARY KEY,
  state TEXT NOT NULL,
  kind TEXT NOT NULL,                       -- approaching | crossed
  gross_cents INTEGER NOT NULL DEFAULT 0,
  orders INTEGER NOT NULL DEFAULT 0,
  basis TEXT,
  pct REAL,
  created_at INTEGER NOT NULL,
  acked_at INTEGER,
  acked_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_sales_tax_alerts_open ON sales_tax_alerts(acked_at, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_tax_alerts_once ON sales_tax_alerts(state, kind);

-- Collected tax is its own line. orders.total already includes it, so the payment and refund code is unchanged.
ALTER TABLE orders ADD COLUMN tax INTEGER NOT NULL DEFAULT 0;     -- cents of sales tax collected for the platform (0 when none)
ALTER TABLE orders ADD COLUMN tax_state TEXT;
ALTER TABLE orders ADD COLUMN tax_calc_id TEXT;                   -- Stripe Tax calculation
ALTER TABLE orders ADD COLUMN tax_txn_id TEXT;                    -- Stripe Tax transaction, created once paid
-- Oklahoma notice and reporting: 1 = this order got the "not collected" notice and belongs in the yearly buyer and state reports.
ALTER TABLE orders ADD COLUMN tax_notice INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_orders_ship_state_created ON orders(ship_state, created_at);
