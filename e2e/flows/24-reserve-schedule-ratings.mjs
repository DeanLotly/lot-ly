import { test } from '../lib/harness.mjs'
import { createLot, call, getLot, upload, buyNow, orders, orderAction } from '../lib/api.mjs'
import { goto, ok, eq, match, until, waitBody } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Feature 42: detailed seller ratings, reserve for a buyer, scheduled listings, and fresh=1 on cached lists.
let bust = 0
const fresh = (u, token) => call(u + (u.includes('?') ? '&' : '?') + 'fresh=1&_=' + (++bust), { token })
const shots = () => { const d = process.env.F42_SHOTS; if (d) mkdirSync(d, { recursive: true }); return d }
const notes = (u) => call('/api/notifications?fresh=1&_=' + (++bust), { token: u.token }).then((r) => (r.data.notifications || r.data.items || []))
const say = (from, lotId, toId, body) => call(`/api/conversations/${encodeURIComponent(lotId + '.' + toId)}/messages`, { method: 'POST', token: from.token, json: { body } })
const word = (t, p) => p + t.run.replace(/[^a-z0-9]+/g, '').slice(0, 6) + t.project[0] + t.attempt
const TRACK = '9400111899223197428490'
const finishOrder = async (seller, buyer, lotId) => {
  const oid = await buyNow(buyer, lotId)
  await orderAction(seller, oid, 'ship', { carrier: 'USPS', tracking_number: TRACK })
  await orderAction(buyer, oid, 'deliver')
  const c = await orderAction(buyer, oid, 'confirm')
  ok(c.ok, 'confirm: ' + JSON.stringify(c.data).slice(0, 120))
  return oid
}

test('ratings: optional sub-ratings, averages appear at 3 ratings on the shop and seller card, bad values refused', { timeout: 240000 }, async (t) => {
  const seller = await t.user('rtseller'), b1 = await t.user('rtbuyer1'), b2 = await t.user('rtbuyer2'), b3 = await t.user('rtbuyer3')
  const tag = `${t.run} ${t.project}${t.attempt}`
  const lots = []
  for (let i = 0; i < 3; i++) lots.push(await createLot(seller, { title: `E2E Rated lamp ${i} ${tag}`, starting_bid: 700 }))
  const oids = []
  oids.push(await finishOrder(seller, b1, lots[0])); oids.push(await finishOrder(seller, b2, lots[1])); oids.push(await finishOrder(seller, b3, lots[2]))
  // Out-of-range sub-rating is refused; plain reviews still work.
  const bad = await call('/api/reviews', { method: 'POST', token: b1.token, json: { order_id: oids[0], rating: 5, sub_ratings: { item: 9 } } })
  eq(bad.status, 400); match(bad.data.error, /1 to 5/i)
  const r1 = await call('/api/reviews', { method: 'POST', token: b1.token, json: { order_id: oids[0], rating: 5, body: 'Great. E2E', sub_ratings: { item: 5, shipping: 4, comms: 5 } } })
  ok(r1.ok, 'review 1: ' + JSON.stringify(r1.data).slice(0, 140))
  const r2 = await call('/api/reviews', { method: 'POST', token: b2.token, json: { order_id: oids[1], rating: 4, sub_ratings: { item: 4, shipping: 4 } } })
  ok(r2.ok, 'review 2: ' + JSON.stringify(r2.data).slice(0, 140))
  // Two sub-ratings is not enough to show an average.
  let shop = (await fresh('/api/sellers/' + seller.id, b1.token)).data
  eq(shop.seller.rating_count, 2); eq((shop.seller.sub_ratings || []).length, 0, 'hidden below 3')
  // The third buyer rates in the UI: only two of the three details.
  const bp = await t.page(b3)
  const sh = shots()
  await goto(bp, t.base, '/account/orders')
  await bp.getByText('☆', { exact: true }).nth(4).click({ timeout: 25000 })
  const group = bp.getByRole('radiogroup', { name: 'Item as described' })
  await group.waitFor({ state: 'visible', timeout: 20000 })
  await group.getByRole('radio', { name: 'Item as described: 3 of 5' }).click()
  await bp.getByRole('radiogroup', { name: 'Shipping speed' }).getByRole('radio', { name: 'Shipping speed: 5 of 5' }).click()
  await bp.locator('.sub-rating-inputs').evaluate((e) => e.scrollIntoView({ block: 'center' }))
  if (sh) await bp.locator('.sub-rating-inputs').screenshot({ path: sh + `/sub-rating-form-${t.project}.png` })
  await bp.getByRole('button', { name: 'Submit review' }).click()
  await waitBody(bp, /You rated/)
  const mine = (await orders(b3)).find((o) => o.id === oids[2])
  eq(mine.my_review.rating, 5); eq(mine.my_review.rating_item, 3); eq(mine.my_review.rating_shipping, 5); eq(mine.my_review.rating_comms, null)
  // Now item (5,4,3 = 4.0) and shipping (4,4,5 = 4.3) have three ratings; communication has one and stays hidden.
  shop = (await fresh('/api/sellers/' + seller.id, b1.token)).data
  const byKey = Object.fromEntries((shop.seller.sub_ratings || []).map((s) => [s.key, s]))
  eq(byKey.item && byKey.item.avg, 4); eq(byKey.item.count, 3)
  eq(byKey.shipping && byKey.shipping.avg, 4.3); eq(byKey.shipping.count, 3)
  ok(!byKey.comms, 'communication has only one rating, so it is not shown')
  const lot = (await fresh('/api/lots/' + lots[0], b1.token)).data.lot
  eq((lot.seller_sub_ratings || []).length, 2, 'seller card data on the item page')
  // UI: shop profile and the seller card on an item page.
  const bp2 = await t.page(b1)
  await goto(bp2, t.base, '/shop/' + seller.username)
  const bars = bp2.locator('.sub-rating-bars').first()
  await bars.waitFor({ state: 'visible', timeout: 25000 })
  const txt = await bars.innerText()
  match(txt, /Item as described\s+4\.0\s+\(3\)/); match(txt, /Shipping speed\s+4\.3\s+\(3\)/); ok(!/Communication/.test(txt))
  if (sh) await bars.evaluate((e) => e.scrollIntoView({ block: 'center' })).then(() => bp2.locator('.shop-meta').first().evaluate((e) => e.parentElement.scrollIntoView({ block: 'start' }))).then(() => bp2.screenshot({ path: sh + `/shop-sub-ratings-${t.project}.png` }))
  await goto(bp2, t.base, '/item/' + lots[0])
  await bp2.locator('.sub-rating-bars').first().waitFor({ state: 'visible', timeout: 25000 })
})

test('reserve: thread control, others see Reserved and cannot buy, the held buyer can, release, variants hold one option', { quick: true, quickMobile: true, timeout: 240000 }, async (t) => {
  const seller = await t.user('rvseller'), x = await t.user('rvbuyerx'), y = await t.user('rvbuyery')
  const w = word(t, 'rsvz')
  const a = await createLot(seller, { title: `E2E ${w} single vase`, starting_bid: 3000 })
  // The seller can only reserve for someone who has talked to them.
  const cold = await call(`/api/lots/${a}/reserve`, { method: 'POST', token: seller.token, json: { buyer_id: x.id, hours: 24 } })
  eq(cold.status, 400); match(cold.data.error, /messaged you|made an offer/)
  const strangerTry = await call(`/api/lots/${a}/reserve`, { method: 'POST', token: y.token, json: { buyer_id: x.id, hours: 24 } })
  eq(strangerTry.status, 403)
  ok((await say(x, a, seller.id, 'Hi! I would like this vase, can you hold it until tomorrow?')).ok, 'x messages the seller')
  // Seller reserves from the thread in the UI, for 48 hours.
  const sp = await t.page(seller)
  const sh = shots()
  await goto(sp, t.base, '/account/messages/' + encodeURIComponent(a + '.' + x.id))
  await sp.getByRole('button', { name: 'Reserve', exact: true }).click({ timeout: 25000 })
  const panel = sp.locator('.reserve-panel')
  await panel.waitFor({ state: 'visible', timeout: 20000 })
  await panel.getByLabel('For').selectOption('48')
  if (sh) await sp.screenshot({ path: sh + `/reserve-thread-${t.project}.png` })
  await panel.getByRole('button', { name: 'Reserve', exact: true }).click()
  await panel.getByText(/Reserved for .* until/).first().waitFor({ timeout: 20000 })
  await waitBody(sp, /Reserved for E2E rvbuyerx for 48 hours/)
  // The held buyer is told; the hold is 48 hours long.
  const n = await until(() => notes(x), (l) => l.some((q) => q.type === 'item_reserved'), { what: 'item_reserved notification' })
  match(n.find((q) => q.type === 'item_reserved').body, /48 hours/)
  const mineView = (await fresh('/api/lots/' + a, x.token)).data.lot
  ok(mineView.reservation && mineView.reservation.mine, 'x sees their reservation'); eq(mineView.reserved, false)
  const span = mineView.reservation.mine.expires_at - mineView.reservation.mine.created_at
  ok(Math.abs(span - 48 * 3600) < 5, '48 hour hold')
  // Everyone else sees Reserved and cannot buy, offer or bundle.
  const otherView = (await fresh('/api/lots/' + a, y.token)).data.lot
  eq(otherView.reserved, true); ok(!otherView.reservation.reservations, 'holders are private')
  const buyTry = await call('/api/purchase', { method: 'POST', token: y.token, json: { lot_id: a, address: { name: 'Y', line1: '1 A St', city: 'Portland', state: 'OR', zip: '97201', country: 'US' } } })
  eq(buyTry.status, 409); eq(buyTry.data.code, 'reserved')
  const offTry = await call('/api/offers', { method: 'POST', token: y.token, json: { lot_id: a, amount: 20 } })
  eq(offTry.status, 409); eq(offTry.data.code, 'reserved')
  const list = (await fresh('/api/lots?q=' + encodeURIComponent(w), y.token)).data.lots || []
  ok(list.find((l) => l.id === a && l.reserved === true), 'listing stays in search, marked reserved')
  const yp = await t.page(y)
  await goto(yp, t.base, '/item/' + a)
  await yp.locator('.reserved-note').waitFor({ state: 'visible', timeout: 25000 })
  eq(await yp.getByRole('button', { name: 'Buy', exact: true }).count(), 0, 'no Buy button for others')
  eq(await yp.getByRole('button', { name: 'Make an offer', exact: true }).count(), 0, 'no Make an offer button for others')
  if (sh) await yp.screenshot({ path: sh + `/reserved-for-others-${t.project}.png` })
  // The held buyer sees the banner and can buy.
  const xp = await t.page(x)
  await goto(xp, t.base, '/item/' + a)
  await xp.locator('.reserved-mine').waitFor({ state: 'visible', timeout: 25000 })
  match(await xp.locator('.reserved-mine').innerText(), /Reserved for you until/)
  eq(await xp.getByRole('button', { name: 'Buy', exact: true }).count(), 1)
  if (sh) await xp.screenshot({ path: sh + `/reserved-for-you-${t.project}.png` })
  const oid = await buyNow(x, a)
  ok(oid, 'x bought the held item')
  eq((await getLot(a, seller.token)).status, 'sold')
  eq((((await fresh('/api/lots/' + a, seller.token)).data.lot.reservation || {}).reservations || []).length, 0, 'the hold completed')

  // Seller releases early from the item page; the other buyer can buy again.
  const c = await createLot(seller, { title: `E2E ${w} single bowl`, starting_bid: 1500 })
  await say(y, c, seller.id, 'Is the bowl still available?')
  const rv = await call(`/api/lots/${c}/reserve`, { method: 'POST', token: seller.token, json: { buyer_id: y.id, hours: 24 } })
  eq(rv.status, 201)
  await say(x, c, seller.id, 'I like the bowl too')
  const dup = await call(`/api/lots/${c}/reserve`, { method: 'POST', token: seller.token, json: { buyer_id: x.id, hours: 24 } })
  eq(dup.status, 409, 'a second buyer cannot be given the same single item: ' + JSON.stringify(dup.data).slice(0, 120))
  await goto(sp, t.base, '/item/' + c)
  const owner = sp.locator('.owner-reservations')
  await owner.waitFor({ state: 'visible', timeout: 25000 })
  match(await owner.innerText(), /E2E rvbuyery/)
  await owner.getByRole('button', { name: 'Release' }).click()
  await owner.waitFor({ state: 'detached', timeout: 20000 })
  const rel = await until(() => notes(y), (l) => l.some((q) => q.type === 'reservation_released'), { what: 'reservation_released notification' })
  ok(rel.length > 0)
  ok(!((await fresh('/api/lots/' + c, x.token)).data.lot.reserved), 'available to everyone again')
  ok((await call('/api/purchase', { method: 'POST', token: x.token, json: { lot_id: c, address: { name: 'X', line1: '1 A St', city: 'Portland', state: 'OR', zip: '97201', country: 'US' } } })).ok, 'x buys after release')

  // Variations: reserve one option for X; Y can still buy the others, not the held one.
  const v = await createLot(seller, { title: `E2E ${w} tee`, starting_bid: 2000, category: 'clothing',
    variants: { dims: ['Size'], variants: [{ opt1: 'S', quantity: 1 }, { opt1: 'M', quantity: 2 }] } })
  const vl = (await fresh('/api/lots/' + v, seller.token)).data.lot
  const S = vl.variants.find((q) => q.opt1 === 'S'), M = vl.variants.find((q) => q.opt1 === 'M')
  await say(x, v, seller.id, 'Can you hold the S for me?')
  const noVar = await call(`/api/lots/${v}/reserve`, { method: 'POST', token: seller.token, json: { buyer_id: x.id, hours: 24 } })
  eq(noVar.status, 400); eq(noVar.data.code, 'variant_required')
  const rS = await call(`/api/lots/${v}/reserve`, { method: 'POST', token: seller.token, json: { buyer_id: x.id, hours: 24, variant_id: S.id } })
  eq(rS.status, 201); eq(rS.data.reservation.variant_label, 'Size: S')
  const yv = (await fresh('/api/lots/' + v, y.token)).data.lot
  eq(yv.reserved, false, 'other options are still on sale')
  eq(yv.variants.find((q) => q.opt1 === 'S').held, 1)
  await goto(yp, t.base, '/item/' + v)
  const sizes = yp.getByRole('radiogroup', { name: /^Size/ })
  await sizes.waitFor({ state: 'visible', timeout: 25000 })
  ok(await sizes.getByRole('radio', { name: /^S/ }).isDisabled(), 'S is held for someone else')
  match(await sizes.innerText(), /S/)
  ok(/reserved/i.test(await sizes.locator('.sr-only').first().textContent()), 'announced as reserved, not sold out')
  const buyS = await call('/api/purchase', { method: 'POST', token: y.token, json: { lot_id: v, variant_id: S.id, quantity: 1, address: { name: 'Y', line1: '1 A St', city: 'Portland', state: 'OR', zip: '97201', country: 'US' } } })
  eq(buyS.status, 409)
  const buyM = await call('/api/purchase', { method: 'POST', token: y.token, json: { lot_id: v, variant_id: M.id, quantity: 2, address: { name: 'Y', line1: '1 A St', city: 'Portland', state: 'OR', zip: '97201', country: 'US' } } })
  ok(buyM.ok, 'y buys the free option: ' + JSON.stringify(buyM.data).slice(0, 140))
  const buyHeld = await call('/api/purchase', { method: 'POST', token: x.token, json: { lot_id: v, variant_id: S.id, quantity: 1, address: { name: 'X', line1: '1 A St', city: 'Portland', state: 'OR', zip: '97201', country: 'US' } } })
  ok(buyHeld.ok, 'x buys the held option: ' + JSON.stringify(buyHeld.data).slice(0, 140))
  eq((await getLot(v, seller.token)).status, 'sold')
})

test('scheduled: hidden until go-live, owner sees Scheduled, reschedule, publish now, cron activates and alerts followers', { timeout: 420000 }, async (t) => {
  const seller = await t.user('scseller'), follower = await t.user('scfollower'), other = await t.user('scother')
  const w = word(t, 'schz')
  ok((await call('/api/follows', { method: 'POST', token: follower.token, json: { seller_id: seller.id } })).ok, 'follower follows')
  const inSecs = (s) => new Date(Date.now() + s * 1000).toISOString()
  const mk = (title, extra) => call('/api/lots', { method: 'POST', token: seller.token, json: { title, description: 'Scheduled by the e2e suite. A used item in good condition.', category: 'home', condition: 'good', listing_type: 'fixed', starting_bid: 2200, shipping_type: 'free', image_keys: extra.image, ...extra.body } })
  const image = await upload(seller.token)
  // Validation: a past time, and a local time with no zone.
  const past = await mk(`E2E ${w} past`, { image, body: { go_live_at: inSecs(-600) } })
  eq(past.status, 400); match(past.data.error, /couple of minutes|future|from now/i)
  const nozone = await mk(`E2E ${w} nozone`, { image, body: { go_live_local: '2030-01-02T10:00' } })
  eq(nozone.status, 400); match(nozone.data.error, /time zone/i)
  // Local wall-clock + zone is stored as the right UTC moment (Chicago in winter is UTC-6).
  const wall = await mk(`E2E ${w} wall`, { image, body: { go_live_local: '2027-01-15T09:30', timezone: 'America/Chicago' } })
  eq(wall.status, 200); eq(wall.data.status, 'scheduled')
  const wallLot = (await fresh('/api/lots/' + wall.data.id, seller.token)).data.lot
  eq(wallLot.scheduled_at, Date.parse('2027-01-15T15:30:00Z') / 1000, 'stored in UTC'); eq(wallLot.scheduled_tz, 'America/Chicago')
  // The real one: goes live about two and a half minutes from now.
  const word2 = w + 'live'
  const created = await mk(`E2E ${word2} lamp`, { image, body: { go_live_at: inSecs(140), timezone: 'America/Chicago' } })
  eq(created.status, 200); eq(created.data.status, 'scheduled')
  const id = created.data.id
  // Hidden: public detail 404, not in search or the shop, cannot be bought; the owner still sees it.
  eq((await fresh('/api/lots/' + id, other.token)).status, 404)
  eq((await call('/api/lots/' + id)).status, 404)
  ok(!((await fresh('/api/lots?q=' + encodeURIComponent(word2), other.token)).data.lots || []).some((l) => l.id === id), 'not in search')
  const shop = (await fresh('/api/sellers/' + seller.id, other.token)).data
  ok(!JSON.stringify(shop.lots || []).includes(id), 'not on the shop page')
  const tryBuy = await call('/api/purchase', { method: 'POST', token: other.token, json: { lot_id: id, address: { name: 'O', line1: '1 A St', city: 'Portland', state: 'OR', zip: '97201', country: 'US' } } })
  ok(tryBuy.status >= 400 && tryBuy.status < 500, 'cannot be bought: ' + tryBuy.status)
  eq((await fresh('/api/lots/' + id, seller.token)).data.lot.status, 'scheduled')
  ok(!(await notes(follower)).some((q) => q.type === 'followed_seller_listing' && String(q.link || '').includes(id)), 'no follower alert at creation')
  // My listings: Scheduled tab, label, edit shows the schedule field, move to drafts and back.
  const sp = await t.page(seller)
  const sh = shots()
  await goto(sp, t.base, '/account/listings')
  await sp.getByRole('button', { name: /^Scheduled \d/ }).click({ timeout: 25000 })
  const label = sp.locator(`[data-lot-id="${id}"] .scheduled-label`)
  await label.waitFor({ state: 'visible', timeout: 20000 })
  match(await label.innerText(), /Scheduled · goes live .*(CST|CDT|UTC|GMT)/)
  if (sh) await sp.screenshot({ path: sh + `/scheduled-listings-${t.project}.png` })
  await sp.locator(`[data-lot-id="${id}"]`).getByRole('button', { name: 'Edit' }).click()
  const field = sp.locator('input[name="go_live_local"]')
  await field.waitFor({ state: 'visible', timeout: 20000 })
  ok((await field.inputValue()).length >= 16, 'schedule field is filled in')
  if (sh) await sp.locator('.schedule-fields').evaluate((e) => e.scrollIntoView({ block: 'center' })).then(() => sp.screenshot({ path: sh + `/schedule-field-${t.project}.png` }))
  await sp.keyboard.press('Escape')
  // Move the far-future one to drafts through the UI (PUT unschedule), then schedule it again by API.
  await sp.locator(`[data-lot-id="${wall.data.id}"]`).getByRole('button', { name: 'Move to drafts' }).click({ timeout: 20000 })
  await until(() => fresh('/api/lots/' + wall.data.id, seller.token).then((r) => r.data.lot), (l) => l.status === 'draft', { what: 'unscheduled to draft' })
  const resched = await call('/api/lots/' + wall.data.id, { method: 'PUT', token: seller.token, json: { go_live_local: '2027-01-16T08:00', timezone: 'America/Chicago' } })
  ok(resched.ok, 'draft scheduled again: ' + JSON.stringify(resched.data).slice(0, 140))
  eq((await fresh('/api/lots/' + wall.data.id, seller.token)).data.lot.status, 'scheduled')
  // Publish now works on a scheduled listing.
  const pubNow = await call('/api/lots/' + wall.data.id + '/publish', { method: 'POST', token: seller.token, json: {} })
  ok(pubNow.ok, 'publish now: ' + JSON.stringify(pubNow.data).slice(0, 140))
  eq((await fresh('/api/lots/' + wall.data.id, other.token)).data.lot.status, 'active')
  // The cron (every minute) turns the real one on, and the follower is alerted only now.
  const live = await until(() => fresh('/api/lots/' + id, other.token), (r) => r.status === 200 && r.data.lot && r.data.lot.status === 'active', { what: 'cron go-live', timeout: 300000, every: 8000 })
  eq(live.data.lot.status, 'active')
  ok(Math.abs(live.data.lot.created_at - Math.floor(Date.now() / 1000)) < 300, 'created_at is the go-live moment')
  ok((await fresh('/api/lots?q=' + encodeURIComponent(word2), other.token)).data.lots.some((l) => l.id === id), 'now in search')
  const alert = await until(() => notes(follower), (l) => l.some((q) => q.type === 'followed_seller_listing'), { what: 'follower alert at go-live', timeout: 120000, every: 6000 })
  ok(alert.length > 0)
  const mine = await until(() => notes(seller), (l) => l.some((q) => q.type === 'listing_live'), { what: 'listing_live notification' })
  ok(mine.length > 0)
})

test('lists: fresh=1 skips the cached anonymous search list', { quick: true }, async (t) => {
  const seller = await t.user('frseller')
  const w = word(t, 'frsh')
  const url = '/api/lots?q=' + encodeURIComponent(w)
  const first = await call(url)
  eq((first.data.lots || []).length, 0, 'nothing yet')
  const id = await createLot(seller, { title: `E2E ${w} cached list lamp` })
  // Same URL, anonymous: fresh=1 must show the new listing even though the empty list may be cached.
  const f = await call(url + '&fresh=1')
  ok((f.data.lots || []).some((l) => l.id === id), 'fresh=1 sees the new listing')
  ok(/no-store/.test(f.headers.get('cache-control') || ''), 'fresh=1 is not cached: ' + f.headers.get('cache-control'))
})
