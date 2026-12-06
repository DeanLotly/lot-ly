// Feature 51 / 61: the sentence that nudges a buyer to add more from one seller and save.
// Pure, no I/O. "inCart" is how many of that seller's items are already in the cart.
const tierPct = (tiers, n) => { let pct = 0; for (const t of tiers || []) if (n >= t.min) pct = t.pct; return pct }
const tierText = (tiers) => (tiers || []).map((t) => `${t.min}+ items ${t.pct}% off`).join(' · ')
const addMore = (more, pct) => more === 1
  ? `Add 1 more from this seller and save ${pct}%`
  : `Add ${more} more from this seller and save ${pct}%`

/** What the item-page prompt should say, from the seller's discount tiers and how many of their items are in the cart. Pure. */
export function bundlePrompt(tiers, inCart) {
  const n = Number(inCart) || 0
  const list = tiers || []
  const now = tierPct(list, n)
  const next = list.find((t) => t.min > n)
  if (n >= 1 && next) {
    const more = next.min - n
    if (now) return { kind: 'next', text: `You're saving ${now}%. ${addMore(more, next.pct)}.` }
    return { kind: 'next', text: `${addMore(more, next.pct)}.` }
  }
  if (n >= 2 && now) return { kind: 'earned', text: `You're saving ${now}% on items from this seller.` }
  if (n >= 1) return { kind: 'started', text: 'Add more from this seller to check out together.' }
  if (list.length) {
    const first = list[0]
    if (list.length === 1 && first.min <= 2) {
      return { kind: 'tiers', text: `Add ${first.min} from this seller and save ${first.pct}%.` }
    }
    return { kind: 'tiers', text: `Save when you buy more from this seller: ${tierText(list)}.` }
  }
  return { kind: 'plain', text: 'Buying more than one thing from this seller? Add them to your cart and check out together.' }
}

/** A short nudge under a seller group on the cart page. Null when there is nothing useful to say. Pure. */
export function cartBundleNudge(tiers, count, sellerName) {
  const n = Number(count) || 0
  const name = sellerName || 'this seller'
  const list = tiers || []
  const now = tierPct(list, n)
  const next = list.find((t) => t.min > n)
  if (next) {
    const more = next.min - n
    if (more === 1) return { kind: 'next', text: `Add another item from ${name} to save ${next.pct}%` }
    return { kind: 'next', text: `Add ${more} more from ${name} to save ${next.pct}%` }
  }
  if (now) return { kind: 'earned', text: `You saved ${now}% by buying more from ${name}.` }
  return null
}
