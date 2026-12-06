import { test } from '../lib/harness.mjs'
import { createLot, call, admin, orders, orderOf, buyNow, orderAction, getLot, ADDRESS } from '../lib/api.mjs'
import { goto, ok, eq, match, until, waitBody, bodyText, text } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Feature 45: vacation mode, public seller replies to reviews, a default ship-from, bundle checkout with saved addresses.
let bust = 0
const shots = () => { const d = process.env.F45_SHOTS; if (d) mkdirSync(d, { recursive: true }); return d }
const word = (t, p) => p + t.run.replace(/[^a-z0-9]+/g, '').slice(0, 6) + t.project[0] + t.attempt
const fresh = (u, token) => call(u + (u.includes('?') ? '&' : '?') + 'fresh=1&_=' + (++bust), { token })
const settings = (u) => call('/api/seller-settings?_=' + (++bust), { token: u.token }).then((r) => r.data.settings || {})
const TRACK = '9400111899223197428490'
const iso = (days) => { const d = new Date(Date.now() + days * 86400000); return d.toLocaleDateString('en-CA') }

test('vacation mode: listings stay visible with a banner, buying is blocked, messages get an auto-note, hiding is optional, it ends on the return date', { quick: true, timeout: 300000 }, async (t) => {
  const seller = await t.user('vcseller'), follower = await t.user('vcfollower'), buyer = await t.user('vcbuyer')
  const w = word(t, 'vacz')
  const sh = shots()
  const fixed = await createLot(seller, { title: `E2E ${w} vacation lamp`, starting_bid: 3000 })
  const auctionId = await createLot(seller, { title: `E2E ${w} vacation auction`, listing_type: 'auction', starting_bid: 1000, duration_hours: 24 })
  const endsBefore = (await getLot(auctionId, seller.token)).ends_at
  ok((await call('/api/follows', { method: 'POST', token: follower.token, json: { seller_id: seller.id } })).ok, 'follower follows')

  // The seller turns it on in the UI: the live auction is called out, then a return date and a note are saved.
  const sp = await t.page(seller)
  await goto(sp, t.base, '/account/settings')
  await sp.getByLabel("I'm on vacation").waitFor({ timeout: 25000 })
  await sp.getByLabel("I'm on vacation").check()
  await sp.locator('input[type="date"]').fill(iso(3))
  await sp.getByPlaceholder("Hi! I'm away right now and will reply when I'm back.").fill('Away for a few days, e2e note.')
  const live = sp.getByText(/You have 1 live auction/)
  await live.first().waitFor({ timeout: 15000 })
  sp.once('dialog', (d) => d.accept())
  await sp.getByRole('button', { name: 'Save vacation settings' }).click()
  const s1 = await until(() => settings(seller), (s) => s.vacation_active, { what: 'vacation on' })
  ok(s1.vacation_until > Math.floor(Date.now() / 1000), 'return date saved'); eq(s1.vacation_hide, false, 'hiding is off by default')
  if (sh) { await sp.getByLabel("I'm on vacation").scrollIntoViewIfNeeded(); await sp.screenshot({ path: sh + `/vacation-settings-${t.project}.png` }) }

  // Still visible: in search, with an "Away until" banner on the listing. Nothing can be bought, offered, bid or reserved.
  const found = await until(() => call('/api/lots?q=' + w + '&fresh=1&_=' + (++bust)), (r) => (r.data.lots || []).length >= 2, { what: 'listings stay in search', timeout: 30000 })
  ok(found.data.lots.every((l) => l.seller_away === 1), 'cards carry the away flag')
  const bp = await t.page(buyer)
  await goto(bp, t.base, '/item/' + fixed)
  await text(bp, /vacation lamp/)
  await waitBody(bp, /Away until/)
  eq(await bp.getByRole('button', { name: 'Buy', exact: true }).count(), 0, 'no Buy button while away')
  if (sh) await bp.screenshot({ path: sh + `/vacation-banner-${t.project}.png` })
  const buy = await call('/api/checkout', { method: 'POST', token: buyer.token, json: { lot_id: fixed, address: ADDRESS } })
  eq(buy.status, 409); ok(buy.data.seller_away, 'buy blocked')
  const offer = await call('/api/offers', { method: 'POST', token: buyer.token, json: { lot_id: fixed, amount: 2500 } })
  eq(offer.status, 409); ok(offer.data.seller_away, 'offer blocked')
  const bid = await call('/api/bids', { method: 'POST', token: buyer.token, json: { lot_id: auctionId, amount: 1200 } })
  eq(bid.status, 409); ok(bid.data.seller_away, 'bid blocked')
  const resv = await call(`/api/lots/${fixed}/reserve`, { method: 'POST', token: seller.token, json: { buyer_id: buyer.id, hours: 24 } })
  eq(resv.status, 409); ok(resv.data.seller_away, 'reserve blocked: ' + resv.data.error)
  // The running auction is untouched.
  const after = await getLot(auctionId, seller.token)
  eq(after.status, 'active'); eq(after.ends_at, endsBefore, 'the auction clock did not move')

  // Messages still work, and the buyer sees the seller's automatic note in the thread.
  const conv = `${encodeURIComponent(fixed + '.' + seller.id)}`
  const sent = await call(`/api/conversations/${conv}/messages`, { method: 'POST', token: buyer.token, json: { body: 'Is this still available when you are back?' } })
  ok(sent.ok, 'message sent: ' + JSON.stringify(sent.data).slice(0, 120))
  const thread = await until(() => call(`/api/conversations/${conv}/messages?_=${++bust}`, { token: buyer.token }).then((r) => r.data.messages || []), (m) => m.some((x) => x.kind === 'auto'), { what: 'auto-note in the thread' })
  match(thread.find((x) => x.kind === 'auto').body, /Away for a few days/)

  // Hiding from search is the seller's choice.
  await sp.reload({ waitUntil: 'domcontentloaded' })
  await sp.getByLabel(/Also hide my listings/).waitFor({ timeout: 25000 })
  await sp.waitForFunction(() => [...document.querySelectorAll('label')].some((l) => /on vacation/.test(l.innerText) && l.querySelector('input').checked), null, { timeout: 20000 })
  await sp.getByLabel(/Also hide my listings/).check()
  await sp.getByRole('button', { name: 'Save vacation settings' }).click()
  await until(() => settings(seller), (s) => s.vacation_hide === true, { what: 'hide saved' })
  await until(() => call('/api/lots?q=' + w + '&fresh=1&_=' + (++bust)), (r) => (r.data.lots || []).length === 0, { what: 'hidden from search', timeout: 30000 })
  eq(((await fresh('/api/lots?seller_id=' + seller.id, buyer.token)).data.lots || []).length >= 2, true, "the shop page still lists them")

  // The return date arrives: the cron path switches it off and tells followers once; the shop is open again.
  const aged = await admin('/api/admin/e2e/age', { method: 'POST', json: { vacation_user_id: seller.id } })
  ok(aged.ok, 'age: ' + aged.text.slice(0, 120))
  const s2 = await until(() => settings(seller), (s) => !s.vacation_mode, { what: 'vacation ended by the sweep' })
  eq(s2.vacation_until, null)
  const notes = async () => (await call('/api/notifications?fresh=1&_=' + (++bust), { token: follower.token })).data
  const back = await until(notes, (d) => JSON.stringify(d).includes('is back'), { what: 'follower told the seller is back' })
  const list = back.notifications || back.items || []
  eq(list.filter((n) => n.type === 'seller_back').length, 1, 'one back notice')
  eq(JSON.stringify((await call('/api/notifications?fresh=1&_=' + (++bust), { token: buyer.token })).data).includes('is back'), false, 'a non-follower is not told')
  await until(() => call('/api/lots?q=' + w + '&fresh=1&_=' + (++bust)), (r) => (r.data.lots || []).length >= 2, { what: 'listings back in search', timeout: 30000 })
  await goto(bp, t.base, '/item/' + fixed)
  await bp.getByRole('button', { name: 'Buy', exact: true }).waitFor({ timeout: 25000 })
  ok(!/Away until/.test(await bodyText(bp)), 'banner gone')
  const quote = await call(`/api/checkout?lot_id=${fixed}&_=${++bust}`, { token: buyer.token })
  eq(quote.status, 200, 'checkout opens again')
})

test('seller replies: one per review, public, moderated, editable for 7 days, the reviewer is told', { quick: true, quickMobile: true, timeout: 300000 }, async (t) => {
  const seller = await t.user('rpseller'), buyer = await t.user('rpbuyer'), buyer2 = await t.user('rpbuyer2')
  t.allowErrors(/status of 4\d\d.*\/api\/reviews\/[^/]+\/reply/)
  const w = word(t, 'rplz')
  const sh = shots()
  const lot1 = await createLot(seller, { title: `E2E ${w} replied lamp`, starting_bid: 900 })
  const lot2 = await createLot(seller, { title: `E2E ${w} second lamp`, starting_bid: 900 })
  const finish = async (b, lotId) => { const oid = await buyNow(b, lotId); await orderAction(seller, oid, 'ship', { carrier: 'USPS', tracking_number: TRACK }); await orderAction(b, oid, 'deliver'); ok((await orderAction(b, oid, 'confirm')).ok, 'confirmed'); return oid }
  const o1 = await finish(buyer, lot1), o2 = await finish(buyer2, lot2)
  const r1 = await call('/api/reviews', { method: 'POST', token: buyer.token, json: { order_id: o1, rating: 5, body: 'Arrived fast, lovely lamp. E2E' } })
  ok(r1.ok, 'review: ' + JSON.stringify(r1.data).slice(0, 100))
  const rid = r1.data.review.id
  const r2 = await call('/api/reviews', { method: 'POST', token: buyer2.token, json: { order_id: o2, rating: 2, body: 'Not what I hoped. E2E' } })
  ok(r2.ok, 'second review')

  // Rules at the API: only the seller, nothing off-platform, one reply.
  eq((await call(`/api/reviews/${rid}/reply`, { method: 'POST', token: buyer.token, json: { reply: 'thanks me' } })).status, 403, 'only the seller replies')
  const phone = await call(`/api/reviews/${rid}/reply`, { method: 'POST', token: seller.token, json: { reply: 'Call me on 503-555-0143 for a refund' } })
  eq(phone.status, 400); eq(phone.data.code, 'contact_info'); match(phone.data.error, /public/)
  eq((await call(`/api/reviews/${rid}/reply`, { method: 'POST', token: seller.token, json: { reply: 'Pay me on venmo' } })).status, 400)

  // The seller replies in the UI on the shop's reviews tab.
  const sp = await t.page(seller)
  await goto(sp, t.base, `/shop/${seller.username}?tab=reviews`)
  // Both reviews can share a created_at second, so the list order is not fixed: always work inside the first review's own block.
  const mine1 = () => sp.locator('div').filter({ hasText: 'Arrived fast, lovely lamp. E2E' }).filter({ has: sp.locator('.reply-editor, .review-reply') }).last()
  const box = mine1().locator('.reply-editor')
  await box.waitFor({ state: 'visible', timeout: 25000 })
  await mine1().getByLabel('Reply to this review').fill('Text me at 503-555-0143')
  await mine1().getByRole('button', { name: 'Post reply' }).click()
  await mine1().locator('.reply-error').waitFor({ timeout: 10000 })
  match(await mine1().locator('.reply-error').innerText(), /public/)
  await mine1().getByLabel('Reply to this review').fill('Thank you so much, enjoy the lamp!')
  await mine1().getByRole('button', { name: 'Post reply' }).click()
  // .reply-text only exists once the server has accepted the reply (hasText on .review-reply would also match the textarea being typed in).
  await mine1().locator('.review-reply .reply-text', { hasText: 'Thank you so much, enjoy the lamp!' }).waitFor({ timeout: 25000 })
  if (sh) { await mine1().locator('.review-reply').scrollIntoViewIfNeeded(); await sp.screenshot({ path: sh + `/review-reply-${t.project}.png` }) }
  // One reply per review: the second review is still open for its own reply, the first is not.
  eq(await sp.getByRole('button', { name: 'Post reply' }).count(), 1, 'only the unanswered review offers a reply box')
  const again = await call(`/api/reviews/${rid}/reply`, { method: 'POST', token: seller.token, json: { reply: 'A second reply' } })
  eq(again.status, 409); ok(again.data.can_edit, 'tells the seller they can edit')

  // The reviewer is notified once, and anyone sees the reply under the review.
  const notes = await until(() => call('/api/notifications?fresh=1&_=' + (++bust), { token: buyer.token }).then((r) => r.data.notifications || r.data.items || []), (l) => l.some((n) => n.type === 'review_reply'), { what: 'reviewer notified' })
  eq(notes.filter((n) => n.type === 'review_reply').length, 1)
  const pub = (await fresh('/api/reviews?user_id=' + seller.id)).data.reviews.find((x) => x.id === rid)
  eq(pub.reply, 'Thank you so much, enjoy the lamp!'); ok(pub.reply_edit_until > pub.reply_at); eq(pub.reply_edit_until - pub.reply_at, 7 * 86400)
  const bp = await t.page(buyer)
  await goto(bp, t.base, '/account/orders')
  await bp.getByText('Seller reply:').first().waitFor({ timeout: 25000 })

  // Editing: inside the window it works and is marked edited, without a second notification.
  await sp.reload({ waitUntil: 'domcontentloaded' })
  await mine1().getByRole('button', { name: 'Edit reply' }).waitFor({ timeout: 25000 })
  await mine1().getByText(/You can edit until/).waitFor({ timeout: 5000 })
  await mine1().getByRole('button', { name: 'Edit reply' }).click()
  await mine1().getByLabel('Reply to this review').fill('Thanks again, and enjoy the lamp!')
  await mine1().getByRole('button', { name: 'Save changes' }).click()
  // Playwright's hasText also reads a textarea's value, so the "edited" mark is what proves the save finished (it needs the server's answer).
  await mine1().locator('.reply-edited').waitFor({ timeout: 25000 })
  await mine1().locator('.review-reply .reply-text', { hasText: 'Thanks again, and enjoy the lamp!' }).waitFor({ timeout: 10000 })
  eq((await call('/api/notifications?fresh=1&_=' + (++bust), { token: buyer.token })).data.notifications.filter((n) => n.type === 'review_reply').length, 1, 'edit is silent')
  const badEdit = await call(`/api/reviews/${rid}/reply`, { method: 'PUT', token: seller.token, json: { reply: 'email me at me@example.com' } })
  eq(badEdit.status, 400)
  eq((await call(`/api/reviews/${rid}/reply`, { method: 'PUT', token: buyer.token, json: { reply: 'mine now' } })).status, 403)

  // A moderator can take a reply down; the seller cannot post another and nobody sees it.
  eq((await call(`/api/reviews/${rid}/remove-reply`, { method: 'POST', token: seller.token, json: {} })).status, 403, 'sellers cannot use the admin removal')
  const rm = await admin(`/api/reviews/${rid}/remove-reply`, { method: 'POST', json: { note: 'e2e moderation' } })
  eq(rm.status, 200, 'admin removal: ' + rm.text.slice(0, 100))
  const gone = (await fresh('/api/reviews?user_id=' + seller.id)).data.reviews.find((x) => x.id === rid)
  eq(gone.reply, null); eq(gone.reply_removed, true)
  eq((await call(`/api/reviews/${rid}/reply`, { method: 'POST', token: seller.token, json: { reply: 'Trying again' } })).status, 403)
})

test('ship-from: a default ZIP and address on the profile fills presets and listings; cart checkout uses saved addresses', { quick: true, quickMobile: true, timeout: 300000 }, async (t) => {
  const seller = await t.user('sfseller'), buyer = await t.user('sfbuyer')
  t.allowErrors(/status of 400.*\/api\/(seller-settings|shipping-presets|bundles?)/)
  const w = word(t, 'sfrz')
  const sh = shots()
  const sp = await t.page(seller)
  await goto(sp, t.base, '/account/settings')
  const card = sp.locator('.ship-from-card')
  await card.waitFor({ state: 'visible', timeout: 25000 })
  // A made-up ZIP is refused with a plain message; the address needs street, city and state together.
  await card.locator('input[name="ship_from_zip"]').fill('9720')
  await card.getByRole('button', { name: 'Save ship-from' }).click()
  await card.locator('.ship-from-error').waitFor({ timeout: 10000 })
  match(await card.locator('.ship-from-error').innerText(), /5 digits/)
  await card.locator('input[name="ship_from_zip"]').fill('97201')
  await card.locator('input[name="ship_from_line1"]').fill('12 Market St')
  await card.getByRole('button', { name: 'Save ship-from' }).click()
  await until(async () => (await card.locator('.ship-from-error').count()) ? card.locator('.ship-from-error').innerText() : '', (m) => /city|state/i.test(m), { what: 'address group needs city and state' })
  await card.locator('input[name="ship_from_city"]').fill('Portland')
  await card.locator('input[name="ship_from_state"]').fill('oregon')
  await card.getByRole('button', { name: 'Save ship-from' }).click()
  const s1 = await until(() => settings(seller), (s) => s.ship_from && s.ship_from.zip === '97201', { what: 'ship-from saved' })
  eq(s1.ship_from.state, 'OR'); eq(s1.ship_from.city, 'Portland')
  if (sh) { await card.scrollIntoViewIfNeeded(); await sp.screenshot({ path: sh + `/ship-from-${t.project}.png` }) }
  // Private: nobody else reads it, and it never appears on a public listing or the shop.
  eq((await settings(buyer)).ship_from, null)

  // A new preset pre-fills the ZIP; one saved without a ZIP ships from the default.
  const presets = sp.locator('.shipping-presets')
  await presets.getByRole('button', { name: 'Add preset' }).click()
  const form = presets.locator('.preset-form')
  eq(await form.locator('input[name="preset_zip"]').inputValue(), '97201', 'preset form pre-filled')
  await form.locator('input[name="preset_name"]').fill(`Zipless ${w}`)
  await form.locator('input[name="preset_zip"]').fill('')
  await form.locator('select[name="preset_mode"]').selectOption('flat')
  await form.locator('input[name="preset_price"]').fill('4')
  await form.getByRole('button', { name: 'Save preset' }).click()
  const list = await until(() => call('/api/shipping-presets?_=' + (++bust), { token: seller.token }).then((r) => r.data.presets || []), (p) => p.length === 1, { what: 'preset saved' })
  eq(list[0].ship_from_zip, null, 'the preset itself keeps no ZIP of its own')
  const l1 = await createLot(seller, { title: `E2E ${w} preset lamp`, starting_bid: 2000, shipping_type: 'flat', shipping_cents: 400, shipping_preset_id: list[0].id })
  const l2 = await createLot(seller, { title: `E2E ${w} plain lamp`, starting_bid: 2000, shipping_type: 'flat', shipping_cents: 400 })
  const l3 = await createLot(seller, { title: `E2E ${w} pickup lamp`, starting_bid: 2000, shipping_type: 'pickup', pickup_city: 'Portland' })
  const mine = (await call('/api/my-lots?_=' + (++bust), { token: seller.token })).data
  const rows = mine.lots || mine
  const zipOf = (id) => (rows.find((r) => r.id === id) || {}).ship_from_zip
  eq(zipOf(l1), '97201', 'preset with no ZIP uses the profile ZIP'); eq(zipOf(l2), '97201', 'a listing with no preset uses the profile ZIP')
  ok(!zipOf(l3), 'pickup listings have no ship-from')
  const pubLot = await getLot(l2, buyer.token)
  ok(!('ship_from_zip' in pubLot), 'ship-from stays private on the public listing')
  // The listing form says where it will ship from.
  await goto(sp, t.base, '/')
  await sp.locator('.btn-sell, .tabbar .tab-item:has-text("Sell")').first().click({ timeout: 20000 })
  const note = sp.locator('.ship-from-note')
  await note.first().waitFor({ timeout: 20000 })
  match(await note.first().innerText(), /97201/)
  if (sh) await sp.screenshot({ path: sh + `/listing-form-ship-from-${t.project}.png` })

  // Cart checkout of two items from one seller uses saved addresses just like a single item.
  await call('/api/addresses', { method: 'POST', token: buyer.token, json: { name: 'Bun Buyer', line1: '1 Home St', city: 'Salem', state: 'OR', zip: '97301', label: 'Home' } })
  await call('/api/addresses', { method: 'POST', token: buyer.token, json: { name: 'Bun Buyer', line1: '2 Work Ave', city: 'Eugene', state: 'OR', zip: '97401', label: 'Work' } })
  const quote = await call('/api/bundles/quote', { method: 'POST', token: buyer.token, json: { lot_ids: [l1, l2], seller_id: seller.id } })
  eq(quote.status, 200, 'bundle quote: ' + quote.text.slice(0, 120)); eq(quote.data.addresses.length, 2, 'the quote lists the saved addresses')
  const badBundle = await call('/api/bundles/checkout', { method: 'POST', token: buyer.token, json: { lot_ids: [l1, l2], seller_id: seller.id, address: { name: 'X', line1: '1 A St', city: 'Reno', state: 'NV', zip: '8950' } } })
  eq(badBundle.status, 400); eq(badBundle.text.includes('ZIP'), true, 'a bad ZIP is refused on a bundle too')
  const bp = await t.page(buyer)
  for (const id of [l1, l2]) {
    await goto(bp, t.base, '/item/' + id)
    await text(bp, /E2E sfrz|E2E .* lamp/)
    await bp.locator('.btn-add-cart').click()
    await bp.getByRole('button', { name: /In your cart/ }).waitFor({ timeout: 10000 })
    await bp.getByRole('button', { name: /^Close$/ }).last().click()
    await bp.waitForFunction(() => !location.pathname.startsWith('/item/'), null, { timeout: 15000 })
  }
  await goto(bp, t.base, '/cart')
  await text(bp, /Your cart/)
  await bp.getByRole('button', { name: /^Check out · \$/ }).click()
  const group = bp.getByRole('radiogroup', { name: 'Saved addresses' })
  await group.waitFor({ state: 'visible', timeout: 20000 })
  match(await group.locator('.saved-addr.is-picked').innerText(), /Home/); match(await group.locator('.saved-addr.is-picked').innerText(), /Default/)
  if (sh) await bp.screenshot({ path: sh + `/bundle-checkout-addresses-${t.project}.png` })
  await group.locator('.saved-addr', { hasText: 'Eugene' }).click()
  match(await group.locator('.saved-addr.is-picked').innerText(), /Work/)
  await bp.getByRole('button', { name: /^Place order · \$/ }).click()
  await bp.getByText('Checkout', { exact: true }).waitFor({ state: 'detached', timeout: 20000 })
  const ord = (await orders(buyer))[0]
  ok(ord, 'bundle order exists'); eq(ord.ship_city, 'Eugene'); eq(ord.ship_zip, '97401')
  const so = await orderOf(seller, ord.id)
  eq(so.ship_address.line1, '2 Work Ave', 'the seller of the paid bundle sees the chosen ship-to')
})
