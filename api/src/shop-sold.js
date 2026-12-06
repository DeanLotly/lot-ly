// Feature 56: public shop Sold tab (photo, title, sold price, sold date) and item-page follow fields.
// The Sold list is not a checkout path: shaped rows are marked not buyable and omit purchase fields.

/** Same WHERE the shop Sold endpoint and listLots(type=sold, seller_id) use. Bind the seller id. */
export const SHOP_SOLD_WHERE = "l.status = 'sold' AND l.sold_at IS NOT NULL AND l.seller_id = ?";
/** Newest real sale first, then id, so cursor pagination is stable. */
export const SHOP_SOLD_ORDER = "l.sold_at DESC, l.id DESC";

/** Public sold-tab fields only. No buy-now, offers, or current bid a shopper could check out with. */
export const shapeShopSoldItem = (lot) => {
  if (!lot || !lot.id) return null;
  return {
    id: lot.id,
    seller_id: lot.seller_id || null,
    seller_name: lot.seller_name || null,
    seller_username: lot.seller_username || null,
    title: lot.title || "",
    image_keys: lot.image_keys || null,
    image_alts: lot.image_alts || null,
    image_width: lot.image_width || null,
    image_height: lot.image_height || null,
    sold_at: lot.sold_at || null,
    sold_price: lot.sold_price != null ? lot.sold_price : null,
    status: "sold",
    buyable: false,
  };
};

export const attachSellerFollow = (lot, { follower_count = 0, following = false } = {}) => {
  if (!lot) return lot;
  return {
    ...lot,
    seller_follower_count: Number(follower_count) || 0,
    seller_following: !!following,
  };
};
