// Feature 67: the numbers behind the new-seller fraud guards. Change them here; the API, the Help articles and the Terms page all read this file.

/** A seller stops being "new" after this many completed (confirmed) sales. */
export const NEW_SELLER_SALES = 3;
/** Days after delivery (or pickup) before an order confirms by itself and the seller is paid: everyone else. */
export const STANDARD_HOLD_DAYS = 2;
/** The same, for a new seller's sales. */
export const NEW_SELLER_HOLD_DAYS = 5;
/** The highest price (in cents) a new seller can list. */
export const NEW_SELLER_MAX_PRICE_CENTS = 25000;

const WORDS = { 1: "one", 2: "two", 3: "three", 4: "four", 5: "five", 6: "six", 7: "seven", 10: "ten", 14: "fourteen" };
/** 2 -> "two", 5 -> "five" (the Help pages spell small numbers out). */
export const word = (n) => WORDS[n] || String(n);
export const priceCapText = () => "$" + (NEW_SELLER_MAX_PRICE_CENTS / 100).toFixed(NEW_SELLER_MAX_PRICE_CENTS % 100 === 0 ? 0 : 2);
