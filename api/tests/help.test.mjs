import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HELP_ARTICLES, HELP_CATEGORIES, helpArticle, helpArticlePath, helpSitemapPaths,
  helpStaticMeta, parseHelpPath, searchHelp, BUYER_PROTECTION_HELP, CLAIM_HELP, BIDDING_HELP, FEE_HELP,
} from '../../shared/help.js'

test('nine help categories and unique article slugs', () => {
  assert.equal(HELP_CATEGORIES.length, 9)
  const slugs = HELP_ARTICLES.map((a) => a.slug)
  assert.equal(new Set(slugs).size, slugs.length)
  const wanted = ['buying', 'selling', 'shipping', 'payments-wallet', 'buyer-protection-claims', 'returns', 'auctions-bidding', 'bundles-offers', 'account-safety']
  assert.deepEqual(HELP_CATEGORIES.map((c) => c.slug), wanted)
  for (const a of HELP_ARTICLES) {
    assert.ok(helpArticle(a.category, a.slug))
    assert.ok(a.title && a.description && a.body.length)
  }
})

test('parseHelpPath understands hub, category, article, and buyer-protection alias', () => {
  assert.deepEqual(parseHelpPath('/help'), { name: 'help', kind: 'hub' })
  assert.equal(parseHelpPath('/help/buying').kind, 'category')
  const art = parseHelpPath(helpArticlePath(HELP_ARTICLES[0]))
  assert.equal(art.kind, 'article')
  const alias = parseHelpPath('/buyer-protection')
  assert.equal(alias.kind, 'article')
  assert.equal(alias.slug, 'how-buyer-protection-works')
  assert.equal(parseHelpPath('/help/nope').kind, 'missing')
  assert.equal(parseHelpPath('/shop/x'), null)
})

test('search finds fees, claims, and bidding articles', () => {
  const fees = searchHelp('buyer protection fee 5%')
  assert.ok(fees.some((a) => a.slug === 'how-buyer-protection-works' || a.slug === 'fees-at-checkout'))
  const claims = searchHelp('open a claim two days')
  assert.ok(claims.some((a) => a.slug === 'opening-a-claim'))
  const bids = searchHelp('proxy max bid increment')
  assert.ok(bids.some((a) => a.slug === 'how-bidding-works'))
  assert.deepEqual(searchHelp('x'), [])
})

test('articles do not invent live USPS labels or card payments', () => {
  const text = HELP_ARTICLES.map((a) => JSON.stringify(a.body)).join('\n').toLowerCase()
  assert.ok(text.includes('coming soon'))
  assert.ok(/card payments are coming soon|paying with a card is coming soon/.test(text))
  assert.ok(/usps/.test(text) && /coming soon/.test(text))
  assert.ok(!/buy a (usps )?label/.test(text))
})

test('fee, claim, and auction facts in the catalog match the product', () => {
  const fees = HELP_ARTICLES.find((a) => a.slug === 'fees-at-checkout')
  const blob = JSON.stringify(fees.body)
  assert.ok(blob.includes('5%') && blob.includes('$0.70'))
  const bid = HELP_ARTICLES.find((a) => a.slug === 'how-bidding-works')
  assert.ok(JSON.stringify(bid.body).includes('Under $1.00: increment $0.05'))
  const end = HELP_ARTICLES.find((a) => a.slug === 'auction-endings')
  assert.ok(JSON.stringify(end.body).includes('last 2 minutes'))
  assert.ok(JSON.stringify(end.body).includes('30 minutes'))
})

test('sitemap and static meta cover every article', () => {
  const paths = helpSitemapPaths()
  assert.ok(paths.includes('/help'))
  assert.ok(paths.includes('/buyer-protection'))
  for (const a of HELP_ARTICLES) assert.ok(paths.includes(helpArticlePath(a)))
  const meta = helpStaticMeta(BUYER_PROTECTION_HELP)
  assert.ok(meta.title.includes('Buyer Protection') || meta.title.includes('How Buyer Protection'))
  assert.equal(helpStaticMeta('/help').path, '/help')
  assert.ok(CLAIM_HELP.includes('opening-a-claim'))
  assert.ok(BIDDING_HELP.includes('how-bidding-works'))
  assert.ok(FEE_HELP.includes('fees-at-checkout'))
})
