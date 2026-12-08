-- Sales tax on every order (Levi, Dec 8: "sales tax needs added at checkout always").
-- Per-state admin choice. NULL = default (collect in every state that has sales tax, including Oklahoma and Alaska's local taxes),
-- 1 = collect, 0 = don't collect. For Oklahoma, 0 means notice and reporting (the old default, now only used if an admin picks it).
ALTER TABLE sales_tax_states ADD COLUMN collect_override INTEGER;
-- Last Stripe Tax check of whether Lot-ly is registered to collect in the state: 1 yes, 0 no, NULL not checked (no keys yet).
ALTER TABLE sales_tax_states ADD COLUMN stripe_registered INTEGER;
ALTER TABLE sales_tax_states ADD COLUMN stripe_checked_at INTEGER;
-- What kind of tax line an order has: NULL = no tax collected, 'collected' = Stripe Tax amount added, 'pending_stripe' = the pre-Stripe
-- checkout (no card payments yet) so tax will be worked out when the buyer pays.
ALTER TABLE orders ADD COLUMN tax_mode TEXT;
