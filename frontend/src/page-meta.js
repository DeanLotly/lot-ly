export const INFO_ROUTES = ['help', 'buyer-protection', 'terms', 'privacy']

export function isInfoRoute(name) {
  return INFO_ROUTES.includes(name)
}

export const PAGE_META = {
  help: { title: 'Help — How Lot-ly works', description: 'How buying, selling, offers, bundles, shipping and payouts work on Lot-ly.' },
  'buyer-protection': { title: 'Buyer Protection — Lot-ly', description: 'How Lot-ly Buyer Protection works: the 5% + $0.70 fee, the 2-day claim window, refunds and when sellers are paid.' },
  terms: { title: 'Terms of use (draft) — Lot-ly', description: 'Draft terms of use for Lot-ly. This is a placeholder for review and is not legal advice.' },
  privacy: { title: 'Privacy (draft) — Lot-ly', description: 'Draft privacy policy for Lot-ly. This is a placeholder for review and is not legal advice.' },
  home: { title: 'Lot-ly — Buy and sell secondhand', description: 'Buy and sell secondhand clothes, home goods, electronics and more on Lot-ly.' },
  search: { title: 'Search | Lot-ly', description: 'Search secondhand listings on Lot-ly.' },
}
