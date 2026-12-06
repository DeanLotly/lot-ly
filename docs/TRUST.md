# Reviews, follows, and favorites

## Reviews
Two-way, Vinted-style: after an order is **confirmed** (buyer confirm or auto-confirm), the buyer may leave one review of the seller and the seller may leave one of the buyer.

- **Window:** 14 days after `orders.confirmed_at`.
- **Not editable** after submit (and not deletable in the product). Pick a rating of 1–5 stars; written comments are optional (up to 2,000 characters).
- **One review per person per order** (`UNIQUE` on `order_id, reviewer_id`). Parallel submits: only one row is stored.
- **No reviews on refunded orders**, or on orders that were never confirmed.
- Shown as average + count on the seller page, listing detail (“Sold by X ★4.8 (12)”), and cards. The listing figure is **seller reviews** (buyers rating the seller). The profile lists reviews received as a seller and as a buyer.

`POST /api/reviews` `{ order_id, rating, body }`. Order payloads include `can_review`, `review_deadline`, `my_review`, and `their_review`.

### Demo reviews
A handful of `reviews.is_demo = 1` rows (no `order_id`) give the sample sellers a believable rating. They are **not** attached to orders, so they do not affect sales, revenue, payouts, or the dashboard. Delete with `DELETE FROM reviews WHERE is_demo = 1`.

## Follows
`POST /api/follows` `{ seller_id }` and `DELETE /api/follows/:sellerId`. You cannot follow yourself. Follower counts and a `following` flag appear on `GET /api/sellers/:id`. The Following feed is `GET /api/lots?following=1` (auth required; same filters/sort/pagination as browse).

## Favorites
Server-side: `GET/POST /api/favorites`, `DELETE /api/favorites/:lotId`, and `POST /api/favorites/migrate` `{ lot_ids }` (on login, the app sends any leftover `localStorage` ids, then clears that key). Listings include `favorite_count` and, when signed in, `favorited`. The Watchlist page and Account → Favorites use this API.

## Uploads
`POST /api/upload` requires a signed-in session. Allowed types: JPEG, PNG, WebP, GIF. Max size 8 MB. The listing-create and claim-photo flows send `Authorization`.

## Moderating seller replies (Feature 47)

Seller replies to reviews (Feature 45) can now be reported and moderated.

- **Report:** any signed-in member other than the replying seller can report a public reply (`POST /api/reports` with `subject_type: "review_reply"`, `subject_id` = review id, a reason of harassment, inappropriate, spam, scam or other, and an optional note). One open report per person per reply; the reporter can't be the reviewed seller; removed replies can't be reported. Reply reports reuse the `reports` table but are kept out of the normal Reports queue and counted separately as `reply_reports` in `GET /api/admin/attention`.
- **Queue:** Account → Admin → Seller replies (`GET /api/admin/review-replies?filter=reported|recent|removed`, newest first, capped at 50; "recent" covers the last 30 days). Moderators can **Keep** (closes the open reports, `POST .../:id/keep`), **Remove** (with a short reason) or **Restore**.
- **Remove:** the reply text moves to `reviews.reply_removed_text` (admin only) and the public reply disappears. The seller gets a `safety_warning` notification with the reason; the reply can be restored later with the original text. Every action writes a `moderation_audit` row.
- Migration `0045_reply_moderation.sql` adds the two removal columns and three indexes.
