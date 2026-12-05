-- Feature 31: seller tools (auto-relist). Vacation mode, relist pointers, drafts,
-- duplicate and sold-elsewhere already exist (migrations 0007, 0013 and later routes).
ALTER TABLE lots ADD COLUMN auto_relist_max INTEGER NOT NULL DEFAULT 0;
ALTER TABLE lots ADD COLUMN auto_relist_count INTEGER NOT NULL DEFAULT 0;
