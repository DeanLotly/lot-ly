# Product feeds: Google Merchant Center, Pinterest, Meta (Facebook/Instagram)

Public feed URLs (built by the API Worker at `/api/feeds/...`, served and cached for about 1 hour by the site Worker):

| Channel | URL | Format |
| --- | --- | --- |
| Google Merchant Center | https://lot-ly.com/feeds/google.xml | RSS 2.0, `xmlns:g="http://base.google.com/ns/1.0"` |
| Pinterest catalogs | https://lot-ly.com/feeds/pinterest.csv | UTF-8 CSV (Pinterest also accepts the Google XML) |
| Meta Commerce Manager | https://lot-ly.com/feeds/meta.csv (alias `/feeds/facebook.csv`) | UTF-8 CSV |

More than 5,000 eligible listings spill into `?page=2`, `?page=3`, ... (`X-Lotly-Feed-Pages` header says how many files there are).

## What is in the feed
Active, fixed-price listings that a buyer can buy now, with a photo and a price. Left out:
- sample listings (sellers with `users.is_demo = 1`) and QA accounts (`users.is_qa > 0`)
- drafts, scheduled, sold, ended, hidden, deleted
- listings held or removed in review (`lots.review_state`) and listings with an open flag in the admin review queue (`moderation_flags`)
- auctions (their price changes with every bid)
- local-pickup-only listings (`shipping_type = 'pickup'`)
- items held for one buyer by an accepted offer (active item-scope reservation)
- sellers who are suspended, deleted, or away and hidden from browse

Sold or removed listings drop out on the next rebuild (at most about 1 hour).

## Fields
id, title (max 150), description (plain text, max 5,000), link (canonical `/item/{id}-{slug}`), image_link (the original photo on
img.lot-ly.com, the largest copy; JPEG or PNG today), additional_image_link, availability (`in_stock` in XML, `in stock` in CSV),
price `NN.NN USD`, sale_price (shop-wide sales: price stays the list price), condition (`new` for new with/without tags, else `used`),
brand, identifier_exists (`no` only when there is no brand), google_product_category (mapped from the Lot-ly category),
product_type (Lot-ly category label), size, color, gender and age_group (the seller's optional "Who it's for" choice on clothing and shoe listings: women/men/unisex -> `female`/`male`/`unisex`; adult/kids/baby -> `adult`/`kids`/`infant`, or `newborn`/`toddler` when the title says so. With no choice, a guess from clear title words such as "women's M" or "kids"; otherwise left empty),
shipping (US, Standard, the listing's buyer shipping price; free = `0.00 USD`).

## Add the feeds
Google Merchant Center: Settings > Data sources > Add product source > Add products from a file > Enter a link to your file >
`https://lot-ly.com/feeds/google.xml` > set the schedule (daily).
Pinterest: Business hub > Catalogs > Data sources > Add data source > Provide a URL > `https://lot-ly.com/feeds/pinterest.csv`,
country United States, currency USD, scheduled daily.
Meta: Commerce Manager > Catalog > Data sources > Data feed > scheduled feed > `https://lot-ly.com/feeds/meta.csv`.
