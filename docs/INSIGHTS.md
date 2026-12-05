# Seller insights (Feature 40)

Private tools for sellers. All reads are bounded and cached; none of them add a table (one new notification type only).

## (a) Sold-price chart
`GET /api/lots/:id/sold-similar` (public, cached) now also returns `trend` (up to 30 `{t, p}` points, oldest first), `market`
(`source`, `n`, `low`, `mid`, `high`) and `nudge`. `GET /api/price-suggest` returns `points` when the evidence is sold prices.
The chart (`SoldPriceChart` in `frontend/src/lib.jsx`, geometry in `shared/insights.js#buildChart`) shows on the **owner's**
item page and in the listing form's price suggestion. The SVG is `aria-hidden`; the same data is a real `<table>` that is
visually hidden (`.sr-only`) until "Show as table" is pressed, and a summary sentence precedes the chart. It needs 2+ points.

## (b) "Price above market"
`shared/insights.js#priceNudge`: an **active, fixed-price** listing is nudged when there are at least 3 comparables (sold, else
similar active listings, same engine as Feature 38) and the price is more than 10% above the top of the typical range **and**
more than 25% above the typical (median) price. "Lower to $X" sets the price to the top of the typical range. It calls the
ordinary `PUT /api/lots/:id` price edit, so `price_dropped`, `previous_price` and the watchers' `price_drop` notice all work as
before. Auctions and sold listings are never nudged. Shown on the owner's item page (`OwnerMarket`) and on the dashboard
(`GET /api/me/price-nudges`, up to 10 listings, 60 listings examined).

## (c) Sales by source
`GET /api/me/sales-breakdown?days=7|30|90|365` (default 30): one grouped read over `orders` (`idx_orders_seller`), refunded
orders excluded. Sources: Buy now (`purchase`), Buy It Now (`auction_bin`), Auction win (`auction`), Accepted offer (`offer`),
Auto-accepted offer (`offer` whose accepted offer has `auto_action = 'accepted'`), Bundle (`item_count > 1`, however it was
agreed). Counts and item-price totals (before fees).

## (d) Watcher notice
When Buy It Now ends an auction, everyone watching it who did **not** bid (and is not the buyer or seller) gets a
`watched_auction_ended` in-app notice (category: Auctions; no instant email). Bidders keep the existing
"Auction ended early" notice, so nobody gets two. `eventKey` is per lot and user, so a retry cannot duplicate it.

## Cost
- Comparable pools are shared: the active pool and the sold pool for the nudge feed are reused for 60 s inside an isolate
  (`?fresh=1` bypasses). A seller's own nudges and breakdown are reused for 60 s and dropped when they change a price or sell.
- Item pages add no request: the chart and nudge ride on the existing `sold-similar` response (cached 120 s for everyone).
- Dashboard: two small GETs, only when the dashboard opens.
