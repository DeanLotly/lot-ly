-- INFORM Consumers Act (high-volume seller checks) and DMCA copyright takedowns.
-- No raw tax IDs or bank numbers are stored here: those live with Stripe Express. We keep only status and dates.

CREATE TABLE IF NOT EXISTS inform_sellers (
  user_id TEXT PRIMARY KEY,
  active INTEGER NOT NULL DEFAULT 1,            -- 0 once the seller falls out of the 24-month lookback
  qualified_at INTEGER NOT NULL,                -- when the seller first met 200 sales AND $5,000 in a 12-month window
  first_seen_at INTEGER NOT NULL,
  hv_sales INTEGER NOT NULL DEFAULT 0,          -- best 12-month window: sales
  hv_cents INTEGER NOT NULL DEFAULT 0,          -- best 12-month window: gross revenue (cents)
  trailing_sales INTEGER NOT NULL DEFAULT 0,
  trailing_cents INTEGER NOT NULL DEFAULT 0,
  disclosure_required INTEGER NOT NULL DEFAULT 0, -- $20,000+ in a 12-month window
  disclosure_required_at INTEGER,
  checked_at INTEGER,
  -- information the seller gives us (45f(a)(1))
  contact_name TEXT,
  contact_phone TEXT,
  contact_provided_at INTEGER,
  bank_status TEXT NOT NULL DEFAULT 'pending',  -- pending | stripe  (bank account is held by Stripe Express)
  tax_status TEXT NOT NULL DEFAULT 'pending',   -- pending | stripe  (tax ID is held by Stripe Express)
  -- verification (45f(a)(2))
  verification_status TEXT NOT NULL DEFAULT 'pending',  -- pending | verified
  verified_at INTEGER,
  verification_method TEXT,
  -- yearly re-certification (45f(a)(1)(B))
  last_certified_at INTEGER,
  cert_notice_at INTEGER,
  -- notice -> deadline -> suspension path
  need_started_at INTEGER,
  due_at INTEGER,
  reminded_at INTEGER,
  final_notice_at INTEGER,
  suspend_after_at INTEGER,
  suspended_at INTEGER,
  suspend_reason TEXT,
  -- what buyers see for $20,000+ sellers (45f(b))
  disc_name TEXT,
  disc_line1 TEXT,
  disc_city TEXT,
  disc_state TEXT,
  disc_zip TEXT,
  disc_country TEXT,
  disc_no_business_address INTEGER NOT NULL DEFAULT 0,
  disc_returns_address INTEGER NOT NULL DEFAULT 0,
  disc_phone TEXT,
  disc_no_business_phone INTEGER NOT NULL DEFAULT 0,
  disc_provided_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_inform_active ON inform_sellers(active, qualified_at DESC);
CREATE INDEX IF NOT EXISTS idx_inform_suspended ON inform_sellers(suspended_at) WHERE suspended_at IS NOT NULL;

-- A plain history so there is a record of every notice and decision.
CREATE TABLE IF NOT EXISTS inform_events (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,          -- qualified | notice | reminder | final_notice | info_provided | verified | certified | suspended | restored | disclosure_provided | cleared
  note TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_inform_events_user ON inform_events(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS inform_config (key TEXT PRIMARY KEY, value TEXT);

-- ---------- DMCA ----------
CREATE TABLE IF NOT EXISTS dmca_notices (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,                 -- member | public
  submitter_user_id TEXT,
  claimant_name TEXT NOT NULL,
  claimant_company TEXT,
  claimant_address TEXT NOT NULL,
  claimant_phone TEXT,
  claimant_email TEXT NOT NULL,
  work TEXT NOT NULL,
  material TEXT NOT NULL,               -- links as sent
  signature TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',  -- open | actioned | rejected | withdrawn
  admin_note TEXT,
  reviewed_by TEXT,
  reviewed_at INTEGER,
  ip_hash TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dmca_notices_status ON dmca_notices(status, created_at DESC);

-- One row per listing named in a notice.
CREATE TABLE IF NOT EXISTS dmca_items (
  id TEXT PRIMARY KEY,
  notice_id TEXT NOT NULL,
  lot_id TEXT NOT NULL,
  seller_id TEXT,
  title TEXT,
  status TEXT NOT NULL DEFAULT 'open',  -- open | removed | rejected | restored
  removed_at INTEGER,
  restored_at INTEGER,
  strike_id TEXT,
  prev_status TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_dmca_items_notice ON dmca_items(notice_id);
CREATE INDEX IF NOT EXISTS idx_dmca_items_lot ON dmca_items(lot_id);
CREATE INDEX IF NOT EXISTS idx_dmca_items_seller ON dmca_items(seller_id, status);

CREATE TABLE IF NOT EXISTS dmca_counters (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL,
  notice_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  statement TEXT,
  signature TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'received',  -- received | forwarded | court_action | restored | rejected
  restore_after INTEGER NOT NULL,
  restore_by INTEGER NOT NULL,
  forwarded_at INTEGER,
  admin_note TEXT,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_dmca_counters_status ON dmca_counters(status, restore_by);
CREATE UNIQUE INDEX IF NOT EXISTS idx_dmca_counter_item ON dmca_counters(item_id);

CREATE TABLE IF NOT EXISTS dmca_strikes (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  notice_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  reversed_at INTEGER,
  reversed_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_dmca_strikes_user ON dmca_strikes(user_id, created_at DESC);
