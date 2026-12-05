import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  scoreLot, diversifyFeed, normalizeFeedPrefs, publicFeedPrefs, publicizeFeedItem,
  pageFeed, rankFeed, MAX_PER_SELLER, applyBrowseFilters,
} from '../src/feed.js'

const now = 1_800_000_000
const lot = (over = {}) => ({
  id: over.id || 'l1',
  seller_id: over.seller_id || 's1',
  title: over.title || 'Lamp',
  brand: over.brand || 'Uniqlo',
  category: over.category || 'home',
  size: over.size || '',
  current_bid: over.current_bid ?? 2000,
  created_at: over.created_at ?? now - 3600,
  listing_type: over.listing_type || 'fixed',
  status: 'active',
})

const signals = (over = {}) => ({
  prefs: normalizeFeedPrefs(over.prefs || {}),
  favoriteCategories: over.favoriteCategories || [],
  favoriteBrands: over.favoriteBrands || [],
  favoriteSizes: over.favoriteSizes || [],
  viewedCategories: over.viewedCategories || [],
  viewedBrands: over.viewedBrands || [],
  searches: over.searches || [],
  followed: over.followed || new Set(),
  ...over,
})

test('followed shops, favorites, views, saved searches and prefs all add explainable points', () => {
  const s = signals({
    prefs: { categories: ['home'], brands: ['Uniqlo'], sizes: ['M'], min_price: 1000, max_price: 3000, onboarded: true },
    favoriteCategories: [{ value: 'home', weight: 2 }],
    favoriteBrands: [{ value: 'Uniqlo', weight: 2 }],
    viewedCategories: [{ value: 'fashion', weight: 1 }],
    followed: new Set(['s1']),
    searches: [{ name: 'Home lamps', filters: { category: 'home', max_price: 5000 } }],
  })
  const r = scoreLot(lot({ size: 'M' }), s, now)
  assert.ok(r.score > 20, 'followed shop plus other signals should score well: ' + r.score)
  const keys = r.reasons.map((x) => x.key)
  assert.ok(keys.includes('follow'))
  assert.ok(keys.includes('favorite_brand') || keys.includes('favorite_category'))
  assert.ok(keys.includes('saved_search'))
  assert.ok(keys.includes('pref_category') || keys.includes('pref_brand'))
  assert.ok(r.reasons.every((x) => x.text && !/regex|weight map|scoreLot/i.test(x.text)))
})

test('recency boosts a fresh listing over an old one with the same signals', () => {
  const s = signals()
  const fresh = scoreLot(lot({ id: 'new', created_at: now - 3600 }), s, now)
  const old = scoreLot(lot({ id: 'old', created_at: now - 40 * 86400 }), s, now)
  assert.ok(fresh.score > old.score, `${fresh.score} vs ${old.score}`)
})

test('own-like exclusions are not scored here; diversity caps sellers and mixes categories', () => {
  const s = signals({ favoriteCategories: [{ value: 'fashion', weight: 3 }] })
  const ranked = []
  for (let i = 0; i < 8; i++) {
    ranked.push({
      lot: lot({ id: 'a' + i, seller_id: 'alice', category: 'fashion', created_at: now - i }),
      score: 50 - i,
      reasons: [],
    })
  }
  for (let i = 0; i < 4; i++) {
    ranked.push({
      lot: lot({ id: 'b' + i, seller_id: 'bob', category: 'home', created_at: now - i }),
      score: 40 - i,
      reasons: [],
    })
  }
  const out = diversifyFeed(ranked, { maxPerSeller: 3, maxRun: 2 })
  const alice = out.filter((x) => x.lot.seller_id === 'alice').length
  assert.equal(alice, MAX_PER_SELLER)
  const bob = out.filter((x) => x.lot.seller_id === 'bob').length
  assert.ok(bob >= 1)
  // After taking 3 from Alice, remaining slots can include Bob so the feed is mixed
  const cats = out.slice(0, 6).map((x) => x.lot.category)
  assert.ok(cats.includes('home'), 'should mix in another category rather than a long fashion run')
})

test('publicizeFeedItem only attaches reasons when explain is on', () => {
  const item = { lot: lot(), score: 18, reasons: [{ text: 'From a shop you follow', points: 20 }] }
  const plain = publicizeFeedItem(item, { explain: false })
  assert.equal(plain.id, 'l1')
  assert.equal('feed_explain' in plain, false)
  assert.equal('score' in plain, false)
  const admin = publicizeFeedItem(item, { explain: true })
  assert.ok(admin.feed_explain)
  assert.equal(admin.feed_explain.score, 18)
  assert.deepEqual(admin.feed_explain.reasons, ['From a shop you follow'])
})

test('prefs normalize, clamp inverted prices, and stay quiet when missing', () => {
  const n = normalizeFeedPrefs({ categories: ['Home', 'home', ''], brands: ['Nike', 'nike'], sizes: ['M'], min_price: 5000, max_price: 1000 })
  assert.deepEqual(n.categories, ['home'])
  assert.deepEqual(n.brands, ['Nike'])
  assert.equal(n.min_price, 1000)
  assert.equal(n.max_price, 5000)
  assert.deepEqual(publicFeedPrefs(null), {
    categories: [], sizes: [], brands: [], min_price: null, max_price: null, onboarded: false,
  })
  assert.equal(publicFeedPrefs({ categories: '["shoes"]', onboarded_at: 10 }).onboarded, true)
  assert.deepEqual(publicFeedPrefs({ categories: '["shoes"]', onboarded_at: 10 }).categories, ['shoes'])
})

test('pagination walks a ranked list with a cursor and reports has_more', () => {
  const ranked = rankFeed([
    lot({ id: 'a', seller_id: 's1', created_at: now - 10 }),
    lot({ id: 'b', seller_id: 's2', created_at: now - 20 }),
    lot({ id: 'c', seller_id: 's3', created_at: now - 30 }),
    lot({ id: 'd', seller_id: 's4', created_at: now - 40 }),
  ], signals({ followed: new Set(['s2']) }), now)
  const p1 = pageFeed(ranked, { limit: 2 })
  assert.equal(p1.items.length, 2)
  assert.equal(p1.has_more, true)
  assert.ok(p1.next_cursor && p1.next_cursor.id)
  // Followed shop should lead
  assert.equal(p1.items[0].lot.id, 'b')
  const p2 = pageFeed(ranked, { limit: 2, cursor: p1.next_cursor })
  assert.equal(p2.items.length, 2)
  assert.equal(p2.has_more, false)
  const ids = [...p1.items, ...p2.items].map((x) => x.lot.id)
  assert.deepEqual(new Set(ids).size, 4)
})

test('browse filters still apply on top of ranking', () => {
  assert.equal(applyBrowseFilters(lot({ category: 'home' }), { category: 'fashion' }), false)
  assert.equal(applyBrowseFilters(lot({ category: 'fashion' }), { category: 'fashion' }), true)
})
