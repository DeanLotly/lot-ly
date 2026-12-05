# Seller payouts & dashboard stats

> This describes the default **ledger** flow. Card payments and bank payouts through Stripe Connect are built behind `STRIPE_ENABLED` (off by default): see [PAYMENTS.md](./PAYMENTS.md).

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
- Not implemented yet: withdrawals / real payouts.
- **Auction close:** when an auction's `ends_at` has passed, the highest bid at or above reserve (if any) creates a pending order (`source = 'auction'`, same 5% + $0.70 fee). The lot becomes `sold`. No bid, or a high bid below reserve, sets `status = 'ended'` and `closed_reason` to `no_bids` or `reserve_not_met`. Close is idempotent (deterministic `ord_au_<lot_id>` / `msg_au_<lot_id>` plus the unique `orders.lot_id` index) and is run lazily on reads of `/api/lots`, `/api/orders`, `/api/claims`, `/api/stats`, `/api/admin`, `/api/my-bids`, `/api/my-lots`, and by a Worker cron every 10 minutes. Winner and seller get a `kind=system` message in their listing thread.
- **Relist:** the seller can `POST /api/lots/:id/relist` on an ended-unsold or refunded listing. That creates a **new** active lot (fresh id, bids and views reset, optional new price / type / end time) and sets `lots.relisted_to` / `relisted_from`. The original row stays `ended` or `sold` so orders and claims keep a stable `lot_id`. Already-relisted or still-open sold lots return 409.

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

## Buyer Protection claims (migration 0005)
The buyer-paid fee ("Buyer Protection fee", 5% + $0.70) is shown on listings. The seller is only paid after the buyer confirms receipt (or auto-confirm), and a claim holds that payout.

**Opening a claim** (`POST /api/claims`, buyer only): order must be `shipped`, or `delivered` less than 2 days ago (`CLAIM_WINDOW`). Rejected for `pending`, `confirmed` and `refunded` orders. Reasons: `not_received`, `not_as_described`, `damaged`, `counterfeit`, `other`; description (>= 5 chars) required; up to 5 photo URLs (http/https). One active claim per order (partial unique index), max 3 claims per order. Accepts `order_id` (or `lot_id` for the first UI).

**Claim states**: `open` -> seller `refund` (-> `resolved_refund`), `offer_return` (-> `return_offered`) or `dispute` (-> `disputed`); buyer `accept_return` (-> `return_accepted`), `withdraw` (-> `withdrawn`); either side `escalate` (-> `escalated`); admin `resolve` an `escalated` claim with outcome `refund` or `release`. The seller can still `refund` at any active state, including `escalated`. Active states: open, return_offered, return_accepted, disputed, escalated. Everything goes through `POST /api/claims/:id/action` (`{action, note}`) or `/resolve` (`{outcome, note}`); `GET /api/claims/:id` returns the allowed `actions` for the viewer. Messages: `POST /api/claims/:id/messages` (participants, and admins, while active). System events are recorded in the same thread.

**Money**
- While a claim is active: `confirm` returns 409, and the confirm / auto-confirm / release SQL itself has `NOT EXISTS (active claim)`, so a claim opened concurrently with a confirm can't be bypassed (tested: exactly one wins).
- **Refund** (`refundBuyer`, seller `refund` or admin `refund`): one D1 batch: order `shipped|delivered -> refunded` with `payout_status 'pending' -> 'refund_due'`; buyer `balance += orders.total` (item + fee) only if `refund_due`; `payout_status -> 'refunded'`. The seller is never credited. Replays and parallel requests match nothing in step 1 (tested with 4 parallel refunds: credited once).
- **Release to seller** (admin `release`): same pattern as confirm (`pending -> due -> paid`), order becomes `confirmed`. Credits the seller once; `delivered_at` is back-filled if the order hadn't been marked delivered.
- If the order can't be moved (already confirmed/refunded), the claim status change is rolled back to its previous state and 409 is returned.
- Claims can't be opened after confirm, after refund, or after the window; withdrawing a claim un-blocks confirm.

**Auto-confirm** (`autoConfirmDue`): delivered orders older than 2 days (`delivered_at + 2d <= now`) with no active claim are confirmed and the seller credited (max 25 per run). It runs in the same `runMaintenance` pass as auction close: lazily on the read paths listed above, and on the Worker's `*/10 * * * *` cron so it still happens while the site is idle.

**Admin**: a user with `users.is_admin = 1`, or whose id is listed in the `ADMIN_USER_IDS` env var (comma separated). Grant with e.g. `wrangler d1 execute lot-ly-db --remote --command "UPDATE users SET is_admin = 1 WHERE email = '...'"`. `GET /api/admin/claims?status=escalated` is the review queue; `/api/me` returns `is_admin`, and admins get an "admin" tab in Account. No admin exists by default.

**Stats**: refunded orders are excluded from `sales`, `revenue`, pending/completed payouts and the chart; `refunded`, `claims_to_respond` (open claims against the seller) and `claims_active` were added.


## Checkout (migration 0010)

Checkout is a required step before a buy-now purchase is created, and before the seller can ship an auction-won or accepted-offer order.

**Quote** (`GET /api/checkout?lot_id=` or `?order_id=`): item price, Buyer Protection fee (5% + $0.70), shipping, and total. Shipping comes from the listing: `shipping_type` is `flat`, `free`, or `pickup`, plus `shipping_cents` for a seller-set flat rate. Older listings without a type are inferred from the shipping notes (`free` / `included` / `prepaid` → free, `pickup` → pickup, otherwise flat at `$0` until the seller sets a rate). The buyer also gets any saved addresses.

**Complete** (`POST /api/checkout` or `POST /api/purchase` with an address): requires a shipping address (`address_id` or `name`, `line1`, `line2`, `city`, `state`, `zip`, `country`). The address is snapshotted onto the order (`ship_*` columns) and `checkout_completed_at` is set. `save_address` stores it in `addresses` (default if it is the first, or if `default_address` is set). Buy-now marks the lot sold and creates a `pending` order. Auction and accepted-offer orders are created as `awaiting_checkout`; the seller cannot ship until the buyer finishes checkout (then status becomes `pending`).

**Totals:** `orders.total = amount + fee + shipping`. Refunds return `total` to the buyer. When the buyer confirms receipt, the seller is credited `amount + shipping` (the platform keeps the fee). Pickup and free shipping use `shipping = 0`.

**Ledger only — Stripe later:** checkout does not charge a card. The `ledger` object on the quote (`method: "ledger"`) is the hook: a future change can create a PaymentIntent (or Checkout Session) for `total` cents, confirm payment, then call the same `runCheckout` path to snapshot the address and move the order to `pending`. No other money math has to change. Withdrawals / real payouts are still not implemented.

**Saved addresses:** `GET/POST /api/addresses`, `PUT /api/addresses/:id`, `DELETE /api/addresses/:id`, `POST /api/addresses/:id/default`.

## Demo content (`SHOW_DEMO`)

The Worker var `SHOW_DEMO` (default `true` in `api/wrangler.toml`) is the single switch for the sample catalog. Set it to `false` and redeploy `lot-ly-api` to hide demo sellers, their listings, and `is_demo` reviews site-wide (list, detail, seller pages, favorites, Open Graph). While it is on, demo sellers and listings are labeled, demo reviews say “Sample review”, and real users cannot purchase, offer, or bid on demo lots (`409`: "This is a demo listing and isn’t for sale."). Messaging a demo seller is still allowed.

## Safety (reports & blocks)

- **Reports:** `POST /api/reports` `{ subject_type: "listing"|"user", lot_id or user_id, reason, note }`. Reasons: spam, prohibited, counterfeit, harassment, inappropriate, scam, other. Admins see `GET /api/admin/reports?status=open|reviewed|dismissed|all` and `POST /api/admin/reports/:id` `{ status, admin_note }`.
- **Blocks:** `POST /api/blocks` `{ user_id }`, `DELETE /api/blocks/:userId`, `GET /api/blocks`. If either person has blocked the other they cannot message, offer, bid, or buy from each other. The blocker’s feed hides the blocked seller’s listings (and the reverse).
