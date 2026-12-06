import { test } from '../lib/harness.mjs'
import { createLot, call, admin, orders, orderOf, orderAction, buyNow, ADDRESS } from '../lib/api.mjs'
import { goto, ok, eq, match, until, waitBody } from '../lib/ui.mjs'
import { mkdirSync, readFileSync } from 'node:fs'

// Feature 43: seller protections (blocked buyers, shop-wide requirements, unpaid strikes), second-chance offers, sales CSV.
let bust = 0
const fresh = (u, token) => call(u + (u.includes('?') ? '&' : '?') + 'fresh=1&_=' + (++bust), { token })
const shots = () => { const d = process.env.F43_SHOTS; if (d) mkdirSync(d, { recursive: true }); return d }
const notes = (u) => call('/api/notifications?fresh=1&_=' + (++bust), { token: u.token }).then((r) => (r.data.notifications || r.data.items || []))
const word = (t, p) => p + t.run.replace(/[^a-z0-9]+/g, '').slice(0, 6) + t.project[0] + t.attempt
const setReq = (seller, body) => call('/api/seller-settings', { method: 'PUT', token: seller.token, json: body })
const bid = (u, lotId, amount) => call('/api/bids', { method: 'POST', token: u.token, json: { lot_id: lotId, amount } })
const age = (json) => admin('/api/admin/e2e/age', { method: 'POST', json })
const auction = (seller, title, extra = {}) => createLot(seller, { title, listing_type: 'auction', starting_bid: 1000, duration_hours: 24, ...extra })
const orderFor = async (u, lotId) => (await orders(u)).find((o) => o.lot_id === lotId)
const thread = (lotId, otherId) => `/account/messages/${encodeURIComponent(lotId + '.' + otherId)}`

test('blocked buyers and shop-wide requirements: polite refusals, settings UI, unblock', { quick: true, quickMobile: true, timeout: 240000 }, async (t) => {
  const seller = await t.user('pbseller'), blocked = await t.user('pbblocked'), other = await t.user('pbother')
  const fresh1 = await t.user('pbfresh', { fresh: true })
  const w = word(t, 'blkz')
  const fixed = await createLot(seller, { title: `E2E ${w} fixed vase`, starting_bid: 3000 })
  const big = await auction(seller, `E2E ${w} big auction`, { starting_bid: 3000 })
  const small = await auction(seller, `E2E ${w} small auction`, { starting_bid: 500 })
  const sh = shots()

  // Settings UI: requirements card and an empty blocked list.
  const sp = await t.page(seller)
  await goto(sp, t.base, '/account/settings')
  const card = sp.locator('.buyer-protections')
  await card.waitFor({ state: 'visible', timeout: 25000 })
  await card.locator('.blocked-empty').waitFor({ state: 'visible', timeout: 15000 })
  await card.getByLabel(/Bidders need a verified email/).check()
  await card.getByLabel(/Don't accept buyers with 2 or more unpaid orders/).check()
  await card.getByLabel(/Bidders need at least 1 completed purchase/).check()
  await card.locator('input[name="req_bid_threshold"]').fill('20')
  await card.evaluate((e) => e.scrollIntoView({ block: 'start' }))
  if (sh) await sp.screenshot({ path: sh + `/requirements-settings-${t.project}.png` })
  await card.getByRole('button', { name: 'Save requirements' }).click()
  const saved = await until(() => call('/api/seller-settings', { token: seller.token }), (r) => r.data.settings && r.data.settings.requirements.verified_email, { what: 'requirements saved' })
  const rq = saved.data.settings.requirements
  eq(rq.unpaid_block, true); eq(rq.prior_purchase, true); eq(rq.bid_threshold_cents, 2000)

  // Bidding rules: unverified account over $20, and a verified one with no completed purchase, get clear reasons; small auctions stay open.
  const unverified = await bid(fresh1, big, 40)
  eq(unverified.status, 403); eq(unverified.data.code, 'verify_email'); match(unverified.data.error, /verify their email/); match(unverified.data.error, /\$20\.00/)
  const noPurchase = await bid(other, big, 40)
  eq(noPurchase.status, 403); eq(noPurchase.data.code, 'needs_purchase'); match(noPurchase.data.error, /at least one purchase/)
  const smallBid = await bid(fresh1, small, 10)
  ok(smallBid.ok, 'under the threshold nobody is turned away: ' + JSON.stringify(smallBid.data).slice(0, 120))
  // Buying outright is not bidding.
  const offer = await call('/api/offers', { method: 'POST', token: other.token, json: { lot_id: fixed, amount: 20 } })
  ok(offer.ok, 'offers are not gated by the bidding rules: ' + JSON.stringify(offer.data).slice(0, 120))
  ok((await setReq(seller, { req_verified_email: false, req_prior_purchase: false, req_bid_threshold: '' })).ok)

  // Block from the API (the profile and thread buttons call the same endpoint), then check every door.
  const blk = await call('/api/blocks', { method: 'POST', token: seller.token, json: { user_id: blocked.id } })
  ok(blk.ok, 'block: ' + JSON.stringify(blk.data))
  const polite = /can.t complete that|couldn.t be sent/
  const o = await call('/api/offers', { method: 'POST', token: blocked.token, json: { lot_id: fixed, amount: 10 } })
  eq(o.status, 403); match(o.data.error, polite); ok(!/block/i.test(o.data.error), 'does not reveal the block')
  const b = await call('/api/purchase', { method: 'POST', token: blocked.token, json: { lot_id: fixed, address: ADDRESS } })
  eq(b.status, 403); ok(!/block/i.test(b.data.error))
  const bd = await bid(blocked, big, 40)
  eq(bd.status, 403); ok(!/block/i.test(bd.data.error))
  const m = await call('/api/messages', { method: 'POST', token: blocked.token, json: { to_user: seller.id, lot_id: fixed, body: 'Hello there' } })
  eq(m.status, 403); match(m.data.error, polite); ok(!/block/i.test(m.data.error))
  const rv = await call('/api/messages', { method: 'POST', token: seller.token, json: { to_user: blocked.id, lot_id: fixed, body: 'Hello' } })
  eq(rv.status, 403); eq(rv.data.code, 'blocked_by_you')
  // Someone who is not blocked is fine.
  ok((await call('/api/messages', { method: 'POST', token: other.token, json: { to_user: seller.id, lot_id: fixed, body: 'Is this still available?' } })).ok)

  // The blocked list shows them with Unblock; unblocking restores access.
  await goto(sp, t.base, '/account/settings')
  const row = sp.locator(`.blocked-list li[data-blocked-id="${blocked.id}"]`)
  await row.waitFor({ state: 'visible', timeout: 25000 })
  await row.evaluate((e) => e.scrollIntoView({ block: 'center' }))
  if (sh) await sp.screenshot({ path: sh + `/blocked-list-${t.project}.png` })
  await row.getByRole('button', { name: /Unblock/ }).click()
  await sp.locator('.blocked-empty').waitFor({ state: 'visible', timeout: 15000 })
  const after = await call('/api/offers', { method: 'POST', token: blocked.token, json: { lot_id: fixed, amount: 11 } })
  ok(after.ok, 'unblocked buyers can offer again: ' + JSON.stringify(after.data).slice(0, 120))
})

test('unpaid orders: strikes after 3 days, seller cancel after a day, 2 strikes gate a buyer, second-chance offer through the UI', { quick: true, quickMobile: true, timeout: 420000 }, async (t) => {
  const seller = await t.user('scseller'), winner = await t.user('scwinner'), runner = await t.user('scrunner'), third = await t.user('scthird')
  const w = word(t, 'scnd')
  const sh = shots()
  const lot1 = await auction(seller, `E2E ${w} vase`)
  ok((await bid(third, lot1, 20)).ok); ok((await bid(runner, lot1, 30)).ok); ok((await bid(winner, lot1, 50)).ok) // lowest first: a bid under the current price is refused
  let r = await age({ lot_id: lot1 })
  ok(r.ok, 'aged the auction: ' + JSON.stringify(r.data))
  const o1 = await until(() => orderFor(winner, lot1), (o) => !!o, { what: 'the winner has an order' })
  eq(o1.status, 'awaiting_checkout')
  ok(o1.pay_by - Math.floor(Date.now() / 1000) > 2 * 86400 + 3000, 'three days to pay')
  eq((await fresh('/api/lots/' + lot1 + '/second-chance', seller.token)).data.eligible, false, 'no second chance while the winner can still pay')

  // The buyer sees the deadline; the seller sees when they can cancel.
  const wp = await t.page(winner)
  await goto(wp, t.base, '/account/orders')
  await waitBody(wp, /Please check out by/)
  const sp = await t.page(seller)
  await goto(sp, t.base, '/account/sales')
  await sp.getByRole('heading', { name: /Sales \(\d+\)/ }).waitFor({ timeout: 20000 })
  await waitBody(sp, /They have until/)
  await waitBody(sp, /you can cancel it from/)
  if (sh) await sp.screenshot({ path: sh + `/unpaid-order-seller-${t.project}.png` })
  eq((await orderAction(seller, o1.id, 'cancel-unpaid')).status, 409, 'too early')
  eq((await orderAction(winner, o1.id, 'cancel-unpaid')).status, 403, 'buyers cannot use it')

  // 4 days later the cron cancels it.
  r = await age({ order_id: o1.id, seconds: 4 * 86400 })
  ok(r.ok && r.data.swept && r.data.swept.unpaid >= 1, 'sweep cancelled it: ' + JSON.stringify(r.data))
  const voided = await orderOf(seller, o1.id)
  eq(voided.status, 'refunded'); eq(voided.cancel_reason, 'nonpayment'); eq(voided.cancel_by, 'buyer')
  const wn = await until(() => notes(winner), (l) => l.some((q) => q.type === 'unpaid_order_cancelled'), { what: 'buyer told' })
  match(wn.find((q) => q.type === 'unpaid_order_cancelled').body, /unpaid-item strike/)
  await until(() => notes(seller), (l) => l.some((q) => q.type === 'unpaid_order_seller'), { what: 'seller told' })
  await goto(sp, t.base, '/account/sales')
  await sp.getByRole('heading', { name: /Sales \(\d+\)/ }).waitFor({ timeout: 20000 })
  await waitBody(sp, /the buyer didn.t pay/)

  // Second chance from the dashboard: the runner-up (at their own highest bid) is first.
  await goto(sp, t.base, '/account/dashboard')
  const section = sp.locator('.second-chance-section')
  await section.waitFor({ state: 'visible', timeout: 25000 })
  const row = section.locator(`[data-lot-id="${lot1}"]`)
  await row.getByRole('button', { name: 'Offer to next bidder' }).click()
  const panel = row.locator('.second-chance-panel')
  await panel.waitFor({ state: 'visible', timeout: 15000 })
  await waitBody(sp, /\$30\.00/)
  const radios = panel.getByRole('radio')
  eq(await radios.count(), 2, 'runner and third are the candidates; the winner is not')
  await row.evaluate((e) => e.scrollIntoView({ block: 'center' }))
  if (sh) await sp.screenshot({ path: sh + `/second-chance-panel-${t.project}.png` })
  await panel.getByRole('button', { name: 'Send offer' }).click()
  await row.getByText(/Offer sent/).waitFor({ timeout: 20000 })
  const offerNote = await until(() => notes(runner), (l) => l.some((q) => q.type === 'second_chance_offer'), { what: 'runner told' })
  match(offerNote.find((q) => q.type === 'second_chance_offer').body, /48 hours/)
  // Only one offer can be open on a listing.
  const dup = await call(`/api/lots/${lot1}/second-chance`, { method: 'POST', token: seller.token, json: { buyer_id: third.id } })
  eq(dup.status, 409); eq(dup.data.code, 'active_offer')
  const info = (await fresh(`/api/lots/${lot1}/second-chance`, runner.token)).data
  eq(info.offers.length, 1); eq(info.offers[0].amount, 3000); ok(info.offers[0].can_accept)
  eq((await fresh(`/api/lots/${lot1}/second-chance`, third.token)).data.offers.length, 0, 'other bidders do not see it')
  eq((await call(`/api/second-chance/${info.offers[0].id}/accept`, { method: 'POST', token: third.token, json: {} })).status, 404)

  // The runner-up accepts from the message thread.
  const rp = await t.page(runner)
  await goto(rp, t.base, thread(lot1, seller.id))
  const card = rp.locator('.second-chance-thread')
  await card.waitFor({ state: 'visible', timeout: 25000 })
  match(await card.innerText(), /Second-chance offer · \$30\.00/)
  if (sh) await rp.screenshot({ path: sh + `/second-chance-thread-${t.project}.png` })
  await card.getByRole('button', { name: 'Accept and check out' }).click()
  const o2 = await until(() => orderFor(runner, lot1), (o) => !!o && o.status === 'awaiting_checkout', { what: 'second-chance order' })
  eq(o2.amount, 3000); eq(o2.source, 'second_chance')
  const done = await call('/api/checkout', { method: 'POST', token: runner.token, json: { order_id: o2.id, address: ADDRESS } })
  ok(done.ok, 'runner checks out: ' + JSON.stringify(done.data).slice(0, 140))
  eq((await orderOf(seller, o2.id)).status, 'pending')
  await until(() => notes(seller), (l) => l.some((q) => q.type === 'item_sold' && /second-chance/i.test(q.title)), { what: 'seller told of the sale' })

  // Seller cancels an unpaid order by hand after a day: same strike.
  const lot2 = await auction(seller, `E2E ${w} bowl`)
  ok((await bid(winner, lot2, 40)).ok)
  ok((await age({ lot_id: lot2 })).ok)
  const o3 = await until(() => orderFor(winner, lot2), (o) => !!o, { what: 'second order' })
  await age({ order_id: o3.id, seconds: 2 * 86400 })
  await goto(sp, t.base, '/account/sales')
  await sp.getByRole('heading', { name: /Sales \(\d+\)/ }).waitFor({ timeout: 20000 })
  sp.once('dialog', (d) => d.accept())
  await sp.getByRole('button', { name: 'Cancel unpaid order' }).first().click({ timeout: 25000 })
  const cancelled = await until(() => orderOf(seller, o3.id), (o) => o.status === 'refunded', { what: 'seller cancelled' })
  eq(cancelled.cancel_reason, 'nonpayment')
  eq((await orderAction(seller, o3.id, 'cancel-unpaid')).status, 409, 'cannot cancel twice')

  // Two strikes: a seller who turned the rule on does not accept this buyer, politely and without saying why.
  const fixed = await createLot(seller, { title: `E2E ${w} fixed lamp`, starting_bid: 2500 })
  ok((await call('/api/offers', { method: 'POST', token: winner.token, json: { lot_id: fixed, amount: 20 } })).ok, 'rule is off by default')
  ok((await setReq(seller, { req_unpaid_block: true })).ok)
  const fixed2 = await createLot(seller, { title: `E2E ${w} fixed lamp two`, starting_bid: 2500 })
  const gated = await call('/api/offers', { method: 'POST', token: winner.token, json: { lot_id: fixed2, amount: 20 } })
  eq(gated.status, 403); match(gated.data.error, /can.t complete that/); ok(!/strike|unpaid|block/i.test(gated.data.error), 'does not say why')
  eq((await bid(winner, await auction(seller, `E2E ${w} third auction`), 40)).status, 403)
  ok((await call('/api/offers', { method: 'POST', token: third.token, json: { lot_id: fixed2, amount: 20 } })).ok, 'other buyers are fine')
})

test('second chance after a reserve-not-met auction: decline, next bidder, expiry; sales CSV export', { quick: true, quickMobile: true, timeout: 420000 }, async (t) => {
  const seller = await t.user('rnseller'), a = await t.user('rnbida'), b = await t.user('rnbidb'), c = await t.user('rnbidc')
  const w = word(t, 'rsnm')
  const sh = shots()
  const lot = await auction(seller, `E2E ${w} reserve lamp`, { reserve_price: 20000 })
  ok((await bid(a, lot, 60)).ok); ok((await bid(b, lot, 45)).ok)
  ok((await age({ lot_id: lot })).ok)
  const el = (await fresh(`/api/lots/${lot}/second-chance`, seller.token)).data
  eq(el.eligible, true); eq(el.kind, 'reserve_not_met'); eq(el.candidates.map((x) => x.buyer_id).join(), [a.id, b.id].join())
  eq(el.candidates[0].amount, 6000)
  const sent = await call(`/api/lots/${lot}/second-chance`, { method: 'POST', token: seller.token, json: { buyer_id: a.id } })
  ok(sent.ok, JSON.stringify(sent.data))
  eq(sent.data.offer.amount, 6000)
  const left = sent.data.offer.expires_at - Math.floor(Date.now() / 1000)
  ok(left > 47.9 * 3600 && left <= 48 * 3600, 'open for 48 hours')
  // decline frees the slot; the seller can offer the next bidder (not the same one twice).
  const decl = await call(`/api/second-chance/${sent.data.offer.id}/decline`, { method: 'POST', token: a.token, json: {} })
  ok(decl.ok); eq(decl.data.status, 'declined')
  await until(() => notes(seller), (l) => l.some((q) => q.type === 'second_chance_response' && /declined/i.test(q.title)), { what: 'seller told of the decline' })
  const el2 = (await fresh(`/api/lots/${lot}/second-chance`, seller.token)).data
  eq(el2.candidates.map((x) => x.buyer_id).join(), b.id)
  const sent2 = await call(`/api/lots/${lot}/second-chance`, { method: 'POST', token: seller.token, json: { buyer_id: b.id } })
  ok(sent2.ok)
  // The offer lapses: it expires, both sides are told, and it can no longer be accepted.
  const lapse = await age({ offer_id: sent2.data.offer.id })
  ok(lapse.ok && lapse.data.swept.second_chance >= 1, 'swept: ' + JSON.stringify(lapse.data))
  eq((await call(`/api/second-chance/${sent2.data.offer.id}/accept`, { method: 'POST', token: b.token, json: {} })).status, 409)
  await until(() => notes(b), (l) => l.some((q) => q.type === 'second_chance_response' && /expired/i.test(q.title)), { what: 'bidder told it expired' })
  eq((await fresh(`/api/lots/${lot}/second-chance`, seller.token)).data.eligible, false, 'both bidders have had their chance')
  // Not eligible: fixed price listings, and lots with no problem.
  const fixed = await createLot(seller, { title: `E2E ${w} fixed`, starting_bid: 2000 })
  eq((await fresh(`/api/lots/${fixed}/second-chance`, seller.token)).data.eligible, false)

  // Sales CSV: a buy-now sale, an auction win, and a cancelled-unpaid order.
  const buy = await createLot(seller, { title: `E2E ${w} csv, "quoted" lamp`, starting_bid: 4200 })
  const boid = await buyNow(c, buy)
  const win = await auction(seller, `E2E ${w} csv auction`)
  ok((await bid(c, win, 25)).ok); ok((await age({ lot_id: win })).ok)
  const wo = await until(() => orderFor(c, win), (o) => !!o, { what: 'csv auction order' })
  await age({ order_id: wo.id, seconds: 4 * 86400 })
  const sp = await t.page(seller)
  await goto(sp, t.base, '/account/dashboard')
  const exp = sp.locator('.sales-export')
  await exp.waitFor({ state: 'visible', timeout: 25000 })
  await exp.evaluate((e) => e.scrollIntoView({ block: 'center' }))
  if (sh) await sp.screenshot({ path: sh + `/sales-export-${t.project}.png` })
  const [dl] = await Promise.all([
    sp.waitForEvent('download', { timeout: 30000 }),
    exp.getByRole('button', { name: 'Download CSV' }).click(),
  ])
  match(dl.suggestedFilename(), /^lot-ly-sales-\d{4}-\d{2}-\d{2}_to_\d{4}-\d{2}-\d{2}\.csv$/)
  const csv = readFileSync(await dl.path(), 'utf8').trim().split('\n')
  eq(csv[0], 'date,order_id,item,variant,quantity,source,price,discount,shipping,fees,net,status,buyer')
  const row = csv.find((l) => l.includes(boid))
  ok(row && row.includes('"E2E ' + w + ' csv, ""quoted"" lamp"') && row.includes(',buy_now,42.00,0.00,0.00,0.00,42.00,pending,@'), 'buy-now row: ' + row)
  const un = csv.find((l) => l.includes(wo.id))
  ok(un && un.includes(',auction,') && un.includes(',0.00,cancelled_unpaid,@'), 'cancelled-unpaid row: ' + un)
  for (const line of csv.slice(1)) for (const cell of line.split(',')) ok(!/^["]?[=+@]/.test(cell) || cell.startsWith('@') || cell.startsWith('"E2E'), 'csv cell safe: ' + cell)
  // API: ranges, limits and sign-in.
  const day = new Date().toISOString().slice(0, 10)
  const ok1 = await call(`/api/sales.csv?from=${day}&to=${day}&tz=0`, { token: seller.token })
  ok(ok1.ok && /text\/csv/.test(ok1.headers.get('content-type') || ''))
  ok(ok1.text.includes(boid), 'today is in range')
  eq((await call(`/api/sales.csv?from=2020-01-01&to=${day}`, { token: seller.token })).status, 400, 'over a year is refused')
  eq((await call('/api/sales.csv?from=2026-12-05&to=2026-12-01', { token: seller.token })).status, 400)
  eq((await call('/api/sales.csv?days=30')).status, 401)
  const other = await call('/api/sales.csv?days=30', { token: a.token })
  ok(!other.text.includes(boid), "another member's export never has your orders")
})
