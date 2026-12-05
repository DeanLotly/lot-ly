// Feature 39: Buy It Now on auctions. One batch ends the auction AND creates the order, so a bid
// landing at the same moment can't produce two winners.
//
// How the race is closed: the lot UPDATE only matches while the auction is still active with no leading
// bid (or, with a reserve, a leading bid still under it). The order and its item are INSERT ... SELECT
// statements that only produce a row when that UPDATE just flipped the lot to sold with THIS buyer as
// the leader at the next auction_rev. If a bid got there first the UPDATE matches nothing, so no order is
// written; if we got there first, the bidder's own conditional UPDATE matches nothing and the duplicate-key
// guard in placeProxyBid rolls their max back.

export const claimBuyItNow = async (env, now, { lot, buyerId, price, fee, shipping, shippingType, orderId }) => {
  const rev = Number(lot.auction_rev) || 0;
  const id = orderId || crypto.randomUUID();
  const total = price + fee + shipping;
  const stmts = [
    env.DB.prepare(
      `UPDATE lots SET status = 'sold', closed_reason = 'sold', current_bid = ?, leading_bidder_id = ?,
         ends_at = ?, auction_rev = COALESCE(auction_rev, 0) + 1
       WHERE id = ? AND status = 'active' AND listing_type != 'fixed' AND seller_id != ?
         AND buy_now_cents = ? AND (ends_at IS NULL OR ends_at > ?)
         AND (leading_bidder_id IS NULL OR (COALESCE(reserve_price, 0) > 0 AND current_bid < reserve_price))
         AND NOT EXISTS (SELECT 1 FROM orders WHERE lot_id = lots.id)`
    ).bind(price, buyerId, now, lot.id, buyerId, price, now),
    env.DB.prepare(
      `INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, fee, shipping, shipping_type, total, source, status, created_at, updated_at,
         subtotal, discount, discount_percent, item_count)
       SELECT ?, id, ?, seller_id, ?, ?, ?, ?, ?, 'auction_bin', 'awaiting_checkout', ?, ?, ?, 0, 0, 1
       FROM lots WHERE id = ? AND status = 'sold' AND leading_bidder_id = ? AND current_bid = ? AND COALESCE(auction_rev, 0) = ?`
    ).bind(id, buyerId, price, fee, shipping, shippingType, total, now, now, price, lot.id, buyerId, price, rev + 1),
    env.DB.prepare(
      `INSERT INTO order_items (id, order_id, lot_id, price, position, title, image_keys, created_at)
       SELECT ?, o.id, ?, ?, 0, ?, ?, ? FROM orders o WHERE o.id = ?`
    ).bind(crypto.randomUUID(), lot.id, price, lot.title || null, lot.image_keys || null, now, id),
  ];
  let results;
  try {
    results = await env.DB.batch(stmts);
  } catch (e) {
    // A unique-key clash means somebody else already has an order for this lot.
    return { error: "This item was just sold. Buy It Now is no longer available.", code: "gone", status: 409 };
  }
  const won = results && results[0] && results[0].meta && results[0].meta.changes > 0;
  if (!won) {
    const cur = await env.DB.prepare("SELECT status, ends_at, current_bid, leading_bidder_id, reserve_price, buy_now_cents FROM lots WHERE id = ?").bind(lot.id).first();
    if (!cur) return { error: "Lot not found", code: "gone", status: 404 };
    if (cur.status === "sold") return { error: "This item was just sold. Buy It Now is no longer available.", code: "gone", status: 409 };
    if (cur.status !== "active" || (cur.ends_at && Number(cur.ends_at) <= now)) return { error: "This auction has ended.", code: "ended", status: 409 };
    if (Number(cur.buy_now_cents) !== price) return { error: "The Buy It Now price just changed. Reload and try again.", code: "changed", status: 409 };
    return { error: "A bid was placed first, so Buy It Now is no longer available. You can still bid.", code: "bid_first", status: 409 };
  }
  return { ok: true, order: { id, amount: price, fee, shipping, shipping_type: shippingType, total, status: "awaiting_checkout" } };
};
