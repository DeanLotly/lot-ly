-- Private, cookie-free traffic analytics (admin only).
-- A page view stores a path, the referrer's domain, UTM tags, a device type, a country, and a visitor hash that
-- changes every day (SHA-256 of IP + browser + that day's random salt). The IP itself is never stored, and each
-- day's salt is deleted after two days, so old hashes can't be recomputed or linked across days.

-- Raw views: kept for 8 days, then dropped. The cron rolls them into traffic_daily first.
CREATE TABLE IF NOT EXISTS traffic_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,            -- YYYY-MM-DD (UTC)
  ts INTEGER NOT NULL,
  vid TEXT NOT NULL,            -- daily-rotating hash, 24 hex chars
  path TEXT NOT NULL,           -- normalised: /item/:id, /shop/:name, /search ...
  ref TEXT,                     -- referrer domain only (NULL = direct or same site)
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  device TEXT,                  -- mobile | tablet | desktop
  country TEXT                  -- 2-letter code from Cloudflare, or NULL
);
CREATE INDEX IF NOT EXISTS idx_traffic_views_day ON traffic_views(day);

-- One random salt per UTC day. Rows older than yesterday are deleted.
CREATE TABLE IF NOT EXISTS traffic_salts (
  day TEXT PRIMARY KEY,
  salt TEXT NOT NULL
);

-- Daily rollups, kept for 400 days. kind: total | path | ref | utm | device | country. key '' for total.
-- visitors = distinct daily hashes that day (so a weekly figure is a sum of daily visitors, not unique people).
CREATE TABLE IF NOT EXISTS traffic_daily (
  day TEXT NOT NULL,
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  views INTEGER NOT NULL DEFAULT 0,
  visitors INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, kind, key)
);
