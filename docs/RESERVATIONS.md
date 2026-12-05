# Reservations, scheduled listings and detailed ratings (Feature 42)

## Reserve for a buyer
Seller-only, buy-now listings only (auctions are decided by bids).

* `POST /api/lots/:id/reserve` `{ buyer_id | offer_id, hours: 24|48, variant_id?, quantity? }`
* `POST /api/lots/:id/release` `{ reservation_id | buyer_id }` (seller, or the reserved buyer)
* `GET  /api/lots/:id/reservations` (seller: every live hold; buyer: their own)

Who can be reserved for: someone who has messaged the seller about the listing or made an offer on it. `offer_id` reserves
for that offer's buyer (and uses the offer's variant). An already accepted offer is refused with `offer_accepted`: an accepted
offer creates an awaiting-checkout order, which already holds the unit. Bundle offers are reserved per item from the thread.

### Scope (the choice)
| Listing | What a hold covers |
|---|---|
| single item (no quantity) | the whole listing (`scope = 'item'`; one live hold at a time) |
| quantity, no variations | N units of the pool (`scope = 'units'`, `quantity = N`) |
| variations | N units of ONE variant (`scope = 'units'`, `variant_id`); other variants stay on sale |

A buyer has at most one live hold per listing. A seller can hold 30 at once. Holds last 24 or 48 hours.

### Enforcement
* Stock is only available to other buyers as `quantity - units held for others` (`stock.js`: `decrementStatement` guards the UPDATE, `pickStock` reports `reserved`).
* Single-item purchases add `NOT EXISTS (live hold for someone else)` to the UPDATE itself, so a buy racing a reserve cannot both win (checkout, accepting an offer, bundles).
* Offers and bundle adds from other buyers get `409 { code: 'reserved' }`.
* Item pages carry `reserved` (everything held from the viewer's point of view), `reservation.mine`, `reservation.held_others`, and each variant's `held`. Cards carry `reserved`. Owners see `reservation.reservations`.
* The hold becomes `completed` when the buyer buys, `released` on early release (or when the listing is deleted), `expired` when the cron (every minute) sweeps it. The buyer and seller are notified (`item_reserved`, `reservation_released`, `reservation_ended`; in-app only) and the thread gets a system message.

## Scheduled listings
`POST /api/lots` / `PUT /api/lots/:id` accept `go_live_local` (`YYYY-MM-DDTHH:mm`, the seller's wall clock) + `timezone` (IANA), or `go_live_at` (ISO with offset, or epoch seconds). The moment is stored in UTC (`lots.scheduled_at`, with `scheduled_tz` for display). 2 minutes to 60 days ahead, 100 per seller.

* status `scheduled`: 404 on public detail, absent from search, feeds, shops and sitemaps; owner sees it in My listings as Scheduled with `scheduled_label`.
* The every-minute cron (`activateScheduledListings`) turns due listings `active`, resets `created_at` to the go-live moment (so they sort as new), starts auction clocks, notifies the seller (`listing_live`) and sends the followers' new-listing alerts. Nothing is sent at creation.
* `PUT { unschedule: true }` moves it to drafts; `POST /api/lots/:id/publish` publishes it now; a draft can be scheduled with `go_live_*`.

## Detailed seller ratings
`POST /api/reviews` accepts `sub_ratings: { item, shipping, comms }` (each 1-5, blank = not rated; buyer reviews of a seller only). `users.sub_*_avg/_n` are kept in step (also on hide/unhide and hourly). `seller.sub_ratings` (shop profile) and `lot.seller_sub_ratings` (item page) list only the dimensions with 3 or more ratings. Reviews without sub-ratings are unaffected.

## Cached lists and `fresh=1`
Anonymous list GETs are cached (edge cache + snapshot layer). `fresh=1` now bypasses both the edge-cache read and write, as well as the snapshot layer.
