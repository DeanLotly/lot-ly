// Feature 51: the sentence on the item page that nudges a buyer to bundle items from one seller. Pure, no I/O.
const tierPct = (tiers, n) => { let pct = 0; for (const t of tiers || []) if (n >= t.min) pct = t.pct; return pct }
const tierText = (tiers) => (tiers || []).map((t) => `${t.min}+ items ${t.pct}% off`).join(' · ')

/** What the bundle prompt should say, from the seller's discount tiers and how many items are already in the bundle. Pure. */
export function bundlePrompt(tiers, inBundle) {
  const n = Number(inBundle) || 0
  const list = tiers || []
  const now = tierPct(list, n)
  const next = list.find((t) => t.min > n)
  if (n >= 1 && next) {
    const more = next.min - n
    if (now) return { kind: 'next', text: `${n} in your bundle: ${now}% off. Add ${more} more for ${next.pct}%.` }
    return { kind: 'next', text: `${n} in your bundle. Add ${more} more for ${next.pct}% off.` }
  }
  if (n >= 2 && now) return { kind: 'earned', text: `${n} items in your bundle: ${now}% off.` }
  if (n >= 1) return { kind: 'started', text: `${n} in your bundle. Add more from this seller to check out together.` }
  if (list.length) return { kind: 'tiers', text: `Bundle and save: ${tierText(list)}.` }
  return { kind: 'plain', text: 'Buying more than one thing? Add them to a bundle and check out once.' }
}

