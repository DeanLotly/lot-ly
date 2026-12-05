import test from 'node:test'
import assert from 'node:assert/strict'
import {
  slugify, itemPath, itemIdFromParam, matchesItemParam, shopPath, categoryPath,
  categoryFromSlug, parseSeoPath, productJsonLd, itemBreadcrumbs, shopBreadcrumbs,
  categoryBreadcrumbs, conditionSchemaUrl, offerAvailability, unavailableCopy,
  isUnavailableLot, robotsTxt, assertProductJsonLd, assertBreadcrumbJsonLd,
  suggestUsernameBase, isReservedUsername, CATEGORY_PAGES, priceAmount,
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

test('robots.txt points at the sitemap and disallows account, admin and api', () => {
  const body = robotsTxt('https://lot-ly.com')
  assert.match(body, /Allow: \//)
  assert.match(body, /Disallow: \/account/)
  assert.match(body, /Disallow: \/admin/)
  assert.match(body, /Disallow: \/api/)
  assert.match(body, /Sitemap: https:\/\/lot-ly\.com\/sitemap\.xml/)
})

test('username suggestions avoid reserved paths', () => {
  assert.equal(isReservedUsername('admin'), true)
  assert.equal(isReservedUsername('priya'), false)
  assert.equal(suggestUsernameBase('Priya Shah', 'priya@example.com'), 'priya-shah')
  assert.equal(suggestUsernameBase('', 'mira@example.com'), 'mira')
  assert.equal(suggestUsernameBase('Admin', 'a@example.com'), 'shop')
})
