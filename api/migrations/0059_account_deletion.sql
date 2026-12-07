-- Self-serve account deletion (App Store rule 5.1.1(v)). See api/src/delete-account.js.
-- A deleted account stays as a row so orders, claims, returns and the payout ledger keep their records.
-- Its name becomes "Deleted member"; email, username, password, avatar, bio and addresses are wiped.
ALTER TABLE users ADD COLUMN deleted_at INTEGER;
