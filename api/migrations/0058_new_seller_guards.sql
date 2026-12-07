-- Feature 67: fraud guards for new sellers.
-- A seller is "new" until they have 3 completed sales (see api/src/new-seller.js). New sellers' payouts are held 5 days
-- after delivery instead of 2, and they can't list an item over $250.
-- seller_limits_lifted = 1 lets an admin lift both for one seller (set in Admin > Users).
ALTER TABLE users ADD COLUMN seller_limits_lifted INTEGER NOT NULL DEFAULT 0;
-- Admins and the demo sellers are never held back.
UPDATE users SET seller_limits_lifted = 1 WHERE COALESCE(is_admin, 0) = 1 OR COALESCE(is_demo, 0) = 1;
