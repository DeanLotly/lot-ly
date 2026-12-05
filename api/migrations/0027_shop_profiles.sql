-- Feature 28: Vinted-style shop profiles (bio, city, avatar, policies, review reply/photo/hide).
ALTER TABLE users ADD COLUMN avatar_key TEXT;
ALTER TABLE users ADD COLUMN shop_city TEXT;
ALTER TABLE users ADD COLUMN shop_bio TEXT;
ALTER TABLE users ADD COLUMN shop_policies TEXT;
ALTER TABLE users ADD COLUMN shop_shipping TEXT;
ALTER TABLE users ADD COLUMN shop_returns TEXT;

ALTER TABLE reviews ADD COLUMN photo_key TEXT;
ALTER TABLE reviews ADD COLUMN reply TEXT;
ALTER TABLE reviews ADD COLUMN reply_at INTEGER;
ALTER TABLE reviews ADD COLUMN hidden_at INTEGER;
ALTER TABLE reviews ADD COLUMN hidden_by TEXT;

CREATE TABLE IF NOT EXISTS follower_listing_notices (
  follower_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  day INTEGER NOT NULL,
  lot_id TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (follower_id, seller_id, day)
);
CREATE INDEX IF NOT EXISTS idx_follower_notices_day ON follower_listing_notices(day);

-- Demo shop copy so public /shop pages have an About tab without test accounts.
UPDATE users SET
  shop_city = 'Austin',
  shop_bio = 'I list kids'' gear, sports equipment and home goods I no longer use. Happy to answer questions and ship quickly.',
  shop_shipping = 'I ship from Austin within 1–2 business days. Prepaid USPS Ground is included on most listings.',
  shop_returns = 'Returns accepted within 14 days if the item is not as described.'
WHERE id = 'demo-priya' AND (shop_bio IS NULL OR shop_bio = '');

UPDATE users SET
  shop_city = 'Brooklyn',
  shop_bio = 'Vintage clothing and careful measurements. I photograph everything in natural light.',
  shop_shipping = 'Ships within 2 business days from Brooklyn.',
  shop_returns = 'Returns accepted within 14 days of delivery.'
WHERE id = 'demo-mira' AND (shop_bio IS NULL OR shop_bio = '');

UPDATE users SET
  shop_city = 'Chicago',
  shop_bio = 'Home goods, books and the occasional collectible. Packed with care.',
  shop_shipping = 'I usually ship the next business day.',
  shop_returns = '14-day returns if the item does not match the listing.'
WHERE id = 'demo-jordan' AND (shop_bio IS NULL OR shop_bio = '');
