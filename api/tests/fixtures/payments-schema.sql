-- Subset of the production schema (tables/columns Feature 30 reads or writes); migration 0029 is applied on top in tests.
CREATE TABLE users (
  id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT, balance INTEGER DEFAULT 0, is_admin INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE lots (
  id TEXT PRIMARY KEY, seller_id TEXT NOT NULL, title TEXT NOT NULL, status TEXT DEFAULT 'active', current_bid INTEGER DEFAULT 0, listing_type TEXT DEFAULT 'fixed'
);
CREATE TABLE orders (
  id TEXT PRIMARY KEY, lot_id TEXT NOT NULL, buyer_id TEXT NOT NULL, seller_id TEXT NOT NULL,
  amount INTEGER NOT NULL, fee INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'purchase', status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL, shipped_at INTEGER, delivered_at INTEGER, confirmed_at INTEGER, updated_at INTEGER,
  payout_status TEXT NOT NULL DEFAULT 'pending', refunded_at INTEGER, shipping INTEGER NOT NULL DEFAULT 0, shipping_type TEXT,
  checkout_completed_at INTEGER, item_count INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX idx_orders_lot ON orders(lot_id);
CREATE TABLE order_items (
  id TEXT PRIMARY KEY, order_id TEXT NOT NULL, lot_id TEXT NOT NULL, price INTEGER NOT NULL, position INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX idx_order_items_lot ON order_items(lot_id);
CREATE TABLE wallet_transactions (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, type TEXT NOT NULL, amount INTEGER NOT NULL, order_id TEXT, lot_id TEXT, description TEXT, created_at INTEGER NOT NULL
);
