// Feature 50: "Make an offer" helpers shared by the item page, the listing card and the tests.

export const OFFER_PERCENTS = [10, 15, 20];

/** Whether a listing shows "Make an offer" / "Offers welcome": a fixed-price, active, real (not demo) listing whose seller is around and that isn't held for someone else. */
export const acceptsOffers = (lot) =>
  !!lot && lot.listing_type === "fixed" && (lot.status === "active" || !lot.status) && !lot.seller_is_demo && !lot.seller_away && !lot.reserved && !lot.sold_out;

const stepFor = (priceCents) => (priceCents >= 5000 ? 100 : priceCents >= 1000 ? 50 : 25);

/**
 * Three suggested offers, about 10%, 15% and 20% off, rounded to a tidy amount, never under the seller's minimum offer and
 * always under the price. If the minimum squeezes a suggestion up, it is shown once ("Lowest offer").
 * Returns [{ cents, percent }] sorted from the smallest discount to the biggest, with no duplicates.
 */
export function offerSuggestions(priceCents, minOfferCents = 0) {
  const price = Math.max(0, Math.round(Number(priceCents) || 0));
  const min = Math.max(0, Math.round(Number(minOfferCents) || 0));
  const step = stepFor(price);
  const out = [];
  const seen = new Set();
  for (const p of OFFER_PERCENTS) {
    let cents = Math.round((price * (100 - p)) / 100 / step) * step;
    cents = Math.max(cents, min, 100);
    if (cents >= price || seen.has(cents)) continue;
    seen.add(cents);
    out.push({ cents, percent: Math.round((1 - cents / price) * 100) });
  }
  return out;
}

/** Validate a typed offer (dollars, as typed). Returns { cents } or { error }. */
export function checkOffer(raw, priceCents, minOfferCents = 0) {
  const text = String(raw == null ? "" : raw).replace(/[$,\s]/g, "");
  if (!text) return { error: "Enter the amount you want to offer." };
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return { error: "Use dollars and cents, like 24.50." };
  const cents = Math.round(parseFloat(text) * 100);
  const price = Number(priceCents) || 0;
  const min = Number(minOfferCents) || 0;
  if (cents < 100) return { error: "Offers start at $1." };
  if (min > 0 && cents < min) return { error: `This seller won't take less than $${(min / 100).toFixed(2)}.` };
  if (price > 0 && cents >= price) return { error: "That's the full price. Tap Buy instead, or offer a little less." };
  return { cents };
}

/** What the buyer pays on top of an accepted offer: 5% + $0.70 Buyer Protection fee (same rule as checkout). */
export const offerBuyerFee = (cents) => Math.round((Number(cents) || 0) * 0.05) + 70;
