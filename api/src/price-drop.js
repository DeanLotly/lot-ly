// Feature 51: the in-app "Price drop" alert for people who favorited a listing. Pure helpers, no I/O.
// A drop is only worth an alert when it is a real saving: at least 5% or at least $1.00 off.

export const MIN_DROP_PCT = 5;
export const MIN_DROP_CENTS = 100;

const cents = (c) => `$${(Number(c) / 100).toFixed(2)}`;

/** { cents, pct } for a drop from oldPrice to newPrice (both in cents), or null when it is not a drop. */
export const dropAmount = (oldPrice, newPrice) => {
  const o = Math.round(Number(oldPrice)), n = Math.round(Number(newPrice));
  if (!Number.isFinite(o) || !Number.isFinite(n) || o <= 0 || n <= 0 || n >= o) return null;
  return { cents: o - n, pct: Math.round(((o - n) / o) * 100) };
};

export const isMeaningfulDrop = (oldPrice, newPrice) => {
  const d = dropAmount(oldPrice, newPrice);
  if (!d) return false;
  return d.cents >= MIN_DROP_CENTS || (d.cents / Math.round(Number(oldPrice))) * 100 >= MIN_DROP_PCT;
};

/** The notification for one favoriter. The title keeps the words "Price dropped" so older links and tests still match. */
export const priceDropNote = (lot, oldPrice, newPrice) => {
  const d = dropAmount(oldPrice, newPrice);
  const title = d && d.pct >= 1 ? `Price dropped · ${d.pct}% off` : "Price dropped";
  const name = (lot && lot.title) || "A listing you favorited";
  return {
    title,
    body: `${name} dropped from ${cents(oldPrice)} to ${cents(newPrice)}.${d ? ` You save ${cents(d.cents)}.` : ""}`,
    link: "/item/" + encodeURIComponent((lot && lot.id) || ""),
  };
};

/** Only live, buy-now listings alert anyone (an auction's opening price can't be cut once it has bids). */
export const dropAlertsApply = (lot) => !!lot && (lot.listing_type === "fixed" || lot.listing_type == null) && (!lot.status || lot.status === "active");
