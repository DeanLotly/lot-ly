-- Feature 45: vacation options, seller replies you can edit, and a default ship-from on the seller profile.

-- (a) Vacation mode. Hiding listings from browse and search becomes the seller's choice (sellers already away keep the
-- old behaviour: hidden). vacation_started_at tells a short break from a long one; vacation_back_for marks a finished
-- stint whose followers still need the "back" notice, and the cursor lets the cron send it in small batches.
ALTER TABLE users ADD COLUMN vacation_hide INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN vacation_started_at INTEGER;
ALTER TABLE users ADD COLUMN vacation_back_for INTEGER;
ALTER TABLE users ADD COLUMN vacation_back_cursor TEXT;
UPDATE users SET vacation_hide = 1, vacation_started_at = CAST(strftime('%s','now') AS INTEGER) WHERE vacation_mode = 1;
CREATE INDEX IF NOT EXISTS idx_users_vacation_back ON users(vacation_back_for) WHERE vacation_back_for IS NOT NULL;

-- (b) Seller replies to reviews: editable for 7 days after posting; a moderator can remove a reply.
ALTER TABLE reviews ADD COLUMN reply_edited_at INTEGER;
ALTER TABLE reviews ADD COLUMN reply_removed_at INTEGER;
ALTER TABLE reviews ADD COLUMN reply_removed_by TEXT;

-- (c) Default ship-from on the seller profile. Private to the seller; presets and listings read it.
ALTER TABLE users ADD COLUMN ship_from_name TEXT;
ALTER TABLE users ADD COLUMN ship_from_line1 TEXT;
ALTER TABLE users ADD COLUMN ship_from_line2 TEXT;
ALTER TABLE users ADD COLUMN ship_from_city TEXT;
ALTER TABLE users ADD COLUMN ship_from_state TEXT;
ALTER TABLE users ADD COLUMN ship_from_zip TEXT;
