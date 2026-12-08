import { test } from '../lib/harness.mjs'
import { createLot, buyNow, orderAction, call, getLot, orders, upload } from '../lib/api.mjs'
import { goto, text, ok, eq, click, waitBody, bodyText, match, until } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Public GETs are edge-cached by URL, so each call gets its own cache-busting value.
let bust = 0
const fresh = (u, token) => call(u + (u.includes('?') ? '&' : '?') + 'fresh=1&_=' + (++bust), { token }).then((r) => r.data)
const shots = () => { const d = process.env.F39_SHOTS; if (d) mkdirSync(d, { recursive: true }); return d }

const offer = (u, body) => call('/api/offers', { method: 'POST', token: u.token, json: body })
const respond = (u, offer_id, action, amount) => call('/api/offers/respond', { method: 'POST', token: u.token, json: { offer_id, action, ...(amount ? { amount } : {}) } })
const buyOffer = (u, offer_id) => call('/api/offers/buy', { method: 'POST', token: u.token, json: { offer_id } })
const myOffers = (u) => call('/api/offers', { token: u.token }).then((r) => r.data.offers || [])

test('Buy It Now on an auction: rules, atomic purchase, bidders told, UI', { quick: true }, async (t) => {
  const seller = await t.user('binseller'), buyer = await t.user('binbuyer'), bidder = await t.user('binbidder')
  const tag = `${t.run} ${t.project}${t.attempt}`
  const auction = (extra) => createLot(seller, { title: `E2E BIN lamp ${tag}`, listing_type: 'auction', starting_bid: 1000, duration_hours: 24, ...extra })

  // The rules: at least 30% above the start, never below the reserve, auctions only.
  const img = await upload(seller.token)
  const bad = await call('/api/lots', { method: 'POST', token: seller.token, json: { title: 'E2E too low', listing_type: 'auction', starting_bid: 1000, buy_now_cents: 1299, image_keys: img, category: 'home' } })
  eq(bad.status, 400); match(bad.data.error, /30% above the starting bid/)
  const low = await call('/api/lots', { method: 'POST', token: seller.token, json: { title: 'E2E under reserve', listing_type: 'auction', starting_bid: 1000, reserve_price: 3000, buy_now_cents: 2000, image_keys: img, category: 'home' } })
  eq(low.status, 400); match(low.data.error, /reserve/)

  // No reserve: on offer until the first bid.
  const first = await auction({ buy_now_cents: 1300 })
  let lot = await getLot(first, buyer.token)
  eq(lot.buy_now_cents, 1300); eq(lot.buy_now_available, true)
  const bid = await call('/api/bids', { method: 'POST', token: bidder.token, json: { lot_id: first, amount: '10.00' } })
  ok(bid.ok, 'first bid placed')
  lot = await getLot(first, buyer.token)
  eq(lot.buy_now_available, false); eq(lot.buy_now_cents, null, 'hidden once bidding has started')
  const late = await call(`/api/lots/${first}/buy-it-now`, { method: 'POST', token: buyer.token, json: {} })
  eq(late.status, 409); eq(late.data.code, 'bid_first')
  eq((await getLot(first, seller.token)).buy_now_cents, 1300, 'the seller still sees the price they set')

  // Reserve: bids under the reserve do not remove it. Buying ends the auction and creates the order.
  const second = await auction({ buy_now_cents: 5000, reserve_price: 3000 })
  ok((await call('/api/bids', { method: 'POST', token: bidder.token, json: { lot_id: second, amount: '15.00' } })).ok, 'bid under the reserve')
  lot = await getLot(second, buyer.token)
  eq(lot.buy_now_available, true, 'still on offer while the reserve is unmet')
  const own = await call(`/api/lots/${second}/buy-it-now`, { method: 'POST', token: seller.token, json: {} })
  eq(own.status, 400, 'a seller can not buy their own auction')

  const bp = await t.page(buyer)
  await goto(bp, t.base, '/item/' + second)
  const btn = bp.getByRole('button', { name: /Buy It Now · \$50\.00/ })
  await btn.waitFor({ state: 'visible', timeout: 20000 })
  const sh = shots()
  if (sh) await bp.locator('.bin-panel').screenshot({ path: sh + '/buy-it-now-panel.png' })
  await btn.click()
  await bp.getByText('Buy this for $50.00?').waitFor({ state: 'visible' })
  if (sh) await bp.locator('.bin-panel').screenshot({ path: sh + '/buy-it-now-confirm.png' })
  await bp.getByRole('button', { name: 'Yes, buy it now' }).click()
  const ord = await until(() => orders(buyer), (o) => o.some((x) => x.status === 'awaiting_checkout'), { what: 'order from Buy It Now' })
  const mine = ord.find((o) => o.status === 'awaiting_checkout')
  eq(mine.source, 'auction_bin'); eq(mine.amount ?? mine.item_price, 5000)
  lot = await getLot(second, buyer.token)
  eq(lot.status, 'sold')

  // The late bid is refused, the bidder is told the auction ended early, the seller sees a sale.
  const after = await call('/api/bids', { method: 'POST', token: bidder.token, json: { lot_id: second, amount: '60.00' } })
  eq(after.status, 400)
  const notes = JSON.stringify((await call('/api/notifications', { token: bidder.token })).data)
  match(notes, /Auction ended early/)
  match(JSON.stringify((await call('/api/notifications', { token: seller.token })).data), /Buy It Now for \$50\.00/)
  // Only one order exists for the lot, and it can not be bought twice.
  const again = await call(`/api/lots/${second}/buy-it-now`, { method: 'POST', token: bidder.token, json: {} })
  eq(again.status, 409)
})

test('offer thresholds: auto-accept, polite auto-decline, counters, bundles and privacy', {}, async (t) => {
  const seller = await t.user('rlseller'), buyer = await t.user('rlbuyer')
  const tag = `${t.run}${t.project[0]}${t.attempt}`

  // Validation: decline < accept <= price.
  const img = await upload(seller.token)
  const mkBad = (extra) => call('/api/lots', { method: 'POST', token: seller.token, json: { title: 'E2E bad rules', listing_type: 'fixed', starting_bid: 10000, image_keys: img, category: 'home', ...extra } })
  match((await mkBad({ auto_accept_cents: 5000, auto_decline_cents: 5000 })).data.error, /lower than auto-accept/)
  match((await mkBad({ auto_accept_cents: 10001 })).data.error, /higher than your price/)
  match((await mkBad({ auto_decline_cents: 10000 })).data.error, /below your price/)

  const lotA = await createLot(seller, { title: `E2E Rules chair ${tag}`, starting_bid: 10000, auto_accept_cents: 8000, auto_decline_cents: 5000 })
  const pub = await getLot(lotA, buyer.token)
  ok(!('auto_accept_cents' in pub) && !('auto_decline_cents' in pub), 'thresholds are private')
  const own = await getLot(lotA, seller.token)
  eq(own.auto_accept_cents, 8000); eq(own.auto_decline_cents, 5000)
  const feed = await fresh(`/api/lots?seller_id=${seller.id}`)
  ok(!JSON.stringify(feed).includes('auto_accept'), 'not in lists either')

  // Below auto-decline: declined at once with a polite note that has no number in it.
  const low = await offer(buyer, { lot_id: lotA, amount: 40 })
  eq(low.status, 409); eq(low.data.status, 'auto_declined')
  ok(!/\d/.test(low.data.error), 'polite message reveals no number: ' + low.data.error)
  match(low.data.error, /^Thanks for your offer/)
  ok((await myOffers(seller)).some((o) => o.status === 'declined' && o.auto_action === 'declined'), 'recorded as an automatic decline')

  // In between: waits for the seller. The seller counters; the buyer counters below auto-decline (turned away, the counter stays
  // open) and then at auto-accept (accepted on the spot).
  const mid = await offer(buyer, { lot_id: lotA, amount: 60 })
  ok(mid.ok, 'an in-between offer waits for the seller'); eq(mid.data.status, 'offer sent')
  const ct = await respond(seller, mid.data.id, 'countered', 90)
  ok(ct.ok, 'seller counters')
  const turned = await respond(buyer, ct.data.id, 'countered', 40)
  eq(turned.status, 409); match(turned.data.error, /^Thanks for your offer/)
  eq((await myOffers(buyer)).find((o) => o.id === ct.data.id).status, 'pending', "the seller's counter stays open")
  const win = await respond(buyer, ct.data.id, 'countered', 80)
  ok(win.ok, 'counter at auto-accept: ' + JSON.stringify(win.data)); eq(win.data.status, 'accepted'); eq(win.data.auto_accepted, true)
  // Accepting only reserves the item for the buyer. No order, nothing sold, until the buyer presses Buy.
  ok(win.data.reserved && !win.data.order_id, 'an automatic accept reserves instead of selling')
  eq((await getLot(lotA, buyer.token)).status, 'active')
  const bw = await buyOffer(buyer, win.data.id)
  ok(bw.ok, 'buyer presses Buy: ' + JSON.stringify(bw.data))
  const oa = (await orders(buyer)).find((o) => o.id === bw.data.order_id)
  eq(oa.status, 'awaiting_checkout'); eq(oa.amount ?? oa.item_price, 8000)
  eq((await getLot(lotA, buyer.token)).status, 'sold')

  // A first offer at auto-accept is accepted immediately.
  const lotB = await createLot(seller, { title: `E2E Rules table ${tag}`, starting_bid: 10000, auto_accept_cents: 8000 })
  const quick = await offer(buyer, { lot_id: lotB, amount: 85 })
  ok(quick.ok, JSON.stringify(quick.data)); eq(quick.data.status, 'accepted'); eq(quick.data.auto_accepted, true)
  ok(quick.data.reserved && !quick.data.order_id, 'reserved, not sold')
  const bq = await buyOffer(buyer, quick.data.id)
  ok(bq.ok, JSON.stringify(bq.data))
  { const q = (await orders(buyer)).find((o) => o.id === bq.data.order_id); eq(q.amount ?? q.item_price, 8500) }
  ok((await myOffers(seller)).some((o) => o.id === quick.data.id && o.status === 'accepted' && o.auto_action === 'accepted'), 'marked automatic')

  // Editing the price must keep the rules valid.
  const lotC = await createLot(seller, { title: `E2E Rules desk ${tag}`, starting_bid: 10000, auto_accept_cents: 8000, auto_decline_cents: 3000 })
  const drop = await call('/api/lots/' + lotC, { method: 'PUT', token: seller.token, json: { starting_bid: 7000 } })
  eq(drop.status, 400); match(drop.data.error, /higher than your price/)
  const fix = await call('/api/lots/' + lotC, { method: 'PUT', token: seller.token, json: { starting_bid: 7000, auto_accept_cents: 6000 } })
  ok(fix.ok, JSON.stringify(fix.data))

  // Bundles: every item has an auto-accept (4000 each), so the bundle bar is the sum.
  const b1 = await createLot(seller, { title: `E2E Bundle one ${tag}`, starting_bid: 5000, auto_accept_cents: 4000, auto_decline_cents: 2000 })
  const b2 = await createLot(seller, { title: `E2E Bundle two ${tag}`, starting_bid: 5000, auto_accept_cents: 4000, auto_decline_cents: 2000 })
  const lowB = await offer(buyer, { lot_ids: [b1, b2], seller_id: seller.id, amount: 30 })
  eq(lowB.status, 409); eq(lowB.data.status, 'auto_declined')
  const winB = await offer(buyer, { lot_ids: [b1, b2], seller_id: seller.id, amount: 80 })
  ok(winB.ok, JSON.stringify(winB.data)); eq(winB.data.auto_accepted, true)
  const bb = await buyOffer(buyer, winB.data.id)
  ok(bb.ok, JSON.stringify(bb.data))
  const ob = (await orders(buyer)).find((o) => o.id === bb.data.order_id)
  eq(ob.amount ?? ob.item_price, 8000); eq(ob.item_count, 2)
})

test('offer automation fields and Buy It Now field in the listing form', { projects: ['desktop'] }, async (t) => {
  const seller = await t.user('formseller')
  const sp = await t.page(seller)
  await goto(sp, t.base, '/')
  await sp.locator('.btn-sell, .tabbar .tab-item:has-text("Sell")').first().click({ timeout: 20000 })
  await sp.getByRole('button', { name: 'Fixed price' }).click()
  const price = sp.getByLabel('Price', { exact: true })
  await price.waitFor({ state: 'visible', timeout: 20000 })
  await price.fill('100')
  const acc = sp.getByLabel('Auto-accept offers at or above')
  await acc.scrollIntoViewIfNeeded()
  await acc.fill('80')
  await sp.getByLabel('Auto-decline offers below').fill('90')
  await sp.getByText('Must be lower than auto-accept.').waitFor({ state: 'visible' })
  await sp.getByLabel('Auto-decline offers below').fill('50')
  await sp.getByText(/never sees this number/).waitFor({ state: 'visible' })
  const sh = shots()
  if (sh) await sp.locator('fieldset.offer-rules').screenshot({ path: sh + '/offer-automation-form.png' })
  // Auctions get a Buy It Now field with the 30% rule.
  await sp.getByRole('dialog', { name: 'Create listing' }).getByRole('button', { name: 'Auction', exact: true }).click()
  await sp.getByLabel('Starting bid', { exact: true }).fill('10')
  const bin = sp.getByLabel('Buy It Now price (optional)')
  await bin.scrollIntoViewIfNeeded()
  await bin.fill('12')
  await sp.getByText(/Must be at least \$13\.00/).waitFor({ state: 'visible' })
  await bin.fill('13')
  await sp.getByText(/disappears after the first bid/).waitFor({ state: 'visible' })
  if (sh) await sp.locator('.bin-field').screenshot({ path: sh + '/buy-it-now-field.png' })
})

test('cancellation rate on the shop profile: seller-fault only, from 5 orders', {}, async (t) => {
  const seller = await t.user('crseller'), buyer = await t.user('crbuyer')
  const tag = `${t.run}${t.project[0]}${t.attempt}`
  const rate = () => fresh('/api/sellers/' + seller.id).then((d) => d.seller.cancellation)
  const ids = []
  for (let i = 0; i < 4; i++) ids.push(await buyNow(buyer, await createLot(seller, { title: `E2E Rate item ${i} ${tag}`, starting_bid: 1500 })))
  let c = await rate()
  eq(c.show, false, 'hidden under 5 orders'); eq(c.orders, 4)
  ids.push(await buyNow(buyer, await createLot(seller, { title: `E2E Rate item 4 ${tag}`, starting_bid: 1500 })))
  c = await rate()
  eq(c.show, true); eq(c.percent, 0)
  // A cancel the buyer asked for is not the seller's fault; a plain seller cancel is.
  eq((await orderAction(seller, ids[0], 'cancel', { reason: 'buyer_requested' })).status, 200)
  eq((await rate()).cancels, 0)
  eq((await orderAction(seller, ids[1], 'cancel', { reason: 'out_of_stock' })).status, 200)
  c = await rate()
  eq(c.cancels, 1); eq(c.percent, 20); match(c.label, /^20% \(1 of 5 orders, last 90 days\)$/)

  const bp = await t.page(buyer)
  await goto(bp, t.base, '/seller/' + seller.id)
  await waitBody(bp, /Cancellation rate 20% \(1 of 5 orders, last 90 days\)/)
  const sh = shots()
  if (sh) await bp.locator('.shop-profile').screenshot({ path: sh + '/shop-cancellation-rate.png' })
})
