# In-app notifications

Lot-ly has an in-app notification center only (no email, SMS, or push). Events are written to the `notifications` table and shown in the header bell and at `/account/notifications`.

## API

- `GET /api/notifications?page=1&limit=20` — paginated list for the signed-in user, plus `unread_count`, `total`, `has_more`, `next_page`.
- `POST /api/notifications/:id/read` — mark one notification read.
- `POST /api/notifications/read-all` — mark all of the current user's notifications read.
- `GET /api/notifications/prefs` and `PUT /api/notifications/prefs` — optional per-type toggles. Omitted keys default to on. A type set to `false` is not inserted.

## Types and links

| type | when | typical link |
|---|---|---|
| `offer_received` | buyer sends an offer | `/account/offers` |
| `offer_accepted` | seller accepts | `/account/orders` |
| `offer_declined` | seller declines | `/account/offers` |
| `offer_countered` | the other party counters a pending offer | `/account/offers` |
| `offer_expired` | a pending offer or counter hit the 48-hour limit | `/account/offers` |
| `saved_search_match` | a new or relisted lot matches a saved search | `/item/:id` |
| `price_drop` | a favorited fixed-price listing was lowered | `/item/:id` |
| `item_sold` | buy-now, accepted offer, or auction sale (seller) | `/account/orders` |
| `order_shipped` / `order_delivered` | order tracking | `/account/orders` |
| `order_confirmed` | buyer confirms or auto-confirm after the claim window | `/account/orders` |
| `auction_won` | winning bidder when an auction closes | `/account/orders` |
| `auction_outbid` | a higher bid is placed | `/item/:id` |
| `auction_ended` | auction ended with no sale (seller) | `/item/:id` |
| `new_message` | a user message (not system) | `/account/messages/:convId` |
| `claim_opened` / `claim_updated` / `claim_resolved` | buyer-protection claims | `/account/claims` |
| `review_received` | the other party leaves a review | `/account/orders` |
| `new_follower` | someone follows you | `/seller/:followerId` |
| `checkout_needed` | auction-won or accepted-offer order awaits an address | `/account/orders` |

Actors are not notified of their own actions.

## Idempotency

Each row has `event_key` unique per `user_id`. Inserts use `INSERT OR IGNORE`. Cron-safe examples:

- `auction_won:{lotId}`, `auction_ended:{lotId}`, `item_sold:{orderId}`
- `checkout_needed:{orderId}`, `order_confirmed:{orderId}` (manual or auto)
- `order_shipped:{orderId}`, `order_delivered:{orderId}`
- `offer_received:{offerId}`, `offer_accepted:{offerId}`, `offer_declined:{offerId}`
- `auction_outbid:{lotId}:{prevBidderId}:{bidId}`
- `new_message:{messageId}`, `new_follower:{sellerId}:{followerId}`
- `claim_opened:{claimId}`, `claim_updated:{claimId}:{action}`, `claim_resolved:{claimId}`
- `review_received:{reviewId}`

`GET /api/notifications` (and other read paths already in the maintenance list) runs the same auction-close / auto-confirm maintenance as other routes, so the badge stays current.


## Negotiation and alerts (Feature 11)

- Offers form a chain per listing + buyer (cap 3 rounds). Either the buyer or the seller can accept, decline, or counter when it is their turn. Offers expire 48 hours after the last round (lazy on offer reads + the same cron/maintenance as auction close). Accepting any round creates an `awaiting_checkout` order; other pending offers on that lot are auto-declined.
- Optional `lots.min_offer_cents`: offers below the threshold are auto-declined and not sent to the seller.
- Saved searches: `GET`/`POST /api/saved-searches`, `PUT`/`DELETE /api/saved-searches/:id`. Matching uses the same filters as `GET /api/lots`. Notifications are idempotent on `saved_search_match:{searchId}:{lotId}`.
- Price drops: `PUT /api/lots/:id` (seller, active lots only). Lowering a fixed price notifies favoriters (`price_drop:{lotId}:{newPrice}`) and sets `previous_price` / `price_dropped_at` for a 7-day badge.

## Saved-search alerts and the email digest (F48)

- Every saved search has two switches, both on the Saved searches page: **Tell me in the app** (`alerts`, default on) and **Also email me a daily digest** (`email_digest`, default off, only available while alerts are on). Turning alerts off also turns the digest off and drops any waiting rows. `PUT /api/saved-searches/:id` takes `{ alerts, email_digest }`.
- A new listing is matched against `saved_searches WHERE alerts=1 AND category IN ('', <lot category>)` (partial index `idx_saved_searches_match`; `category` is copied out of the filters so the query stays cheap), capped at 400 searches per new listing. Text, price and condition filters are then checked in memory, and blocked pairs are looked up once per user. A match creates the in-app notification (idempotent on `saved_search_match:{searchId}:{lotId}`) and, when that search has the digest on, one `saved_search_hits` row.
- **Batching:** the per-minute cron only does digest work every 30 minutes (`digestPassDue`). It reads only waiting rows (partial index `idx_ss_hits_waiting`), sends at most one email per person per day, then marks the rows `emailed_at`. Rows older than 3 days are pruned unsent, finished rows after 14 days.
- **Respecting settings:** the digest follows the existing notification settings (the saved-searches email setting, unsubscribe, quiet hours, unverified or undeliverable addresses). Quiet hours, an unverified address or a failed send leave the rows waiting for the next pass; opting out consumes them silently.
- Tests use a faked mail provider, so they can never send real mail.

### New matches count (F49)
- `saved_searches.new_matches` (migration 0047) goes up by one when a new listing matches and the in-app alert was created (so a listing that is edited or relisted is not counted twice), up to 99. The same `UPDATE` that already stores `last_match_at` does it, so showing the count costs no extra reads.
- The Saved searches page shows it as a "3 new" pill. Opening the search from that page starts it again from zero (`PUT /api/saved-searches/:id` with `{ "seen": true }`). A search with alerts off keeps no count.
