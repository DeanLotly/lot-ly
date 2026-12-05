-- Feature 46: vacation auto-reply template, handling-time pause, combined-shipping rules, and a shared cache version.

-- (a) The seller's own auto-reply template (NULL = use the note, then the default text) and an off switch.
ALTER TABLE users ADD COLUMN vacation_reply TEXT;
ALTER TABLE users ADD COLUMN vacation_reply_off INTEGER NOT NULL DEFAULT 0;
-- Seconds of an unshipped order's handling time that the seller spent away. Added to ship-by, so a vacation never makes an order late.
ALTER TABLE orders ADD COLUMN handling_paused_seconds INTEGER NOT NULL DEFAULT 0;

-- (b) The seller's default combined-shipping rules as JSON (see shared/combined-shipping.js); NULL = the old behaviour.
ALTER TABLE users ADD COLUMN combined_ship TEXT;

-- (c) One row. Every public write bumps v; each Worker isolate re-checks it at most every few seconds and drops its
-- in-memory public-read cache when it moved, so a sale or a vacation shows up everywhere within seconds.
CREATE TABLE IF NOT EXISTS cache_version (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  v INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO cache_version (id, v) VALUES (1, 0);
