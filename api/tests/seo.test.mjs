import test from 'node:test'
import assert from 'node:assert/strict'
import {
  slugify, itemPath, itemIdFromParam, matchesItemParam, shopPath, categoryPath,
  categoryFromSlug, parseSeoPath, productJsonLd, itemBreadcrumbs, shopBreadcrumbs,
  categoryBreadcrumbs, conditionSchemaUrl, offerAvailability, unavailableCopy,
  isUnavailableLot, robotsTxt, assertProductJsonLd, assertBreadcrumbJsonLd,
  suggestUsernameBase, isReservedUsername, CATEGORY_PAGES, priceAmount,
  escapeHtml, shareItemTags, conditionLabel, productConditionOg, offerPriceCents,
  parseSitemapRequest, buildUrlsetXml, buildSitemapIndexXml, sitemapIndexLocs,
  SITEMAP_PAGE_SIZE, SITEMAP_CACHE_CONTROL, SEO_HTML_CACHE_CONTROL,
} from '../../shared/seo.js'

const yoga = { id: 'seed-yoga-mat', title: 'Yoga mat, 5mm, with carry strap', description: 'A lightly used yoga mat.', current_bid: 1400, status: 'active', condition: 'very_good', category: 'Sports', brand: 'Unmarked', image_keys: 'https://example.com/mat.jpg' }

test('slugify strips punctuation and lowercases', () => {
  assert.equal(slugify('Yoga mat, 5mm, with carry strap'), 'yoga-mat-5mm-with-carry-strap')
  assert.equal(slugify(''), 'item')
})

test('item paths are /item/:id-slug and parse both old and new URLs', () => {
  const path = itemPath(yoga)
  assert.equal(path, '/item/seed-yoga-mat-yoga-mat-5mm-with-carry-strap')
  assert.equal(itemIdFromParam('seed-yoga-mat'), 'seed-yoga-mat')
  const uuid = '07ef2e86-321b-4d3a-93d3-914e5e58fc2d'
  assert.equal(itemIdFromParam(uuid + '-yoga-mat'), uuid)
  assert.equal(itemIdFromParam(uuid), uuid)
  assert.equal(matchesItemParam(yoga, 'seed-yoga-mat'), true)
  assert.equal(matchesItemParam(yoga, 'seed-yoga-mat-yoga-mat-5mm-with-carry-strap'), true)
  assert.equal(matchesItemParam(yoga, 'other-id'), false)
  const parsed = parseSeoPath(path)
  assert.equal(parsed.name, 'item')
  assert.equal(parsed.param, 'seed-yoga-mat-yoga-mat-5mm-with-carry-strap')
})

test('shop and category paths canonicalize old seller URLs in parseSeoPath', () => {
  assert.equal(shopPath({ username: 'priya', id: 'demo-priya' }), '/shop/priya')
  assert.equal(shopPath({ id: 'demo-priya' }), '/seller/demo-priya')
  assert.equal(parseSeoPath('/shop/priya').name, 'shop')
  assert.equal(parseSeoPath('/seller/demo-priya').name, 'seller')
  assert.equal(parseSeoPath('/c/fashion').name, 'category')
  assert.equal(parseSeoPath('/c/fashion').category, 'fashion')
  assert.equal(categoryPath('fashion'), '/c/fashion')
  assert.equal(categoryFromSlug('home').label, 'Home & Design')
  assert.equal(CATEGORY_PAGES.length, 11)
})

test('Vinted conditions map onto schema.org itemCondition', () => {
  assert.equal(conditionSchemaUrl('new_with_tags'), 'https://schema.org/NewCondition')
  assert.equal(conditionSchemaUrl('new'), 'https://schema.org/NewCondition')
  assert.equal(conditionSchemaUrl('new_without_tags'), 'https://schema.org/NewCondition')
  assert.equal(conditionSchemaUrl('very_good'), 'https://schema.org/UsedCondition')
  assert.equal(conditionSchemaUrl('like-new'), 'https://schema.org/UsedCondition')
  assert.equal(conditionSchemaUrl('good'), 'https://schema.org/UsedCondition')
  assert.equal(conditionSchemaUrl('satisfactory'), 'https://schema.org/UsedCondition')
  assert.equal(conditionSchemaUrl('fair'), 'https://schema.org/UsedCondition')
})

test('Product + Offer JSON-LD has the required schema shape', () => {
  const url = 'https://lot-ly.com' + itemPath(yoga)
  const data = productJsonLd(yoga, { url, image: 'https://example.com/mat.jpg' })
  const issues = assertProductJsonLd(data)
  assert.deepEqual(issues, [], issues.join('; '))
  assert.equal(data.offers.price, '14.00')
  assert.equal(data.offers.priceCurrency, 'USD')
  assert.equal(data.offers.availability, 'https://schema.org/InStock')
  assert.equal(data.itemCondition, 'https://schema.org/UsedCondition')
  const sold = productJsonLd({ ...yoga, status: 'sold' }, { url })
  assert.equal(sold.offers.availability, 'https://schema.org/SoldOut')
  const crumbs = itemBreadcrumbs(yoga, 'https://lot-ly.com')
  assert.deepEqual(assertBreadcrumbJsonLd(crumbs), [])
  assert.equal(crumbs.itemListElement[0].item, 'https://lot-ly.com/')
  assert.equal(crumbs.itemListElement[1].item, 'https://lot-ly.com/c/sports')
  assert.equal(crumbs.itemListElement[2].item, url)
  assert.deepEqual(assertBreadcrumbJsonLd(shopBreadcrumbs({ name: 'Priya Shah', username: 'priya' }, 'https://lot-ly.com')), [])
  assert.deepEqual(assertBreadcrumbJsonLd(categoryBreadcrumbs('fashion', 'https://lot-ly.com')), [])
})

test('sold and removed copy plus availability helpers', () => {
  assert.equal(unavailableCopy({ status: 'sold' }), 'This item has sold')
  assert.equal(unavailableCopy({ status: 'deleted' }), 'This item has sold')
  assert.equal(unavailableCopy({ status: 'hidden' }), 'This item has sold')
  assert.equal(isUnavailableLot({ status: 'active' }), false)
  assert.equal(isUnavailableLot({ status: 'sold' }), true)
  assert.equal(offerAvailability({ status: 'ended' }), 'https://schema.org/OutOfStock')
  assert.equal(priceAmount(1400), '14.00')
})

test('robots.txt points at the sitemap and disallows account, cart, checkout and api', () => {
  const body = robotsTxt('https://lot-ly.com')
  assert.match(body, /Allow: \//)
  assert.match(body, /Disallow: \/account/)
  assert.match(body, /Disallow: \/admin/)
  assert.match(body, /Disallow: \/api/)
  assert.match(body, /Disallow: \/cart/)
  assert.match(body, /Disallow: \/checkout/)
  assert.match(body, /Sitemap: https:\/\/lot-ly\.com\/sitemap\.xml/)
})

test('share tags: sold items say Sold, hidden and QA get noindex, prices use the sale', () => {
  const url = 'https://lot-ly.com' + itemPath(yoga)
  const live = shareItemTags({ ...yoga, listing_type: 'fixed', seller_name: 'Priya Shah' }, { url, image: 'https://example.com/mat.jpg' })
  assert.match(live.title, /Yoga mat/)
  assert.match(live.title, /\$14\.00/)
  assert.equal(live.condition, 'Very good')
  assert.equal(live.productCondition, 'used')
  assert.equal(live.priceAmount, '14.00')
  assert.equal(live.hidden, false)
  assert.doesNotMatch(live.description, /\n/)

  const sold = shareItemTags({ ...yoga, status: 'sold' }, { url })
  assert.equal(sold.title, 'Sold — Yoga mat, 5mm, with carry strap | Lot-ly')
  assert.match(sold.description, /^Sold for \$14\.00/)
  assert.equal(sold.sold, true)
  assert.ok(!sold.robots)

  const hidden = shareItemTags({ ...yoga, status: 'hidden' }, { url })
  assert.equal(hidden.title, 'This listing is no longer available | Lot-ly')
  assert.equal(hidden.robots, 'noindex, follow')
  assert.equal(hidden.hidden, true)

  const removed = shareItemTags(yoga, { url, removed: true })
  assert.equal(removed.robots, 'noindex, follow')
  assert.equal(removed.title, hidden.title)

  const qa = shareItemTags(yoga, { url, qaHidden: true })
  assert.equal(qa.robots, 'noindex, follow')

  const sale = shareItemTags({ ...yoga, sale_price: 1120, current_bid: 1400 }, { url })
  assert.match(sale.title, /\$11\.20/)
  assert.equal(offerPriceCents({ current_bid: 1400, sale_price: 1120 }), 1120)
  const ld = productJsonLd({ ...yoga, sale_price: 1120, current_bid: 1400 }, { url })
  assert.equal(ld.offers.price, '11.20')
})

test('HTML escape and condition labels', () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;')
  assert.equal(escapeHtml('A & B'), 'A &amp; B')
  const evil = shareItemTags({ ...yoga, title: 'Lamp <script>alert(1)</script>' }, { url: 'https://lot-ly.com/item/x' })
  const injected = `<title>${escapeHtml(evil.title)}</title>`
  assert.equal(injected.includes('<script>'), false)
  assert.match(injected, /&lt;script&gt;/)
  assert.equal(conditionLabel('good'), 'Good')
  assert.equal(conditionLabel('new_with_tags'), 'New with tags')
  assert.equal(productConditionOg('new_without_tags'), 'new')
  assert.equal(productConditionOg('very_good'), 'used')
})

test('sitemap helpers paginate and cache for about an hour', () => {
  assert.equal(SITEMAP_PAGE_SIZE, 4500)
  assert.match(SITEMAP_CACHE_CONTROL, /s-maxage=3600/)
  assert.match(SEO_HTML_CACHE_CONTROL, /s-maxage=300/)
  assert.deepEqual(parseSitemapRequest('/sitemap.xml'), { name: 'sitemap', page: 1, isIndex: true })
  assert.deepEqual(parseSitemapRequest('/sitemap-3.xml'), { name: 'sitemap', page: 3, isIndex: false })
  assert.equal(parseSitemapRequest('/robots.txt'), null)
  const xml = buildUrlsetXml([
    { loc: 'https://lot-ly.com/item/a-b', lastmod: 1796431011, changefreq: 'hourly', priority: '0.8' },
    { loc: 'https://lot-ly.com/?q=<x>', changefreq: 'daily', priority: '0.7' },
  ])
  assert.match(xml, /urlset/)
  assert.match(xml, /<loc>https:\/\/lot-ly\.com\/item\/a-b<\/loc>/)
  assert.match(xml, /&lt;x&gt;/)
  assert.equal(xml.includes('<x>'), false)
  const index = buildSitemapIndexXml(sitemapIndexLocs('https://lot-ly.com', 2))
  assert.match(index, /sitemapindex/)
  assert.match(index, /https:\/\/lot-ly\.com\/sitemap-1\.xml/)
  assert.match(index, /https:\/\/lot-ly\.com\/sitemap-2\.xml/)
})

test('username suggestions avoid reserved paths', () => {
  assert.equal(isReservedUsername('admin'), true)
  assert.equal(isReservedUsername('priya'), false)
  assert.equal(suggestUsernameBase('Priya Shah', 'priya@example.com'), 'priya-shah')
  assert.equal(suggestUsernameBase('', 'mira@example.com'), 'mira')
  assert.equal(suggestUsernameBase('Admin', 'a@example.com'), 'shop')
})
