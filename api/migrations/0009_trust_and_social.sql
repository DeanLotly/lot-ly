-- Reviews, follows, and server-side favorites (Feature 8)
CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  order_id TEXT,
  reviewer_id TEXT NOT NULL,
  reviewee_id TEXT NOT NULL,
  role TEXT NOT NULL, -- buyer = buyer reviewing the seller; seller = seller reviewing the buyer
  rating INTEGER NOT NULL,
  body TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_order_reviewer ON reviews(order_id, reviewer_id) WHERE order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_reviews_reviewee ON reviews(reviewee_id, created_at DESC);

CREATE TABLE IF NOT EXISTS follows (
  follower_id TEXT NOT NULL,
  seller_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (follower_id, seller_id)
);
CREATE INDEX IF NOT EXISTS idx_follows_seller ON follows(seller_id);

CREATE TABLE IF NOT EXISTS favorites (
  user_id TEXT NOT NULL,
  lot_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, lot_id)
);
CREATE INDEX IF NOT EXISTS idx_favorites_lot ON favorites(lot_id);

-- Display-only demo reviews (no orders, is_demo=1) so demo seller pages aren't empty.
-- These never appear in sales/revenue stats because they are not tied to an order.
INSERT OR IGNORE INTO reviews (id, order_id, reviewer_id, reviewee_id, role, rating, body, is_demo, created_at) VALUES
  ('demo-rev-1', NULL, 'demo-jordan', 'demo-mira', 'buyer', 5, 'Lovely seller. Packed carefully and the measurements in the listing were spot on. Would buy from Mira again.', 1, 1795000000),
  ('demo-rev-2', NULL, 'demo-sam', 'demo-mira', 'buyer', 5, 'Quick replies and the item was just as described. Nice experience.', 1, 1795200000),
  ('demo-rev-3', NULL, 'demo-mira', 'demo-jordan', 'buyer', 4, 'Solid communication and the piece was clean. Shipping took a couple of extra days, but I''d still recommend Jordan.', 1, 1794800000),
  ('demo-rev-4', NULL, 'demo-priya', 'demo-jordan', 'buyer', 5, 'Great packaging and honest photos. Thank you!', 1, 1795300000),
  ('demo-rev-5', NULL, 'demo-ellis', 'demo-sam', 'buyer', 5, 'Sam described the condition honestly and included everything listed. Smooth transaction.', 1, 1794900000),
  ('demo-rev-6', NULL, 'demo-jordan', 'demo-sam', 'buyer', 4, 'Good seller. Item worked as expected. Happy with the purchase.', 1, 1795100000),
  ('demo-rev-7', NULL, 'demo-mira', 'demo-priya', 'buyer', 5, 'Fast to ship and clearly a regular seller of kids'' and sports gear. Super easy.', 1, 1795400000),
  ('demo-rev-8', NULL, 'demo-sam', 'demo-ellis', 'buyer', 5, 'Ellis knows vintage. The listing was detailed and the piece arrived safely.', 1, 1794700000),
  ('demo-rev-9', NULL, 'demo-priya', 'demo-ellis', 'buyer', 4, 'Nice find and fair price. Wrapped well for shipping.', 1, 1795500000),
  ('demo-rev-10', NULL, 'demo-mira', 'demo-jordan', 'seller', 5, 'Easy buyer, prompt confirmation. A pleasure.', 1, 1794850000);
