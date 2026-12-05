// Feature 44: who sees a buyer's ship-to address.
// The buyer always sees their own. The seller sees it only once the order is paid: not while it is awaiting checkout or
// card payment, and not after a refund (nothing left to ship). Everyone else never sees it.
export const UNPAID_ORDER_STATUSES = ["awaiting_checkout", "awaiting_payment", "refunded"];

export const sellerMaySeeShipTo = (order) => !!order && !!order.checkout_completed_at && !UNPAID_ORDER_STATUSES.includes(order.status);

const EMPTY = { ship_name: null, ship_line1: null, ship_line2: null, ship_city: null, ship_state: null, ship_zip: null, ship_country: null, ship_address: null };

/** Fields to merge over an order row for `role` ('buyer' | 'seller'). */
export const shipToFor = (o, role) => {
  if (role === "seller" && !sellerMaySeeShipTo(o)) return { ...EMPTY };
  return { ship_address: o.ship_line1 ? { name: o.ship_name, line1: o.ship_line1, line2: o.ship_line2, city: o.ship_city, state: o.ship_state, zip: o.ship_zip, country: o.ship_country } : null };
};
