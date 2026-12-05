// Feature 39: Buy It Now on auctions and private offer thresholds. Pure helpers shared by the API,
// the listing form and the tests. All amounts are integer cents. No I/O.
//
// BUY IT NOW (auctions only) - the rule we follow, which is eBay's:
//  - The seller may set one optional Buy It Now (BIN) price, at least 30% above the starting bid
//    (and never below the reserve, if there is one).
//  - BIN is offered until the FIRST BID when the auction has no reserve, and until the RESERVE IS MET
//    when it has one (bids below the reserve do not remove it).
//  - Buying ends the auction on the spot and creates the order at the BIN price; bidders are told.
//
// OFFER THRESHOLDS (fixed-price listings only, private to the seller):
//  - auto-accept: an offer at or above it is accepted at once;
//  - auto-decline: an offer below it is declined at once with a polite message.
//  - Rule: auto-decline < auto-accept <= price.

export const BIN_MIN_PREMIUM = 0.3

const cents = (v) => {
  if (v == null || v === "") return null
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? n : NaN
}

export const money = (c) => "$" + (Number(c || 0) / 100).toFixed(2)

/** Smallest allowed Buy It Now price for a starting bid: 30% above it, rounded up to a cent. */
export const minBuyNowCents = (startingBid) => Math.ceil((Number(startingBid) || 0) * (1 + BIN_MIN_PREMIUM) - 1e-9)

/** Returns { value } (cents or null when cleared) or { error }. */
export const parseBuyNow = (raw, { startingBid, reserve } = {}) => {
  const v = cents(raw)
  if (v == null || v === 0) return { value: null }
  if (Number.isNaN(v) || v < 0) return { error: "Enter a valid Buy It Now price." }
  const min = minBuyNowCents(startingBid)
  if (v < min) return { error: `Buy It Now must be at least 30% above the starting bid (${money(min)} or more).` }
  const res = Number(reserve) || 0
  if (res > 0 && v < res) return { error: `Buy It Now can't be lower than your reserve (${money(res)}).` }
  return { value: v }
}

/** Is Buy It Now still on offer? `hasBids` = at least one bid has been placed. */
export const buyNowAvailable = (lot, now) => {
  if (!lot || lot.listing_type === "fixed") return false
  if (!(Number(lot.buy_now_cents) > 0)) return false
  if (lot.status !== "active") return false
  if (lot.ends_at && now != null && Number(lot.ends_at) <= now) return false
  const hasBids = (Number(lot.bid_count) || 0) > 0 || !!lot.leading_bidder_id
  if (!hasBids) return true
  const reserve = Number(lot.reserve_price) || 0
  return reserve > 0 && (Number(lot.current_bid) || 0) < reserve
}

/**
 * Validate private offer thresholds against the price. Blank means "off".
 * Returns { accept, decline } (cents or null) or { error }.
 */
export const parseOfferRules = (acceptRaw, declineRaw, price) => {
  const accept = cents(acceptRaw)
  const decline = cents(declineRaw)
  if (Number.isNaN(accept) || Number.isNaN(decline) || (accept != null && accept < 0) || (decline != null && decline < 0)) {
    return { error: "Enter valid amounts for the offer thresholds." }
  }
  const a = accept || null
  const d = decline || null
  const p = Number(price) || 0
  if (a && p && a > p) return { error: `Auto-accept can't be higher than your price (${money(p)}).` }
  if (d && p && d >= p) return { error: `Auto-decline must be below your price (${money(p)}).` }
  if (a && d && d >= a) return { error: "Auto-decline must be lower than auto-accept." }
  return { accept: a, decline: d }
}

/** What should happen to an offer of `amount`? "accept" | "decline" | "review". */
export const offerDecision = (amount, rules) => {
  const a = Number(amount) || 0
  const accept = Number(rules && rules.accept) || 0
  const decline = Number(rules && rules.decline) || 0
  if (accept > 0 && a >= accept) return "accept"
  if (decline > 0 && a < decline) return "decline"
  return "review"
}

/**
 * Thresholds for a bundle of lots. Auto-accept needs EVERY item to have one (the sum is the bar);
 * auto-decline sums whatever the items have set (an item without one adds nothing, so we never
 * decline more than the seller asked for).
 */
export const bundleOfferRules = (lots) => {
  const list = lots || []
  let accept = 0
  let allAccept = list.length > 0
  let decline = 0
  for (const l of list) {
    const a = Number(l.auto_accept_cents) || 0
    if (a > 0) accept += a
    else allAccept = false
    decline += Number(l.auto_decline_cents) || 0
  }
  return { accept: allAccept ? accept : null, decline: decline || null }
}

/** The polite line a buyer sees when an offer is auto-declined. It never reveals the threshold. */
export const AUTO_DECLINE_MESSAGE =
  "Thanks for your offer. The seller isn't able to accept that price right now, but you're welcome to make a higher offer or send them a message."

/**
 * Keep thresholds consistent when the price changes. Returns an error string when the new price
 * breaks the rules, so the seller adjusts them instead of us silently changing them.
 */
export const rulesConflictWithPrice = (price, accept, decline) => {
  const r = parseOfferRules(accept, decline, price)
  return r.error || null
}
