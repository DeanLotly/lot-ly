# Seller payouts & dashboard stats

## Money flow
- Buyer pays `total = amount + fee`, where `fee = 5% of amount + $0.70` (all values in cents). The fee is a buyer-paid platform fee.
- Seller net for an order is always `orders.amount` (the item price). "Revenue (net of fees)" in the dashboard is the sum of `amount`, since the buyer pays the fee.
- **Funds are held, not credited, at purchase.** `POST /api/purchase` and an accepted offer only create a `pending` order (`orders.payout_status = 'pending'`). `users.balance` is untouched.
- **Credit happens exactly once, when the buyer confirms receipt** (`POST /api/orders/:id/confirm`, `delivered -> confirmed`). In one D1 batch (single transaction):
  1. `orders`: status -> `confirmed`, `payout_status` -> `due` (only if status was `delivered`)
  2. `users.balance += orders.amount` for the seller, only if that order's `payout_status = 'due'`
  3. `orders.payout_status` -> `paid`
  A repeated or raced confirm matches nothing in step 1, so steps 2-3 do nothing: no double credit.
- No backfill was needed: no seller had been credited before this change (the `balance` column did not exist in production until migration 0001, and there were no orders).
- Not implemented yet: withdrawals/real payouts, refunds, and releasing/refunding funds when a buyer-protection claim is open. A claim flow should block or reverse the `due -> paid` step.

## /api/stats (seller dashboard)
All derived from `orders` (seller side) plus `lots`/`offers`:
- `sales`, `revenue`: count and sum of `amount` over all the seller's orders.
- `payout_pending`: sum of `amount` for orders not yet `confirmed`; `payout_completed`: confirmed orders; `balance`: current available balance.
- `to_ship` (pending), `in_transit` (shipped), `awaiting_confirmation` (delivered), `completed` (confirmed).
- `active`, `sold_listings`, `ended` (expired unsold) from `lots.status`. There is no draft state in the data model, so no draft count.
- `pendingOffers`: pending offers on the seller's lots.
- `views_total`, `top_listings[].views`: `lots.views`, incremented by `POST /api/lots/:id/view` (frontend calls it once per listing per browser session; the seller's own views are ignored; not de-duplicated per visitor).
- `daily`: 30 UTC day buckets (oldest first, zero-filled) of order count and revenue.
- `top_listings`: top 5 by views + 5x offers + 5x bids (+100 if sold).
- Legacy keys `sold` and `total` are kept (`= sales`, `= revenue`).
