// Feature 58: shop-wide sale math. Pure helpers, no I/O.
// List prices stay on the listing. The sale price is computed from a percent off and an optional floor.

export const SALE_MIN_PCT = 5;
export const SALE_MAX_PCT = 50;
export const SALE_MAX_DAYS = 14;
export const SALE_MAX_SECS = SALE_MAX_DAYS * 86400;

export const saleIsActive = (sale, now) => {
  if (!sale) return false;
  if (sale.ended_at) return false;
  const start = Number(sale.starts_at) || 0;
  const end = Number(sale.ends_at) || 0;
  const t = Number(now);
  return end > t && start <= t;
};

/** Sale price in cents from a list price, a percent off (5–50), and an optional minimum floor. Never above the list price or below $0.01. */
export const salePriceCents = (listCents, percent, minFloorCents) => {
  const list = Math.round(Number(listCents));
  const pct = Math.round(Number(percent));
  if (!Number.isFinite(list) || list <= 0) return list > 0 ? list : 0;
  if (!Number.isFinite(pct) || pct < SALE_MIN_PCT || pct > SALE_MAX_PCT) return list;
  let price = Math.round(list * (100 - pct) / 100);
  if (price < 1) price = 1;
  const floor = minFloorCents == null || minFloorCents === "" ? null : Math.round(Number(minFloorCents));
  if (floor != null && Number.isFinite(floor) && floor > 0 && price < floor) price = floor;
  if (price > list) price = list;
  return price;
};

/** True when this listing should show as on sale (fixed-price, and the sale actually lowers the price). */
export const lotSaleApplies = (lot, sale, now) => {
  if (!saleIsActive(sale, now) || !lot) return false;
  if (lot.listing_type && lot.listing_type !== "fixed") return false;
  if (lot.status && lot.status !== "active") return false;
  const list = listPriceOf(lot);
  return salePriceCents(list, sale.percent, sale.min_price_cents) < list;
};

export const listPriceOf = (lot) => {
  if (!lot) return 0;
  if (lot.original_price != null && lot.on_sale) return Math.round(Number(lot.original_price)) || 0;
  return Math.round(Number(lot.current_bid)) || 0;
};

export const effectivePrice = (lot, sale, now, unitOverride) => {
  const list = unitOverride != null ? Math.round(Number(unitOverride)) || 0 : listPriceOf({ ...lot, on_sale: false, original_price: null });
  if (!saleIsActive(sale, now) || !lot) return list;
  if (lot.listing_type && lot.listing_type !== "fixed") return list;
  if (lot.status && lot.status !== "active") return list;
  return salePriceCents(list, sale.percent, sale.min_price_cents);
};

/** Attach sale fields for API responses. Does not change current_bid (the list price). */
export const attachSale = (lot, sale, now) => {
  if (!lot) return lot;
  const list = Math.round(Number(lot.current_bid)) || 0;
  lot.on_sale = false;
  delete lot.sale_id;
  delete lot.sale_price;
  delete lot.original_price;
  delete lot.sale_percent;
  delete lot.sale_ends_at;
  delete lot.sale_min_price_cents;
  delete lot.sale_price_from;
  if (!saleIsActive(sale, now)) return lot;
  if (lot.listing_type && lot.listing_type !== "fixed") return lot;
  const price = salePriceCents(list, sale.percent, sale.min_price_cents);
  const activeListing = !lot.status || lot.status === "active";
  if (!activeListing || price >= list || list <= 0) return lot;
  lot.on_sale = true;
  lot.original_price = list;
  lot.sale_price = price;
  lot.sale_percent = Math.round(Number(sale.percent));
  lot.sale_ends_at = Number(sale.ends_at);
  lot.sale_id = sale.id || null;
  if (sale.min_price_cents != null) lot.sale_min_price_cents = Number(sale.min_price_cents);
  if (lot.price_from != null) {
    const from = Math.round(Number(lot.price_from)) || 0;
    const fromSale = salePriceCents(from, sale.percent, sale.min_price_cents);
    if (from > 0 && fromSale < from) lot.sale_price_from = fromSale;
  }
  return lot;
};

export const publicSale = (sale, now) => {
  if (!saleIsActive(sale, now)) return null;
  return {
    id: sale.id,
    percent: Math.round(Number(sale.percent)),
    starts_at: Number(sale.starts_at) || null,
    ends_at: Number(sale.ends_at),
    min_price_cents: sale.min_price_cents != null ? Number(sale.min_price_cents) : null,
  };
};

export const parseSalePercent = (raw) => {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n) || n < SALE_MIN_PCT || n > SALE_MAX_PCT) {
    return { error: "Enter a percent off between 5 and 50" };
  }
  return { percent: n };
};

export const parseSaleFloor = (rawCents, rawDollars) => {
  if (rawCents == null && (rawDollars == null || rawDollars === "")) return { min_price_cents: null };
  const n = rawCents != null && rawCents !== ""
    ? Math.round(Number(rawCents))
    : Math.round(Number(rawDollars) * 100);
  if (!Number.isFinite(n) || n < 0) return { error: "Enter a minimum price, or leave it blank" };
  if (n === 0) return { min_price_cents: null };
  return { min_price_cents: n };
};

export const parseSaleWindow = (now, body = {}) => {
  let ends = null;
  if (body.days != null && body.days !== "") {
    const d = Number(body.days);
    if (!Number.isInteger(d) || d < 1 || d > SALE_MAX_DAYS) {
      return { error: "The sale can last at most 14 days" };
    }
    ends = now + d * 86400;
  } else if (body.ends_at != null && body.ends_at !== "") {
    ends = Math.round(Number(body.ends_at));
    if (!Number.isFinite(ends)) return { error: "Pick an end date" };
  } else {
    return { error: "Pick an end date" };
  }
  if (ends <= now) return { error: "Pick an end date in the future" };
  if (ends - now > SALE_MAX_SECS + 120) return { error: "The sale can last at most 14 days" };
  return { starts_at: now, ends_at: ends };
};

export const saleEndsLabel = (endsAt, now = Date.now() / 1000) => {
  const end = Number(endsAt);
  if (!Number.isFinite(end) || end <= 0) return "";
  const d = new Date(end * 1000);
  const label = d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  if (Number(now) >= end) return "ended " + label;
  return "ends " + label;
};

export const saleTagLabel = (saleOrLot, now) => {
  const pct = Math.round(Number((saleOrLot && (saleOrLot.sale_percent || saleOrLot.percent)) || 0));
  const ends = (saleOrLot && (saleOrLot.sale_ends_at || saleOrLot.ends_at)) || 0;
  if (!pct) return "";
  const when = saleEndsLabel(ends, now);
  return when ? `${pct}% off · ${when}` : `${pct}% off`;
};

/** Checkout always uses the server sale price. A client-supplied amount is ignored. */
export const checkoutUnitPrice = (lot, sale, now, unitOverride) => effectivePrice(lot, sale, now, unitOverride);
