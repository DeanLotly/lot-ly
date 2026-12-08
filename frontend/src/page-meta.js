export const INFO_ROUTES = ['help', 'buyer-protection', 'terms', 'privacy', 'copyright', 'seller-info']

export function isInfoRoute(name) {
  return name === 'help' || INFO_ROUTES.includes(name)
}

export const PAGE_META = {
  help: { title: 'Lot-ly Help Center', description: 'Guides to buying, selling, shipping, payments, Buyer Protection, auctions, and bundles on Lot-ly.' },
  'buyer-protection': { title: 'Buyer Protection — Lot-ly', description: 'How Lot-ly Buyer Protection works: the 5% + $0.70 fee, the 2-day claim window, refunds and when sellers are paid.' },
  terms: { title: 'Terms of use — Lot-ly', description: 'Terms of use for Lot-ly, a peer-to-peer marketplace. Fees, Buyer Protection, claims, and how disputes are handled.' },
  privacy: { title: 'Privacy — Lot-ly', description: 'How Lot-ly collects, uses, and stores your information, and how to ask for a copy or deletion of your data.' },
  copyright: { title: 'Copyright — Lot-ly', description: 'How to send a copyright takedown notice or a counter-notice to Lot-ly, and how Lot-ly handles repeat infringers.' },
  'seller-info': { title: 'Seller information — Lot-ly', description: 'Your seller information for Lot-ly.' },
  home: { title: 'Lot-ly — Your neighborhood market, online.', description: 'Your neighborhood market, online. Buy and sell secondhand clothes, home goods, electronics and more on Lot-ly.' },
  search: { title: 'Search | Lot-ly', description: 'Search secondhand listings on Lot-ly.' },
}
