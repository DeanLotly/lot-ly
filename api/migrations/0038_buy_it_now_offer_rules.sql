-- Feature 39: Buy It Now on auctions, private offer auto-accept / auto-decline thresholds, auto-decided offers.
ALTER TABLE lots ADD COLUMN buy_now_cents INTEGER;
ALTER TABLE lots ADD COLUMN auto_accept_cents INTEGER;
ALTER TABLE lots ADD COLUMN auto_decline_cents INTEGER;
-- 'accepted' or 'declined' when the offer was settled by the seller's thresholds rather than by hand.
ALTER TABLE offers ADD COLUMN auto_action TEXT;
