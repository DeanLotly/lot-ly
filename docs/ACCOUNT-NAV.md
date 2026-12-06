# Account navigation: what the big marketplaces do, and what Lot-ly copies

Written for Feature 46. One page; sources linked at the end.

## What we looked at

| Site | Shape | Take-away |
|---|---|---|
| **eBay** | *My eBay* is one page with a short top row (Summary, Activity, Messages, Account) and a left sidebar under Activity (Buy, Lists, Purchase history, Sell). Account holds the rarely used pages: personal information, addresses, communication preferences, site preferences. Selling tools live in a **separate** area, *Seller Hub* (Overview, Orders, Listings, Marketing, Performance, Payments, Reports), opened from the Selling link. | Buying and selling are separate worlds. Rarely used account pages sit under one Account tab. A plain left sidebar, no all-caps labels. |
| **Vinted** | The profile tab is your wardrobe. Balance, orders, favourites and **Settings** sit behind the small profile picture, as one flat list. Settings is a list of plain-language rows (profile, payments, shipping, privacy, security). | A single short list. Many people complained when the list moved (see the Reddit threads), so the entry must be obvious and stay put. |
| **Etsy** | The "You" avatar dropdown carries *Purchases and reviews*, *Messages*, *Account settings* and, **separately**, *Shop Manager* (Orders & Shipping, Listings, Settings). Email, password, notifications and payment methods are all inside Account settings. | Six or seven links in an avatar menu. Seller tools are kept apart from buyer tools. |
| **Amazon** | *Your Account* is a grid of cards, each with a plain title and one line of help ("Your Orders: track, return, cancel…", "Login & security", "Your Addresses"). | Titles in everyday words, with a short help line, beat clever names. Baymard's testing says the cards must look identical and that users prefer *a few somewhat long pages* over a deep hierarchy. |
| **Phones (list menu / drill-down)** | Settings-style apps show one list per screen; picking a row replaces the list; a back control in the header names the level above. | Keep it two levels at most, give every level its own URL, make the back control go **up** the hierarchy (not through history), and never show 22 things at once. NN/g warns that sequential menus confuse people when the browser Back button and the in-menu Back differ, so the label says where it goes ("‹ Purchases"). |

## What we built

**Seven areas, plain words:** Overview, Purchases, Selling, Messages, Favorites, Wallet, Settings. Admins also get an Admin entry below a divider (not counted).

| Area | Holds |
|---|---|
| Purchases | Orders, Bids, Offers, Returns, Claims |
| Selling (a light Seller Hub) | Dashboard, My listings, Seller settings |
| Favorites | Favorites, Following, Recently viewed, Saved searches |
| Settings (one page, with sections) | Preferences, Notifications, Email, Security, Addresses, Help & support |

* **Header (desktop):** an avatar and name menu with Purchases, Selling, Messages, Favorites, Wallet, Settings, Admin (admins only) and Log out. Arrow keys and Escape work.
* **Account page (desktop):** a left sidebar of the seven areas. Only the open area unfolds its sections, so the sidebar is the only thing that changes height and the page content never moves sideways.
* **Account page (phone):** `/account` is a list menu (one row per area, with a help line, unread badges and Log out). A row drills into an area (`/account/purchases`, `/selling`, `/saved`, `/settings-menu`), each page has a back arrow that names its parent ("‹ Account", "‹ Purchases").
* **Admin home:** unchanged from the earlier F46 work: a *Needs attention* list, four headline numbers, everything else behind *More stats*.

## Sales and the to-ship badge (F48)

* **Sales** is its own page, `/account/sales`, and the first entry under Selling (Sales, Dashboard, My listings, Seller settings). It used to be a tab on Purchases > Orders. Purchases is now only what you bought (`/account/orders`), each page links to the other.
* Old links keep working: `/account/orders?view=selling` and `?view=sales` redirect to `/account/sales`, and seller notifications (item sold, late shipment, cancel requested) now link straight to Sales.
* **Needs shipping badge:** the number of your sales still waiting to be shipped shows on the Selling entry in the avatar menu and the sidebar and the mobile list, and as a small dot on the avatar. It comes from `to_ship` on page 1 of `GET /api/notifications` (already polled), which is one indexed count (`idx_orders_seller_pending`, partial on `status='pending'`). No extra polling.

## Compatibility

All 22 earlier section URLs (`/account/orders`, `/account/security`, ...) still work and open with the right area highlighted. Four new URLs exist only for the drill-down lists: `/account/purchases`, `/account/selling`, `/account/saved`, `/account/settings-menu` (on a desktop the last one is the Settings page). Routes are path based, so there are no hash links to keep.

## Sources

* eBay, *Using My eBay*: https://www.ca.ebay.com/help/account/my-ebay.html
* eBay, *Seller Hub*: https://export.ebay.com/en/services-tools/seller-hub/ and https://pages.ebay.com/selling/all-selling-in-seller-hub.html
* Vinted profile menu behaviour (members' reports): https://www.reddit.com/r/vinted/comments/1fgilb9/i_cant_see_my_balancefavouritesorders_etc/ and https://www.vinted.com/help/267-how-to-favourite-items
* Etsy account menu and Shop Manager: https://help.etsy.com/hc/en-us/articles/115015710308-What-to-Do-After-You-Sell-an-Item and https://www.insightagent.app/guides/etsy-account-settings-guide
* Amazon, *Your Account*: https://www.amazon.com/your-account
* Baymard, account dashboards: https://baymard.com/research-articles/cards-dashboard-layout and https://baymard.com/ecommerce-design-examples/58-account-dashboard
* Drill-down / list menu: https://vocab.design/drill-down-navigation, https://www.oreilly.com/content/how-to-enhance-the-navigation-experience-on-mobile-devices/, https://www.nngroup.com/articles/mobile-subnavigation/
