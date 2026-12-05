// Feature 46: a seller's default combined-shipping rules, shared by the API (what a bundle costs) and the pages (what is
// promised on the listing and in the bundle tray). Pure functions, no I/O.
//
// Rules (all optional), stored as JSON on the seller:
//   addl_type   'flat'    each additional item ships for addl_cents (never more than its own shipping)
//               'percent' each additional item's own shipping is addl_percent % cheaper (100 = free)
//   free_over_cents  a bundle whose item total (after any bundle discount) reaches this ships free
// The seller's older single "combined shipping rate" (users.bundle_shipping_cents) still means one flat price for the
// whole bundle and wins over the additional-item rule; free_over still applies on top of it.

const MAX_CENTS = 100000
const MAX_FREE_OVER = 1000000

/** Parse what the settings form sends. Returns { rules } (rules is null when nothing is set) or { error, field }. */
export const parseCombinedShip = (raw) => {
  if (raw == null || raw === '') return { rules: null }
  if (typeof raw === 'string') {
    try { raw = JSON.parse(raw) } catch { return { error: 'Those shipping rules could not be read', field: 'combined_ship' } }
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) return { error: 'Those shipping rules could not be read', field: 'combined_ship' }
  const rules = {}
  const type = raw.addl_type == null || raw.addl_type === '' ? null : String(raw.addl_type)
  if (type === 'flat') {
    const n = Number(raw.addl_cents)
    if (!Number.isInteger(n) || n < 0 || n > MAX_CENTS) return { error: 'Enter what each additional item should cost to ship, up to $1,000', field: 'addl_cents' }
    rules.addl_type = 'flat'; rules.addl_cents = n
  } else if (type === 'percent') {
    const n = Number(raw.addl_percent)
    if (!Number.isInteger(n) || n < 1 || n > 100) return { error: 'Enter a discount for additional items between 1 and 100 percent', field: 'addl_percent' }
    rules.addl_type = 'percent'; rules.addl_percent = n
  } else if (type) {
    return { error: 'Choose a flat price or a percent off for additional items', field: 'addl_type' }
  }
  if (raw.free_over_cents != null && raw.free_over_cents !== '') {
    const n = Number(raw.free_over_cents)
    if (!Number.isInteger(n) || n < 100 || n > MAX_FREE_OVER) return { error: 'Free shipping can start at $1 to $10,000', field: 'free_over_cents' }
    rules.free_over_cents = n
  }
  return { rules: Object.keys(rules).length ? rules : null }
}

/** The stored column (JSON text or null) as rules, or null. Never throws. */
export const rulesOf = (stored) => {
  try {
    const r = parseCombinedShip(stored)
    return r.rules || null
  } catch { return null }
}

/**
 * Price the shipping for a bundle.
 *  ships:      one { type, cents } per item (type 'pickup' | 'free' | 'flat').
 *  opts.flatCents   the seller's single combined rate (users.bundle_shipping_cents) or null.
 *  opts.itemPrice   the bundle's item total in cents after discount (for free_over).
 * Returns { type, cents, label, source, saved } where saved is how much the rules took off compared with charging every
 * item's own shipping at the highest-item rate.
 */
export const combineShipping = (ships, rules, { flatCents = null, itemPrice = 0 } = {}) => {
  const money = (c) => '$' + (c / 100).toFixed(2)
  const shippable = (ships || []).filter((s) => s.type !== 'pickup')
  if (!shippable.length) return { type: 'pickup', cents: 0, label: 'Local pickup', source: 'pickup', saved: 0 }
  const costs = shippable.map((s) => Math.max(0, Number(s.cents) || 0)).sort((a, b) => b - a)
  const highest = costs[0]
  const naive = costs.reduce((n, c) => n + c, 0)
  let cents = highest
  let source = 'max_item'
  if (flatCents != null && flatCents !== '') {
    cents = Math.max(0, Number(flatCents) || 0)
    source = 'seller_bundle_rate'
  } else if (rules && rules.addl_type === 'flat') {
    cents = highest + costs.slice(1).reduce((n, c) => n + Math.min(c, rules.addl_cents), 0)
    source = 'additional_item'
  } else if (rules && rules.addl_type === 'percent') {
    cents = highest + costs.slice(1).reduce((n, c) => n + Math.round(c * (100 - rules.addl_percent) / 100), 0)
    source = 'additional_item'
  }
  let freed = false
  if (rules && rules.free_over_cents != null && Number(itemPrice) >= rules.free_over_cents && cents > 0) {
    cents = 0; freed = true; source = 'free_over'
  }
  const label = freed ? `Free shipping on orders of ${money(rules.free_over_cents)} or more`
    : cents > 0 ? `Combined shipping ${money(cents)}` : 'Free combined shipping'
  return { type: cents > 0 ? 'flat' : 'free', cents, label, source, saved: Math.max(0, (source === 'max_item' ? 0 : naive) - cents) }
}

/** Short, plain lines for the listing page and the shop header. */
export const describeCombinedShip = (rules, flatCents = null) => {
  const money = (c) => '$' + (c / 100).toFixed(2).replace(/\.00$/, '')
  const out = []
  if (flatCents != null && flatCents !== '') out.push(`Combined shipping ${money(Number(flatCents) || 0)} for the whole bundle`)
  else if (rules && rules.addl_type === 'flat') out.push(`Extra items ship for ${money(rules.addl_cents)} each`)
  else if (rules && rules.addl_type === 'percent') out.push(`${rules.addl_percent}% off shipping on extra items`)
  if (rules && rules.free_over_cents != null) out.push(`Free shipping on orders of ${money(rules.free_over_cents)}+`)
  return out
}
