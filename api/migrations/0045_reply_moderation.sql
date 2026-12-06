-- Feature 47: moderation of seller replies to reviews.
-- A removed reply keeps its text (private, admins only) so a moderator can restore it, and a short reason the seller is shown.
ALTER TABLE reviews ADD COLUMN reply_removed_text TEXT;
ALTER TABLE reviews ADD COLUMN reply_removed_note TEXT;
-- The queue reads recent replies newest first; without this it would scan every review.
CREATE INDEX IF NOT EXISTS idx_reviews_reply_at ON reviews(reply_at) WHERE reply_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_reviews_reply_removed ON reviews(reply_removed_at) WHERE reply_removed_at IS NOT NULL;
-- One open report per person per reply, and the queue's "reported" filter reads open reply reports only.
CREATE UNIQUE INDEX IF NOT EXISTS idx_reports_reply_once ON reports(subject_id, reporter_id) WHERE subject_type = 'review_reply' AND status = 'open';
