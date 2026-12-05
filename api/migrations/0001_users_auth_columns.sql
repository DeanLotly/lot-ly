-- The live users table was missing the columns the auth/balance code relies on
-- (register/login/purchase failed with "no column named password_hash").
ALTER TABLE users ADD COLUMN password_hash TEXT;
ALTER TABLE users ADD COLUMN name TEXT;
ALTER TABLE users ADD COLUMN balance INTEGER DEFAULT 0;
