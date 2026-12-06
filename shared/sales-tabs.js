// Feature 49: which Sales tab an order belongs to. Plain JS so the page and the tests share one rule.
//   toship  : paid, waiting for the seller to ship (or, for local pickup, to hand it over)
//   waiting : the buyer has not finished checkout or payment yet (listed under To ship, not counted there)
//   shipped : on its way, or delivered and still inside the buyer's confirm / claim window
//   done    : confirmed, cancelled, refunded, anything finished
export const salesTabOf = (o) => {
  const s = o && o.status;
  if (s === "pending") return "toship";
  if (s === "awaiting_checkout" || s === "awaiting_payment") return "waiting";
  if (s === "shipped" || s === "delivered" || s === "picked_up") return "shipped";
  return "done";
};

// Orders the bulk tools can act on: paid, to be shipped (not local pickup), with the buyer's address in.
export const canBulkShip = (o) => !!o && o.status === "pending" && o.shipping_type !== "pickup" && !!o.ship_line1;

export const BULK_MAX = 25;

export const groupSales = (orders) => {
  const g = { toship: [], shipped: [], done: [], waiting: [] };
  for (const o of orders || []) g[salesTabOf(o)].push(o);
  return g;
};
