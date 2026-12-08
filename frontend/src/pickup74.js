// Plain helpers for the USPS home pickup box. No React, so they can be tested alone.
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "2026-12-09" -> "Wed, Dec 9". Anything else comes back unchanged. */
export const pickupDayLabel = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''))
  if (!m) return String(iso || '')
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12))
  return `${DAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`
}

/** True when the box should be offered: labels on, a purchased USPS label, order not yet shipped. */
export const canOfferPickup = (order) => !!(order && order.ship_labels_enabled && order.status === 'pending'
  && order.ship_label && order.ship_label.status === 'purchased' && String(order.carrier || '').toUpperCase() === 'USPS')

/** A US phone as the person typed it is fine for the form; this only says whether it has 10 digits (leading 1 allowed). */
export const phoneLooksValid = (v) => {
  let d = String(v || '').replace(/\D/g, '')
  if (d.length === 11 && d[0] === '1') d = d.slice(1)
  return /^[2-9]\d{9}$/.test(d)
}
