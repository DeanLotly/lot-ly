-- Feature 50: the header Inbox badge counts offers that wait on the member. A buyer's side is "a seller counter is pending",
-- answered from this small partial index (only pending rows are in it), so the notification poll reads almost nothing.
CREATE INDEX IF NOT EXISTS idx_offers_pending_buyer ON offers(buyer_id) WHERE status = 'pending';
