# Header and inbox (Feature 50)

Modeled on Vinted and Etsy: few things on the bar, all of them icons people already know.

**Desktop:** logo (home) · search · Sell · Watchlist (heart) · Messages · Notifications (bell) · avatar menu.
No text links. The avatar menu lists Purchases, Sales (to-ship badge), Following, Favorites, Wallet, Settings, Admin (admins only) and Log out.

**Phone:** the top bar has the logo, Watchlist, Notifications (or Sign in) and the search box. The bottom bar is Home, Search (focuses the box), Sell, Inbox and Profile.
Profile opens the drill-down list at `/account`.

**Offers are part of the inbox.** `/account/messages` and `/account/offers` share the tabs *Messages* and *Offers*. There is no offers icon.
The Messages / Inbox badge is *unread messages + offers waiting on you* (a buyer's offer on your listing, or a seller's counter to your offer).

**No new requests.** The badge reads data the app already polls: `GET /api/notifications` (page 1) now also returns `offers_pending`
(two indexed counts; migration 0048 adds a small partial index for the buyer side). Once the Offers tab has been opened, the number is computed from that list.

**Accessibility.** Every icon is a `<button>` with an `aria-label` that includes its count and a `title` tooltip. DOM order is the focus order: logo, search, Sell, Watchlist, Messages, Notifications, avatar.
The actions area has a fixed width on desktop so signing in does not move the search box.

Old routes (`/following`, `/watchlist`, `/account`, `/account/offers`, `/account/messages`, `/account/admin`) are unchanged.

## Make an offer
On a fixed-price listing the item page shows **Buy** and **Make an offer** side by side (not for the seller, not on auctions, not on demo listings).
The window shows the price, three suggestions (about 10, 15 and 20 percent off, never under the seller's minimum), your own amount, an optional note
(sent to the seller as a message after the offer) and one line about the Buyer Protection fee. Signed-out visitors get the sign-in window first.
Cards for fixed-price listings that take offers say **Offers welcome** in a row that is always reserved (`MASONRY_META` includes it), so the masonry does not shift.
