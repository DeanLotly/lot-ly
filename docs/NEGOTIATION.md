# Feature 39: Buy It Now, offer thresholds, cancellation rate

All amounts are integer cents. Rules live in `shared/negotiate.js` (pure, unit-tested) and `shared/cancel.js`.

## Buy It Now on auctions
* Seller sets an optional `buy_now_cents` when listing an auction (or editing one that has no bids).
  It must be at least 30% above the starting bid (rounded up to a cent) and not below the reserve.
* **Rule (same as eBay): BIN is on offer until the first bid; if the auction has a reserve, until the reserve is met.**
  Bids that leave the price under the reserve do not remove it. Ended or sold auctions never offer it.
* `POST /api/lots/:id/buy-it-now` (signed in, not the seller). One D1 batch (`api/src/buy-it-now.js`):
  1. conditional `UPDATE lots` (still active, BIN price unchanged, no leading bid / reserve unmet, not ended, no order) marks it
     sold, sets the buyer as the leader, price = BIN, bumps `auction_rev`, ends it now;
  2. `INSERT ... SELECT` order (`source = 'auction_bin'`, `awaiting_checkout`) only when step 1 just flipped the lot to this buyer;
  3. `INSERT ... SELECT` order item, only when the order exists.
  A bid that lands first makes step 1 match nothing (no order is written, buyer gets `bid_first`). A bid that lands after
  hits `placeProxyBid`'s conditional update and duplicate-key guard, so its max and bid rows roll back.
* Buyer is sent to checkout (same as an auction win or accepted offer). Seller gets `item_sold`; every other bidder gets
  `auction_lost` ("ended early").
* Public lot JSON: `buy_now_cents` is shown only while `buy_now_available`; the seller always sees what they set.
* Relist / duplicate keep the BIN price when it still fits the new start price.

## Private offer thresholds (buy-now listings)
* `auto_accept_cents`, `auto_decline_cents` on the lot; never in public JSON. Rule: decline < accept <= price.
* New buyer offer: `>= accept` -> accepted at once (order created, buyer goes to checkout); `< decline` -> stored as
  `declined` (`offers.auto_action = 'declined'`) and answered with a polite message that never contains a number.
* Counter-offers: a **buyer's** counter is checked the same way (accept -> accepted; decline -> 409 polite message and the
  seller's counter stays open). A seller's counter is never auto-settled.
* Bundles: auto-accept applies only when every item has one (bar = their sum); auto-decline sums the ones that are set.
* If an auto-accept cannot complete (item just sold, etc.) the offer simply stays pending for the seller.
* Editing the price or bulk-changing prices is refused when the new price would break the rules (the seller adjusts them).
* The older public "Minimum offer" stays as is.

## Cancellation rate (shop profile)
* `seller.cancellation` on `GET /api/sellers/:id`: seller-fault cancels (system cancels, or seller cancels whose reason is
  not "buyer asked me to") over orders created in the last 90 days that reached checkout. Shown only from 5 such orders.
* One read on `idx_orders_seller (seller_id, created_at)`. Public GET, edge-cached 30s like the rest of the shop page.
