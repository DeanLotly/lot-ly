# Bundles, photo galleries, vacation mode (Feature 12)

Migration: `api/migrations/0013_bundles_gallery_vacation.sql`.

## Bundles
- Seller config (`GET/PUT /api/seller-settings`): `bundle_tiers` = `[{min, pct}]` (min 2..20 items, 1..50 %, pct non-decreasing), optional flat `bundle_shipping_cents` (null = highest shipping among the items). Suggested tiers: 2+ 10%, 3+ 15%, 5+ 20%.
- `POST /api/bundles/quote` and `POST /api/bundles/checkout` `{ lot_ids, address | address_id, save_address, seller_id? }`. Only fixed-price, active, non-demo lots from ONE seller; not your own; blocked pairs and away sellers are rejected.
- Money (cents): `subtotal = Σ price`, `discount = round(subtotal × pct / 100)`, `amount = subtotal − discount`, `fee = round(amount × 5%) + 70` (one Buyer Protection fee on the discounted subtotal), `shipping` = seller flat bundle shipping if set, otherwise the max of the items' shipping (all pickup → 0), `total = amount + fee + shipping`.
- Settlement is unchanged: seller is credited `amount + shipping` on confirmation (so the discount comes out of the seller's side), a refund returns the full `total` to the buyer.
- Atomicity: the order, its `order_items` rows and every lot's `active → sold` update run in one D1 batch with guards. If any lot sold, changed price or was ended meanwhile, the whole batch rolls back (409). `UNIQUE(order_items.lot_id)` is a second guard against double-selling. Pending offers on the lots are auto-declined.
- Every new order (single or bundle) gets `order_items` rows; `orders.lot_id` still points to the first lot for legacy rows/claims. Migration 0013 backfills `order_items` for old orders. Orders expose `items[]`, `subtotal`, `discount`, `discount_percent`, `item_count`; the title of a bundle order is "First item + N more".
- Bundle offers (Feature 26, migration `0025_bundle_offers.sql`): `POST /api/offers` accepts `{ lot_ids, amount }` for two or more buy-now items from one seller. The offer must be below the current bundled price. `offers.lot_id` is the first item (so the existing thread still works); `offer_items` stores the set. `GET /api/offers` and `GET /api/offers?lot_id=` attach `items`, `item_count`, and `is_bundle`, and include offers that contain that lot. Accept marks every lot sold and creates one `source: "offer"` bundle order in `awaiting_checkout` (ledger checkout, same totals: agreed amount, discount = current subtotal − amount, one fee, one combined shipping charge). Counter and decline use the existing offer bubbles; a mid-bundle sale or price change returns 409. Pending offers that include a sold lot (via `offer_items`) are auto-declined.

## Photos
- Up to 10 comma-separated keys in `lots.image_keys` (`MAX_PHOTOS`), the first is the cover (cards, Open Graph). Create/edit validate the count and de-duplicate keys; edit can't clear all photos. UI: add/reorder/set cover/remove on create and edit; detail view has thumbnails, swipe and ← → keys.

## Vacation mode
- `users.vacation_mode`, optional `vacation_until` (unix seconds, ≤ 1 year ahead), `vacation_message` (auto-reply).
- A seller is "away" while the mode is on and the return date (if any) is in the future. Expiry is lazy (queries compare the date) and the cron clears the flag.
- Away sellers' lots are hidden from browse/search/following/saved-search alerts but stay visible on the seller page and via direct link with `seller_away`; buy-now, checkout, bundles, bids, new offers and buyer counters return 409 (`seller_away: true`). The seller's existing counter-offers can still be accepted.
- Auto-reply: the first buyer message in a thread (once per 24h) gets a `kind = 'auto'` message from the seller.
