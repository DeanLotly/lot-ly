import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HELP_ARTICLES, HELP_CATEGORIES, helpArticle, helpArticlePath, helpSitemapPaths,
  helpStaticMeta, helpBody, parseHelpPath, searchHelp, BUYER_PROTECTION_HELP, CLAIM_HELP, BIDDING_HELP, FEE_HELP,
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

const bodyText = (cardOn) => HELP_ARTICLES.map((a) => JSON.stringify(helpBody(a, cardOn))).join('\n').toLowerCase()

test('flag off (default): articles say card payments are coming soon and never claim Stripe is live', () => {
  const text = bodyText(false)
  assert.ok(/card payments are coming soon|paying with a card is coming soon/.test(text))
  assert.ok(!/stripe/.test(text), 'no Stripe wording while the flag is off')
  assert.ok(!/set up payouts|pay by card/.test(text))
  assert.ok(/usps/.test(text) && /coming soon/.test(text))
  assert.ok(!/buy a (usps )?label/.test(text))
})

test('flag on: articles describe card checkout, held funds, payouts and card refunds', () => {
  const text = bodyText(true)
  assert.ok(/stripe/.test(text))
  assert.ok(/pay by card|pays by card|pay the total by card|one card payment/.test(text))
  assert.ok(/set up payouts/.test(text))
  assert.ok(/back to the card you paid with/.test(text))
  assert.ok(!/card payments are coming soon|paying with a card is coming soon|bank payouts are coming soon|no real money/.test(text), 'no stale coming-soon claims when card payments are live')
  assert.ok(!/wallet-only|your lot-ly ledger/.test(text))
})

test('both modes keep the shared policy facts and never promise a wallet charge', () => {
  for (const on of [false, true]) {
    const text = bodyText(on)
    assert.ok(text.includes('5% of the item subtotal plus $0.70'))
    assert.ok(text.includes('two days'))
    assert.ok(!/taken from your available wallet balance|wallet charge|enough wallet balance/.test(text))
  }
  for (const a of HELP_ARTICLES) assert.ok(helpBody(a, true).length > 0 && helpBody(a, false).length > 0, a.slug)
})

test('SEO descriptions and category blurbs are accurate in either mode', () => {
  const payment = HELP_ARTICLES.filter((a) => !/tracking/.test(a.slug)).map((a) => a.description)
  const static_ = JSON.stringify([payment, HELP_CATEGORIES.map((c) => c.blurb)]).toLowerCase()
  assert.ok(!/stripe|wallet-only|coming soon|check out with your|card payments/.test(static_))
})

test('search follows the payment mode', () => {
  assert.ok(searchHelp('stripe').length === 0)
  assert.ok(searchHelp('stripe', { cardPayments: true }).some((a) => a.slug === 'how-payments-work'))
  assert.ok(searchHelp('set up payouts', { cardPayments: true }).some((a) => a.slug === 'getting-paid' || a.slug === 'your-wallet'))
  assert.ok(searchHelp('card payments coming soon').some((a) => a.slug === 'how-payments-work'))
  assert.ok(!searchHelp('card payments coming soon', { cardPayments: true }).some((a) => a.slug === 'how-payments-work'))
})

test('fee, claim, and auction facts in the catalog match the product', () => {
  const fees = HELP_ARTICLES.find((a) => a.slug === 'fees-at-checkout')
  const blob = JSON.stringify(helpBody(fees, false)) + JSON.stringify(helpBody(fees, true))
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

test('prohibited items article is published under account-safety', () => {
  const a = helpArticle('account-safety', 'prohibited-items')
  assert.ok(a)
  assert.equal(helpArticlePath(a), '/help/account-safety/prohibited-items')
  const text = JSON.stringify(helpBody(a, false)).toLowerCase()
  assert.match(text, /weapons/)
  assert.match(text, /pay only through lot-ly/)
  assert.ok(!/v3nmo|regex|score/.test(text), 'help copy must not expose detection rules')
})
