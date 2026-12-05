# Seller protections and reports (Feature 43)

Migration `0041_seller_protections.sql` (apply to D1 **before** deploying the API).

## (a) Buyer requirements, blocking, unpaid strikes
One gate decides every "may this person deal with this seller": `buyerGate` in `api/src/protections.js`.

| Action | Where | Checks |
|---|---|---|
| `buy` | purchase, BIN, bundle quote/checkout, second-chance accept | block, unpaid-strike rule |
| `offer` | `POST /api/offers` | block, unpaid-strike rule |
| `bid` | `POST /api/bids` | block, unpaid-strike rule, verified email, prior purchase (over the threshold) |
| `message` | `POST /api/messages`, conversation reply, reserve | block only |
| `checkout` | `POST /api/checkout` for an existing order | block only |

* Blocks stay in `blocks` (profile and thread Block buttons, `GET/POST/DELETE /api/blocks`). A blocked person gets a polite,
  non-revealing message (`code: "unavailable"`); the member who set the block hears `blocked_by_you`.
* Shop-wide settings live on `users` (`req_unpaid_block`, `req_verified_email`, `req_prior_purchase`, `req_bid_threshold_cents`)
  and are read/written through `GET/PUT /api/seller-settings` (`settings.requirements`, body fields `req_*`, `req_bid_threshold` in dollars).
  Threshold 0 means every auction. Verified-email and prior-purchase failures are explained (`verify_email`, `needs_purchase`); the
  strike rule is never explained.
* **Strikes** (`buyer_strikes`): one per voided unpaid order, unique per order. Counted per buyer across all sellers over 90 days; 2 gates.
  The rule only applies to sellers who switched it on.
* **Unpaid orders**: `awaiting_checkout` orders get `checkout_due_at` (created + 3 days; stamped by the cron for older rows). The
  per-minute cron (`sweepUnpaidOrders`) cancels lapsed ones through `voidUnpaidOrder`: status `refunded`, `cancel_reason='nonpayment'`,
  `cancel_by='buyer'` (so it stays out of `SELLER_FAULT_SQL`), strike recorded, both parties notified, thread note. The seller can cancel
  early with `POST /api/orders/:id/cancel-unpaid` once the order is 24 hours old (same effect, strike reason `seller_cancelled`).
* Stripe `awaiting_payment` abandonment is unchanged (buy-now carts are released, no strike; offer/auction orders return to checkout
  and then follow the 3-day rule).
* `idx_orders_lot` is relaxed so a nonpayment-voided order no longer holds the listing (needed for second chance).

## (b) Second-chance offers (`second_chance_offers`)
* Eligible: single-item auction, not relisted, and either the latest order was cancelled for nonpayment, or the auction ended
  `reserve_not_met` with no order. Candidates are the other bidders (from `auction_maxes`), highest max first, excluding the
  non-payer, anyone already offered, strike-gated or blocked bidders.
* `GET /api/lots/:id/second-chance` (seller: candidates + offers; others: their own offers), `POST` `{ buyer_id }` creates the offer
  at that bidder's `max_amount`, valid 48 hours. One `pending` offer per listing (partial unique index).
* `POST /api/second-chance/:id/accept` creates an `awaiting_checkout` order (`source = 'second_chance'`, counted as an auction win in
  insights) and the buyer continues in the normal checkout; `decline` (buyer) / `withdraw` (seller).
* The cron expires lapsed offers (`sweepSecondChances`); reads also expire lazily. Sending an offer waives the reserve. Listings
  with stock (quantity/variations) are not eligible (auctions are single items).
* Notifications: `second_chance_offer`, `second_chance_response` (auctions category), `item_sold` and `checkout_needed` on accept.

## (c) Seller sales CSV
`GET /api/sales.csv?from=YYYY-MM-DD&to=YYYY-MM-DD&tz=<getTimezoneOffset>` (or `?days=N`). Streamed in 500-row pages, capped at
10,000 rows and 366 days. One row per order line: `date, order_id, item, variant, quantity, source, price, discount, shipping,
fees, net, status, buyer`. Shipping and discount sit on an order's first line so lines add up to the payout; `fees` is `0.00`
(sellers pay none); cancelled/refunded rows have net `0.00` (`cancelled_unpaid`, `cancelled`, `refunded`). Text cells starting with
`= + - @` are prefixed with `'` so spreadsheets never run them.

## Testing
* Unit: `api/tests/f43.test.mjs`. e2e: `e2e/flows/25-seller-protections.mjs` (uses `POST /api/admin/e2e/age` to move a throwaway
  auction or order's clock; it only touches qa-e2e accounts).
