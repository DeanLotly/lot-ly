import { test } from '../lib/harness.mjs'
import { createLot, buyNow, call, getLot } from '../lib/api.mjs'
import { goto, ok, eq, waitBody, bodyText, match, until } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Authenticated and public GETs are reused briefly, so every read asks for a fresh copy.
let bust = 0
const fresh = (u, token) => call(u + (u.includes('?') ? '&' : '?') + 'fresh=1&_=' + (++bust), { token }).then((r) => r.data)
const shots = () => { const d = process.env.F40_SHOTS; if (d) mkdirSync(d, { recursive: true }); return d }
const offer = (u, body) => call('/api/offers', { method: 'POST', token: u.token, json: body })
const buyOffer = (u, offer_id) => call('/api/offers/buy', { method: 'POST', token: u.token, json: { offer_id } })
const respond = (u, offer_id, action, amount) => call('/api/offers/respond', { method: 'POST', token: u.token, json: { offer_id, action, ...(amount ? { amount } : {}) } })
const notes = (u) => call('/api/notifications', { token: u.token }).then((r) => (r.data.notifications || r.data.items || []))
const count = (list, type) => list.filter((n) => n.type === type).length
const watch = (u, id) => call('/api/favorites', { method: 'POST', token: u.token, json: { lot_id: id } })

test('Buy It Now ends an auction: watchers are told once, bidders keep their own notice', { quick: true }, async (t) => {
  const seller = await t.user('wnseller'), buyer = await t.user('wnbuyer'), bidder = await t.user('wnbidder'), watcher = await t.user('wnwatcher')
  const tag = `${t.run} ${t.project}${t.attempt}`
  const id = await createLot(seller, { title: `E2E Watched lamp ${tag}`, listing_type: 'auction', starting_bid: 1000, duration_hours: 24, buy_now_cents: 5000, reserve_price: 3000 })
  ok((await watch(watcher, id)).ok, 'watcher favorites the auction')
  ok((await watch(bidder, id)).ok, 'the bidder watches it too')
  ok((await watch(buyer, id)).ok, 'the buyer watched it before buying')
  ok((await call('/api/bids', { method: 'POST', token: bidder.token, json: { lot_id: id, amount: '15.00' } })).ok, 'bid under the reserve keeps Buy It Now on offer')
  const bin = await call(`/api/lots/${id}/buy-it-now`, { method: 'POST', token: buyer.token, json: {} })
  ok(bin.ok, 'bought: ' + JSON.stringify(bin.data))

  const w = await until(() => notes(watcher), (l) => count(l, 'watched_auction_ended') > 0, { what: 'watcher notice' })
  eq(count(w, 'watched_auction_ended'), 1, 'one notice for the watcher')
  match(JSON.stringify(w), /A watched auction ended early/)
  match(JSON.stringify(w.find((n) => n.type === 'watched_auction_ended')), /Buy It Now for \$50\.00/)
  const b = await notes(bidder)
  eq(count(b, 'auction_lost'), 1, 'the bidder gets the ordinary ended-early notice')
  eq(count(b, 'watched_auction_ended'), 0, 'and no second one for watching')
  eq(count(await notes(buyer), 'watched_auction_ended'), 0, 'the buyer is not told about their own purchase')
  eq(count(await notes(seller), 'watched_auction_ended'), 0, 'neither is the seller')
  eq((await getLot(id, buyer.token)).status, 'sold')
})

test('seller insights: sold-price chart, price above market nudge, lower-to, sales by source', {}, async (t) => {
  const seller = await t.user('insseller'), comps = await t.user('inscomps'), buyer = await t.user('insbuyer'), watcher = await t.user('inswatcher')
  const word = 'zins' + t.run.replace(/[^a-z0-9]+/g, '').slice(0, 6) + t.project[0] + t.attempt
  const brand = 'Zinsbrand' + word // unique per project and attempt, so the desktop and mobile runs never share comparables
  const title = `${word} ${word}x kettle`
  const mk = (who, price, extra = {}) => createLot(who, { title, brand, starting_bid: price, ...extra })

  // Five similar items sold (by someone else), so the market range is known: roughly $24 to $28.
  for (const p of [2000, 2400, 2600, 3000, 2800]) await buyNow(buyer, await mk(comps, p))

  // API: the owner's lot is priced at $90, far above that.
  const high = await mk(seller, 9000)
  ok((await watch(watcher, high)).ok, 'a watcher on the overpriced listing')
  const sim = await fresh(`/api/lots/${high}/sold-similar`)
  eq(sim.trend.length, 5, 'five sold prices to chart')
  ok(sim.trend.every((p, i, a) => !i || a[i - 1].t <= p.t), 'oldest first')
  eq(sim.market.source, 'sold')
  ok(sim.nudge && sim.nudge.price === 9000 && sim.nudge.suggested === sim.market.high && sim.nudge.suggested < 9000, 'nudge: ' + JSON.stringify(sim.nudge))
  const mine = await fresh('/api/me/price-nudges', seller.token)
  ok(mine.nudges.some((n) => n.id === high && n.suggested === sim.nudge.suggested), 'listed on the dashboard feed')
  eq((await fresh('/api/me/price-nudges', buyer.token)).nudges.length, 0, "nobody else sees my nudges")
  eq((await call('/api/me/price-nudges')).status, 401)
  const fair = await mk(seller, 2800)
  eq((await fresh(`/api/lots/${fair}/sold-similar`)).nudge, null, 'a fairly priced listing is left alone')

  // UI: the owner's item page shows the nudge and the chart, with a table for screen readers.
  const sp = await t.page(seller)
  const sh = shots()
  await goto(sp, t.base, '/item/' + high)
  const region = sp.getByRole('region', { name: /^Price above market/ })
  await region.waitFor({ state: 'visible', timeout: 25000 })
  match(await region.innerText(), /Yours is \$90.*above the typical/)
  const chart = sp.locator('figure.sold-chart')
  await chart.waitFor({ state: 'visible', timeout: 20000 })
  match(await chart.innerText(), /5 similar items sold between/)
  eq(await chart.locator('svg').getAttribute('aria-hidden'), 'true')
  eq(await chart.locator('table tbody tr').count(), 5, 'the table has every sale')
  ok(await chart.locator('table.sr-only').count() === 1, 'the table is there for screen readers even when hidden')
  const toggle = chart.getByRole('button', { name: 'Show as table' })
  eq(await toggle.getAttribute('aria-pressed'), 'false')
  await toggle.click()
  await chart.locator('table:not(.sr-only)').waitFor({ state: 'visible' })
  eq(await chart.getByRole('button', { name: 'Hide table' }).getAttribute('aria-pressed'), 'true')
  await chart.getByRole('button', { name: 'Hide table' }).click()
  await region.scrollIntoViewIfNeeded()
  if (sh) await sp.locator('.owner-market').screenshot({ path: sh + `/owner-market-${t.project}.png` })

  // One click lowers the price through the ordinary price-drop flow, and the watcher is told.
  const lowerBtn = region.getByRole('button', { name: /^Lower to \$/ })
  const lowerText = await lowerBtn.innerText()
  await lowerBtn.click()
  const dollars = sim.nudge.suggested / 100
  await until(() => getLot(high, seller.token), (l) => l.current_bid === sim.nudge.suggested, { what: 'price lowered to ' + lowerText })
  const lot = await getLot(high, seller.token)
  eq(lot.current_bid, sim.nudge.suggested); ok(lot.price_dropped_at, 'recorded as a price drop'); eq(lot.previous_price, 9000)
  const wn = await until(() => notes(watcher), (l) => count(l, 'price_drop') > 0, { what: 'price_drop for the watcher' })
  match(JSON.stringify(wn.find((n) => n.type === 'price_drop')), new RegExp('\\$90\\.00 to \\$' + dollars.toFixed(2).replace('.', '\\.')))
  await region.waitFor({ state: 'detached', timeout: 20000 })
  eq((await fresh(`/api/lots/${high}/sold-similar`)).nudge, null, 'nudge is gone once the price is in range')

  // Listing form: the suggestion box now carries the sold-price chart too.
  await goto(sp, t.base, '/')
  await sp.locator('.btn-sell, .tabbar .tab-item:has-text("Sell")').first().click({ timeout: 20000 })
  await sp.getByLabel('Category').selectOption('home')
  await sp.getByLabel('Condition').selectOption('good')
  await sp.getByPlaceholder('Brand').fill(brand)
  await sp.getByPlaceholder('Title').fill(title)
  await sp.getByRole('button', { name: 'Fixed price' }).click()
  const box = sp.getByRole('region', { name: 'Price suggestion' })
  await box.getByText(/Similar items go for/).waitFor({ state: 'visible', timeout: 20000 })
  const formChart = box.locator('figure.sold-chart')
  await formChart.waitFor({ state: 'visible', timeout: 20000 })
  match(await formChart.innerText(), /5 similar items sold between/)
  eq(await formChart.locator('table tbody tr').count(), 5)
  await box.scrollIntoViewIfNeeded()
  if (sh) {
    const form = sp.locator('form, [role=dialog], .modal').filter({ has: box }).last()
    await (await form.count() ? form : box).screenshot({ path: sh + `/listing-form-chart-${t.project}.png` })
  }
  await sp.keyboard.press('Escape')

  // Sales by source: one of each kind the seller can have made.
  const over = await mk(seller, 9500)
  const sellerNudges = await fresh('/api/me/price-nudges', seller.token)
  ok(sellerNudges.nudges.some((n) => n.id === over), 'a second overpriced listing for the dashboard')
  const lotBuy = await createLot(seller, { title: `E2E source buy ${t.run}`, starting_bid: 1500 })
  await buyNow(buyer, lotBuy)
  const auction = await createLot(seller, { title: `E2E source bin ${t.run}`, listing_type: 'auction', starting_bid: 1000, duration_hours: 24, buy_now_cents: 4000 })
  ok((await call(`/api/lots/${auction}/buy-it-now`, { method: 'POST', token: buyer.token, json: {} })).ok, 'Buy It Now sale')
  const lotOffer = await createLot(seller, { title: `E2E source offer ${t.run}`, starting_bid: 6000 })
  const o1 = await offer(buyer, { lot_id: lotOffer, amount: 50 })
  ok(o1.ok, JSON.stringify(o1.data))
  ok((await respond(seller, o1.data.id, 'accepted')).ok, 'seller accepts the offer')
  ok((await buyOffer(buyer, o1.data.id)).ok, 'buyer presses Buy')
  const lotAuto = await createLot(seller, { title: `E2E source auto ${t.run}`, starting_bid: 8000, auto_accept_cents: 7000 })
  const o2 = await offer(buyer, { lot_id: lotAuto, amount: 72 })
  ok(o2.ok && o2.data.auto_accepted, 'auto-accepted: ' + JSON.stringify(o2.data))
  ok((await buyOffer(buyer, o2.data.id)).ok, 'buyer presses Buy on the auto-accepted offer')
  const b1 = await createLot(seller, { title: `E2E source bundle one ${t.run}`, starting_bid: 5000, auto_accept_cents: 4000 })
  const b2 = await createLot(seller, { title: `E2E source bundle two ${t.run}`, starting_bid: 5000, auto_accept_cents: 4000 })
  const ob = await offer(buyer, { lot_ids: [b1, b2], seller_id: seller.id, amount: 80 })
  ok(ob.ok && ob.data.auto_accepted, 'bundle auto-accepted: ' + JSON.stringify(ob.data))
  ok((await buyOffer(buyer, ob.data.id)).ok, 'buyer presses Buy on the bundle')

  const sb = await fresh('/api/me/sales-breakdown?days=30', seller.token)
  const by = Object.fromEntries(sb.rows.map((r) => [r.key, r]))
  eq(sb.rows.map((r) => r.key).join(), 'buy_now,buy_it_now,auction,offer,auto_offer,bundle')
  eq(by.buy_now.count, 1); eq(by.buy_now.total, 1500)
  eq(by.buy_it_now.count, 1); eq(by.buy_it_now.total, 4000)
  eq(by.auction.count, 0)
  eq(by.offer.count, 1); eq(by.offer.total, 5000)
  eq(by.auto_offer.count, 1); eq(by.auto_offer.total, 7200)
  eq(by.bundle.count, 1); eq(by.bundle.total, 8000)
  eq(sb.count, 5); eq(sb.total, 1500 + 4000 + 5000 + 7200 + 8000)
  eq((await fresh('/api/me/sales-breakdown?days=7', seller.token)).count, 5)
  eq((await fresh('/api/me/sales-breakdown?days=bogus', seller.token)).days, 30, 'unknown ranges fall back to 30 days')
  eq((await fresh('/api/me/sales-breakdown', buyer.token)).count, 0, "a buyer's purchases are not their sales")
  eq((await call('/api/me/sales-breakdown')).status, 401)

  // UI: the dashboard shows the breakdown (with a range) and the remaining nudge.
  await goto(sp, t.base, '/account/dashboard')
  const card = sp.locator('section.sales-breakdown')
  await card.waitFor({ state: 'visible', timeout: 25000 })
  await card.locator('tr[data-source="bundle"]').waitFor({ state: 'visible' })
  const row = (k) => card.locator(`tr[data-source="${k}"]`)
  match(await row('buy_now').innerText(), /Buy now\s+1\s+\$15\.00/)
  match(await row('buy_it_now').innerText(), /Buy It Now \(auction\)\s+1\s+\$40\.00/)
  match(await row('auto_offer').innerText(), /Auto-accepted offer\s+1\s+\$72\.00/)
  match(await row('bundle').innerText(), /Bundle\s+1\s+\$80\.00/)
  match(await card.locator('tfoot').innerText(), /All sales\s+5\s+\$257\.00/)
  eq(await card.getByRole('button', { name: '30 days' }).getAttribute('aria-pressed'), 'true')
  await card.getByRole('button', { name: '7 days' }).click()
  await card.locator('button[aria-pressed="true"]', { hasText: '7 days' }).waitFor({ state: 'visible' })
  match(await card.locator('caption').innerText(), /7 days/)
  match(await card.locator('tfoot').innerText(), /All sales\s+5/)
  const nudgeCard = sp.locator('section[aria-labelledby="price-nudges-h"]')
  // The comparable pools are reused for up to 30 s inside each worker instance (and there are several), so a pool read
  // that happened just before this run's sales can lag; reload until it catches up.
  for (let i = 0; ; i++) {
    if (await nudgeCard.waitFor({ state: 'visible', timeout: i ? 12000 : 8000 }).then(() => true, () => false)) break
    if (i >= 4) throw new Error('price nudge never appeared on the dashboard')
    await sp.waitForTimeout(8000)
    await goto(sp, t.base, '/account/dashboard')
  }
  await nudgeCard.getByRole('region', { name: new RegExp('^Price above market: ' + word) }).waitFor({ state: 'visible' })
  await card.evaluate((e) => e.scrollIntoView({ block: 'center' }))
  if (sh) await sp.locator('.sales-breakdown').screenshot({ path: sh + `/sales-breakdown-${t.project}.png` })
  await nudgeCard.evaluate((e) => e.scrollIntoView({ block: 'center' })) // clear of the mobile tab bar
  if (sh) await nudgeCard.screenshot({ path: sh + `/dashboard-nudge-${t.project}.png` })
  await nudgeCard.getByRole('button', { name: /^Lower to \$/ }).click()
  await nudgeCard.waitFor({ state: 'detached', timeout: 20000 })
  const after = await getLot(over, seller.token)
  ok(after.current_bid < 9500 && after.previous_price === 9500, 'lowered from the dashboard: ' + after.current_bid)
  const text = await bodyText(sp)
  ok(!/Price above market/.test(text), 'the dashboard nudge is gone')
  await waitBody(sp, /Sales by source/)
})
