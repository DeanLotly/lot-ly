// Feature 51: the in-app "Price drop" alert for people who favorited a listing. Pure helpers, no I/O.
// Feature 62: the same alert for people who have the listing in their cart or Saved for later.
// A drop is only worth an alert when it is a real saving: at least 5% or at least $1.00 off.

export const MIN_DROP_PCT = 5;
export const MIN_DROP_CENTS = 100;
/** At most this many price-drop notices per person in a rolling day, so a run of edits cannot flood the inbox. */
export const DROP_NOTE_CAP = 8;
export const DROP_NOTE_WINDOW = 24 * 3600;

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

const titleFor = (d) => (d && d.pct >= 1 ? `Price dropped · ${d.pct}% off` : "Price dropped");

/** The notification for one favoriter. The title keeps the words "Price dropped" so older links and tests still match. */
export const priceDropNote = (lot, oldPrice, newPrice) => {
  const d = dropAmount(oldPrice, newPrice);
  const name = (lot && lot.title) || "A listing you favorited";
  return {
    title: titleFor(d),
    body: `${name} dropped from ${cents(oldPrice)} to ${cents(newPrice)}.${d ? ` You save ${cents(d.cents)}.` : ""}`,
    link: "/item/" + encodeURIComponent((lot && lot.id) || ""),
  };
};

/** The notification for someone who has the listing in their cart or Saved for later. */
export const cartPriceDropNote = (lot, oldPrice, newPrice) => {
  const d = dropAmount(oldPrice, newPrice);
  const name = (lot && lot.title) || "An item in your cart";
  return {
    title: titleFor(d),
    body: `${name} in your cart dropped from ${cents(oldPrice)} to ${cents(newPrice)}.${d ? ` You save ${cents(d.cents)}.` : ""}`,
    link: "/cart",
  };
};

/** One key per user, listing and new price, so a favorite plus a cart row (or a repeated edit to the same price) is one notice. */
export const priceDropEventKey = (lotId, newPrice) => `price_drop:${lotId}:${newPrice}`;

export const underDropCap = (recentCount, cap = DROP_NOTE_CAP) => (Number(recentCount) || 0) < cap;

/** Only live, buy-now listings alert anyone (an auction's opening price can't be cut once it has bids). */
export const dropAlertsApply = (lot) => !!lot && (lot.listing_type === "fixed" || lot.listing_type == null) && (!lot.status || lot.status === "active");
