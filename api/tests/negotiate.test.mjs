import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { makeD1 } from './helpers/d1-shim.mjs'
import {
  minBuyNowCents, parseBuyNow, buyNowAvailable, parseOfferRules, offerDecision, bundleOfferRules, AUTO_DECLINE_MESSAGE,
} from '../../shared/negotiate.js'
import { cancelRateSummary, isSellerFaultCancel } from '../../shared/cancel.js'
import { publicizeLot, placeProxyBid } from '../src/auction.js'
import { claimBuyItNow } from '../src/buy-it-now.js'
import { sellerCancelRate } from '../src/shop-profile.js'

// ---- Buy It Now rules

test('Buy It Now must be at least 30% above the start (rounded up to the cent)', () => {
  assert.equal(minBuyNowCents(1000), 1300)
  assert.equal(minBuyNowCents(999), 1299)
  assert.equal(minBuyNowCents(333), 433)
  assert.deepEqual(parseBuyNow(1300, { startingBid: 1000 }), { value: 1300 })
  assert.match(parseBuyNow(1299, { startingBid: 1000 }).error, /30% above the starting bid \(\$13\.00/)
  assert.deepEqual(parseBuyNow('', { startingBid: 1000 }), { value: null })
  assert.deepEqual(parseBuyNow(null, { startingBid: 1000 }), { value: null })
  assert.ok(parseBuyNow('abc', { startingBid: 1000 }).error)
})

test('Buy It Now can not undercut the reserve', () => {
  assert.match(parseBuyNow(2000, { startingBid: 1000, reserve: 2500 }).error, /reserve/)
  assert.deepEqual(parseBuyNow(2500, { startingBid: 1000, reserve: 2500 }), { value: 2500 })
})

test('Buy It Now: gone after the first bid, or after the reserve is met when there is one', () => {
  const base = { listing_type: 'auction', status: 'active', buy_now_cents: 5000, current_bid: 1000, bid_count: 0, ends_at: 2000 }
  assert.equal(buyNowAvailable(base, 1000), true)
  assert.equal(buyNowAvailable({ ...base, bid_count: 1 }, 1000), false, 'no reserve: first bid removes it')
  assert.equal(buyNowAvailable({ ...base, leading_bidder_id: 'u' }, 1000), false)
  const withReserve = { ...base, reserve_price: 3000 }
  assert.equal(buyNowAvailable({ ...withReserve, bid_count: 2, current_bid: 2000 }, 1000), true, 'reserve not met yet: still on offer')
  assert.equal(buyNowAvailable({ ...withReserve, bid_count: 2, current_bid: 3000 }, 1000), false, 'reserve met: gone')
  assert.equal(buyNowAvailable({ ...base, status: 'sold' }, 1000), false)
  assert.equal(buyNowAvailable({ ...base, ends_at: 900 }, 1000), false)
  assert.equal(buyNowAvailable({ ...base, buy_now_cents: null }, 1000), false)
  assert.equal(buyNowAvailable({ ...base, listing_type: 'fixed' }, 1000), false)
})

test('publicizeLot shows Buy It Now only while it is on offer, and never leaks the offer thresholds', () => {
  const lot = { id: 'L', seller_id: 's', listing_type: 'auction', status: 'active', starting_bid: 1000, current_bid: 1000, buy_now_cents: 5000, ends_at: 2000, bid_count: 0, auto_accept_cents: 900, auto_decline_cents: 100 }
  const open = publicizeLot(lot, 'buyer', 1000)
  assert.equal(open.buy_now_cents, 5000)
  assert.equal(open.buy_now_available, true)
  assert.ok(!('auto_accept_cents' in open) && !('auto_decline_cents' in open))
  const bid = publicizeLot({ ...lot, bid_count: 1, leading_bidder_id: 'x' }, 'buyer', 1000)
  assert.equal(bid.buy_now_cents, null)
  assert.equal(bid.buy_now_available, false)
  const mine = publicizeLot({ ...lot, bid_count: 1, leading_bidder_id: 'x' }, 's', 1000)
  assert.equal(mine.buy_now_cents, 5000, 'the seller still sees what they set')
  assert.equal(mine.auto_accept_cents, 900, 'and their private thresholds')
  const fixed = publicizeLot({ id: 'F', seller_id: 's', listing_type: 'fixed', status: 'active', current_bid: 900, auto_accept_cents: 800 }, 'buyer', 1000)
  assert.equal(fixed.buy_now_cents, null)
  assert.ok(!('auto_accept_cents' in fixed))
})

// ---- Offer thresholds

test('thresholds: auto-decline < auto-accept <= price', () => {
  assert.deepEqual(parseOfferRules(8000, 5000, 10000), { accept: 8000, decline: 5000 })
  assert.deepEqual(parseOfferRules(10000, null, 10000), { accept: 10000, decline: null }, 'accept may equal the price')
  assert.deepEqual(parseOfferRules('', '', 10000), { accept: null, decline: null })
  assert.match(parseOfferRules(10001, null, 10000).error, /higher than your price/)
  assert.match(parseOfferRules(null, 10000, 10000).error, /below your price/)
  assert.match(parseOfferRules(5000, 5000, 10000).error, /lower than auto-accept/)
  assert.match(parseOfferRules(4000, 5000, 10000).error, /lower than auto-accept/)
  assert.ok(parseOfferRules('x', null, 10000).error)
})

test('an offer is accepted at or above auto-accept, declined below auto-decline, otherwise left for the seller', () => {
  const rules = { accept: 8000, decline: 5000 }
  assert.equal(offerDecision(8000, rules), 'accept')
  assert.equal(offerDecision(9500, rules), 'accept')
  assert.equal(offerDecision(7999, rules), 'review')
  assert.equal(offerDecision(5000, rules), 'review', 'exactly at auto-decline is not below it')
  assert.equal(offerDecision(4999, rules), 'decline')
  assert.equal(offerDecision(100, { accept: null, decline: null }), 'review')
  assert.equal(offerDecision(100, { accept: 8000, decline: null }), 'review')
  assert.equal(offerDecision(9000, { accept: null, decline: 5000 }), 'review')
})

test('the polite decline message never contains a number', () => {
  assert.ok(!/\d/.test(AUTO_DECLINE_MESSAGE))
  assert.match(AUTO_DECLINE_MESSAGE, /^Thanks for your offer/)
})

test('bundles: auto-accept needs every item to have one, auto-decline adds up what is set', () => {
  const all = bundleOfferRules([{ auto_accept_cents: 800, auto_decline_cents: 300 }, { auto_accept_cents: 1500, auto_decline_cents: 500 }])
  assert.deepEqual(all, { accept: 2300, decline: 800 })
  const partial = bundleOfferRules([{ auto_accept_cents: 800 }, { auto_decline_cents: 500 }])
  assert.deepEqual(partial, { accept: null, decline: 500 })
  assert.deepEqual(bundleOfferRules([]), { accept: null, decline: null })
  assert.equal(offerDecision(2300, all), 'accept')
  assert.equal(offerDecision(799, all), 'decline')
})

// ---- Cancellation rate

test('cancellation rate shows only from 5 orders and counts seller-fault cancels only', () => {
  assert.equal(cancelRateSummary(4, 4).show, false)
  assert.equal(cancelRateSummary(0, 0).show, false)
  const five = cancelRateSummary(5, 1)
  assert.equal(five.show, true)
  assert.equal(five.percent, 20)
  assert.match(five.label, /^20% \(1 of 5 orders, last 90 days\)$/)
  assert.match(cancelRateSummary(40, 1).label, /^2\.5% \(1 of 40/)
  assert.equal(cancelRateSummary(10, 0).percent, 0)
  assert.equal(cancelRateSummary(5, 99).cancels, 5, 'never more cancels than orders')
  assert.equal(isSellerFaultCancel({ cancelled_at: 1, cancel_by: 'seller', cancel_reason: 'out_of_stock' }), true)
  assert.equal(isSellerFaultCancel({ cancelled_at: 1, cancel_by: 'seller', cancel_reason: 'buyer_requested' }), false)
  assert.equal(isSellerFaultCancel({ cancelled_at: 1, cancel_by: 'system', cancel_reason: 'seller_no_ship' }), true)
  assert.equal(isSellerFaultCancel({ cancelled_at: 1, cancel_by: 'buyer', cancel_reason: 'changed_mind' }), false)
  assert.equal(isSellerFaultCancel({ cancelled_at: null, cancel_by: 'seller' }), false)
})

const ordersDb = () => {
  const raw = new DatabaseSync(':memory:')
  raw.exec(`CREATE TABLE orders (id TEXT PRIMARY KEY, seller_id TEXT, buyer_id TEXT, status TEXT, created_at INTEGER, cancelled_at INTEGER, cancel_by TEXT, cancel_reason TEXT)`)
  return { raw, env: { DB: makeD1(raw) } }
}
const NOW = 10_000_000
const day = 86400
const addOrder = (raw, id, seller, o = {}) => raw.prepare('INSERT INTO orders VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(
  id, seller, 'b', o.status || 'pending', o.created != null ? o.created : NOW - day, o.cancelled_at || null, o.by || null, o.reason || null)

test('sellerCancelRate: 90-day window, seller-fault only, unpaid orders excluded', async () => {
  const { raw, env } = ordersDb()
  for (let i = 0; i < 6; i++) addOrder(raw, 'ok' + i, 's1', { status: 'confirmed' })
  addOrder(raw, 'c1', 's1', { status: 'refunded', cancelled_at: NOW - 100, by: 'seller', reason: 'out_of_stock' })
  addOrder(raw, 'c2', 's1', { status: 'refunded', cancelled_at: NOW - 100, by: 'seller', reason: 'buyer_requested' }) // not the seller's fault
  addOrder(raw, 'c3', 's1', { status: 'refunded', cancelled_at: NOW - 100, by: 'buyer', reason: 'changed_mind' })    // not the seller's fault
  addOrder(raw, 'old', 's1', { status: 'refunded', created: NOW - 120 * day, cancelled_at: NOW - 119 * day, by: 'system' }) // outside the window
  addOrder(raw, 'unpaid', 's1', { status: 'awaiting_checkout' })
  addOrder(raw, 'other', 's2', { status: 'confirmed' })
  const r = await sellerCancelRate(env, 's1', NOW)
  assert.equal(r.orders, 9)
  assert.equal(r.cancels, 1)
  assert.equal(r.show, true)
  assert.equal(r.percent, 11.1)
  const few = await sellerCancelRate(env, 's2', NOW)
  assert.equal(few.show, false)
})

// ---- Buy It Now atomicity (real SQLite so the conditional UPDATE / INSERT ... SELECT behave like D1)

const auctionDb = (lot = {}) => {
  const raw = new DatabaseSync(':memory:')
  raw.exec(`
    CREATE TABLE lots (id TEXT PRIMARY KEY, seller_id TEXT, title TEXT, status TEXT, listing_type TEXT, starting_bid INTEGER, current_bid INTEGER,
      reserve_price INTEGER, ends_at INTEGER, original_ends_at INTEGER, extension_seconds INTEGER DEFAULT 0, leading_bidder_id TEXT,
      auction_rev INTEGER DEFAULT 0, buy_now_cents INTEGER, closed_reason TEXT, image_keys TEXT);
    CREATE TABLE bids (id TEXT PRIMARY KEY, lot_id TEXT, bidder_id TEXT, amount INTEGER, created_at INTEGER, kind TEXT);
    CREATE TABLE auction_maxes (lot_id TEXT, bidder_id TEXT, max_amount INTEGER, created_at INTEGER, updated_at INTEGER, PRIMARY KEY (lot_id, bidder_id));
    CREATE TABLE orders (id TEXT PRIMARY KEY, lot_id TEXT UNIQUE, buyer_id TEXT, seller_id TEXT, amount INTEGER, fee INTEGER, shipping INTEGER, shipping_type TEXT,
      total INTEGER, source TEXT, status TEXT, created_at INTEGER, updated_at INTEGER, subtotal INTEGER, discount INTEGER, discount_percent INTEGER, item_count INTEGER);
    CREATE TABLE order_items (id TEXT PRIMARY KEY, order_id TEXT, lot_id TEXT UNIQUE, price INTEGER, position INTEGER, title TEXT, image_keys TEXT, created_at INTEGER);
  `)
  const l = { id: 'L', seller_id: 'seller', title: 'Lamp', status: 'active', listing_type: 'auction', starting_bid: 1000, current_bid: 1000, ends_at: NOW + 3600, original_ends_at: NOW + 3600, buy_now_cents: 5000, auction_rev: 0, ...lot }
  const cols = Object.keys(l)
  raw.prepare(`INSERT INTO lots (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...cols.map((c) => l[c]))
  const env = { DB: makeD1(raw) }
  const getLot = () => raw.prepare('SELECT * FROM lots WHERE id = ?').get('L')
  const claim = (buyerId, extra = {}) => claimBuyItNow(env, NOW, { lot: getLot(), buyerId, price: 5000, fee: 320, shipping: 500, shippingType: 'flat', orderId: 'ord_bin_L', ...extra })
  return { raw, env, getLot, claim }
}

test('Buy It Now: ends the auction and creates the order in one step', async () => {
  const { raw, getLot, claim } = auctionDb()
  const r = await claim('buyer')
  assert.equal(r.ok, true)
  assert.equal(r.order.total, 5820)
  const lot = getLot()
  assert.equal(lot.status, 'sold')
  assert.equal(lot.closed_reason, 'sold')
  assert.equal(lot.current_bid, 5000)
  assert.equal(lot.leading_bidder_id, 'buyer')
  const order = raw.prepare('SELECT * FROM orders').get()
  assert.equal(order.status, 'awaiting_checkout')
  assert.equal(order.buyer_id, 'buyer')
  assert.equal(order.amount, 5000)
  assert.equal(order.source, 'auction_bin')
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM order_items').get().n, 1)
})

test('Buy It Now: a bid that landed first wins and no order is written', async () => {
  const { raw, env, getLot, claim } = auctionDb()
  const stale = getLot() // the buyer loaded the page before the bid
  const bid = await placeProxyBid(env, { lot: stale, bidderId: 'bidder', maxAmount: 1500, now: NOW })
  assert.equal(bid.status, 'bid placed')
  const r = await claimBuyItNow(env, NOW, { lot: stale, buyerId: 'buyer', price: 5000, fee: 320, shipping: 500, shippingType: 'flat' })
  assert.equal(r.ok, undefined)
  assert.equal(r.code, 'bid_first')
  assert.equal(r.status, 409)
  assert.equal(getLot().status, 'active')
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 0)
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM order_items').get().n, 0)
})

test('Buy It Now: if it lands first the late bid is rejected and rolled back', async () => {
  const { raw, env, getLot, claim } = auctionDb()
  const stale = getLot()
  const r = await claim('buyer')
  assert.equal(r.ok, true)
  const bid = await placeProxyBid(env, { lot: stale, bidderId: 'bidder', maxAmount: 1500, now: NOW })
  assert.ok(bid.error, 'the bid must fail')
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM bids').get().n, 0)
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM auction_maxes').get().n, 0)
  assert.equal(getLot().leading_bidder_id, 'buyer')
})

test('Buy It Now: at the same instant exactly one wins', async () => {
  const { raw, env, getLot } = auctionDb()
  const stale = getLot()
  const [a, b] = await Promise.all([
    claimBuyItNow(env, NOW, { lot: stale, buyerId: 'one', price: 5000, fee: 320, shipping: 0, shippingType: 'free', orderId: 'o1' }),
    claimBuyItNow(env, NOW, { lot: stale, buyerId: 'two', price: 5000, fee: 320, shipping: 0, shippingType: 'free', orderId: 'o2' }),
  ])
  assert.equal([a, b].filter((x) => x.ok).length, 1)
  assert.equal([a, b].filter((x) => x.code === 'gone').length, 1)
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 1)
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM order_items').get().n, 1)
})

test('Buy It Now: with a reserve it stays on offer under the reserve, and goes once the reserve is met', async () => {
  const under = auctionDb({ reserve_price: 3000, current_bid: 2000, leading_bidder_id: 'bidder' })
  const ok = await under.claim('buyer')
  assert.equal(ok.ok, true, 'a leading bid still under the reserve does not block Buy It Now')
  const met = auctionDb({ reserve_price: 3000, current_bid: 3000, leading_bidder_id: 'bidder' })
  const no = await met.claim('buyer')
  assert.equal(no.code, 'bid_first')
  assert.equal(met.getLot().status, 'active')
})

test('Buy It Now: ended, sold or changed-price lots are refused', async () => {
  const ended = auctionDb({ ends_at: NOW - 1 })
  assert.equal((await ended.claim('buyer')).code, 'ended')
  const sold = auctionDb({ status: 'sold' })
  assert.equal((await sold.claim('buyer')).code, 'gone')
  const changed = auctionDb({ buy_now_cents: 6000 })
  assert.equal((await changed.claim('buyer')).code, 'changed')
  const own = auctionDb()
  assert.ok(!(await own.claim('seller')).ok, 'the seller can not buy their own listing')
})
