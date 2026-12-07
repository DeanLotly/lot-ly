import { test } from '../lib/harness.mjs'
import { call, createLot, buyNow, orderAction, orderOf, me, ageDelivery, admin, uploadPhoto } from '../lib/api.mjs'
import { goto, ok, eq, match, text, until, overflow } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Feature 67: the Vinted-style accept-item step on the order page, and the new-seller fraud guards behind it.
const shots = () => { const d = process.env.F67_SHOTS; if (d) mkdirSync(d, { recursive: true }); return d }
const DAY = 86400
const word = (t, p) => p + t.run.replace(/[^a-z0-9]+/g, '').slice(0, 6) + t.project[0] + t.attempt
const notices = (u) => call('/api/notifications', { token: u.token }).then((r) => r.data.notifications || r.data.items || [])
const delivered = async (seller, buyer, title) => {
  const lotId = await createLot(seller, { title })
  const oid = await buyNow(buyer, lotId)
  await orderAction(seller, oid, 'ship', { carrier: 'USPS', tracking_number: '9400111899223197428490' })
  await orderAction(buyer, oid, 'deliver')
  return oid
}

test("accept item: a prominent card with the date, 'Everything's OK' asks first, then pays a new seller right away", { quick: true, quickMobile: true, timeout: 240000 }, async (t) => {
  const seller = await t.user('acc67seller'), buyer = await t.user('acc67buyer')
  const sh = shots()
  const title = `E2E ${word(t, 'acc')} walnut shelf`
  const oid = await delivered(seller, buyer, title)
  const before = await orderOf(buyer, oid)
  eq(before.status, 'delivered')
  eq(before.hold_days, 5, 'a new seller is held 5 days')
  eq(before.auto_confirm_at, before.delivered_at + 5 * DAY, 'auto-confirm is 5 days after delivery')
  eq(before.can_claim, true)

  const page = await t.page(buyer)
  await goto(page, t.base, '/account/orders/' + oid)
  const card = page.locator('[data-testid="accept-card"]')
  await card.waitFor({ timeout: 25000 })
  match(await card.innerText(), /Did your item arrive OK\?/)
  match(await card.innerText(), /If you don't respond, we'll confirm this order automatically on \w+, \w+ \d+\./)
  await card.getByRole('button', { name: "Everything's OK" }).waitFor({ timeout: 10000 })
  await card.getByRole('button', { name: 'I have a problem' }).waitFor({ timeout: 10000 })
  const o = await overflow(page)
  ok(o.over <= 0 && !o.wide.length, 'no sideways scroll ' + JSON.stringify(o))
  if (sh) { await page.screenshot({ path: sh + `/accept-card-${t.project}.png`, fullPage: true }); await card.screenshot({ path: sh + `/accept-card-only-${t.project}.png` }) }

  // Tapping Everything's OK asks once, and "Go back" changes nothing.
  await card.getByRole('button', { name: "Everything's OK" }).click()
  await text(page, /you can't open a claim/)
  if (sh) { await page.screenshot({ path: sh + `/accept-confirm-${t.project}.png`, fullPage: true }); await card.screenshot({ path: sh + `/accept-confirm-only-${t.project}.png` }) }
  await page.getByRole('button', { name: 'Go back' }).click()
  eq((await orderOf(buyer, oid)).status, 'delivered', 'still waiting after Go back')
  await card.getByRole('button', { name: "Everything's OK" }).click()
  await page.getByRole('button', { name: "Yes, everything's OK" }).click()
  await text(page, /All done/, 25000)

  // The payout was released at once, even though the 5-day hold had only just started.
  const after = await orderOf(buyer, oid)
  eq(after.status, 'confirmed'); eq(after.payout_status, 'paid')
  const note = await until(() => notices(seller), (n) => n.some((x) => /everything's OK/i.test(x.title || '')), { what: 'the seller was told in the app' })
  match(note.find((x) => /everything's OK/i.test(x.title || '')).body, /payout was released/)
  const bal = (await me(seller)).balance
  ok(bal > 0, 'seller balance was credited: ' + bal)
  // A claim can't be opened after accepting.
  const claim = await call('/api/claims', { method: 'POST', token: buyer.token, json: { order_id: oid, reason: 'other', description: 'Changed my mind after accepting' } })
  eq(claim.status, 409)
})

test("accept item: 'I have a problem' goes straight to the claim form, and the payout waits", { quick: true, quickMobile: true, timeout: 200000 }, async (t) => {
  const seller = await t.user('acc67pseller'), buyer = await t.user('acc67pbuyer')
  const oid = await delivered(seller, buyer, `E2E ${word(t, 'prb')} tin lantern`)
  const page = await t.page(buyer)
  await goto(page, t.base, '/account/orders/' + oid)
  const card = page.locator('[data-testid="accept-card"]')
  await card.waitFor({ timeout: 25000 })
  await card.getByRole('button', { name: 'I have a problem' }).click()
  await text(page, /Open a Buyer Protection claim/, 25000)
  eq((await orderOf(buyer, oid)).status, 'delivered', 'nothing is confirmed by looking at the form')
})

test('new seller guards: 5-day hold, 2-day hold once trusted, $250 cap on create and edit, and the admin override', { quick: true, quickMobile: false, timeout: 240000 }, async (t) => {
  const seller = await t.user('grd67seller'), buyer = await t.user('grd67buyer'), trusted = await t.user('grd67trusted', { limitsLifted: true })
  const msg = 'New sellers can list items up to $250. This limit lifts after your first 3 completed sales.'
  // Price cap: $250.00 is fine, one cent over is not; the same for an edit.
  const over = await call('/api/lots', { method: 'POST', token: seller.token, json: { title: 'E2E too pricey', description: 'x'.repeat(30), category: 'home', listing_type: 'fixed', starting_bid: 25001, shipping_type: 'free', image_keys: (await uploadPhoto(seller.token)).key } })
  eq(over.status, 400); eq(over.data.error, msg)
  const okId = await createLot(seller, { title: `E2E ${word(t, 'cap')} edge`, starting_bid: 25000 })
  const edit = await call('/api/lots/' + okId, { method: 'PUT', token: seller.token, json: { starting_bid: 30000 } })
  eq(edit.status, 400); eq(edit.data.error, msg)
  const small = await call('/api/lots/' + okId, { method: 'PUT', token: seller.token, json: { starting_bid: 20000 } })
  ok(small.ok, 'a lower price still saves: ' + JSON.stringify(small.data).slice(0, 100))
  // An admin lifts the limit for this seller, then restores it.
  const lift = await admin('/api/admin/users/' + seller.id + '/seller-limits', { method: 'POST', json: { lifted: true } })
  eq(lift.status, 200); eq(lift.data.seller_limits_lifted, 1)
  const big = await call('/api/lots/' + okId, { method: 'PUT', token: seller.token, json: { starting_bid: 30000 } })
  ok(big.ok, 'lifted: a $300 price saves ' + JSON.stringify(big.data).slice(0, 100))
  const back = await admin('/api/admin/users/' + seller.id + '/seller-limits', { method: 'POST', json: { lifted: false } })
  eq(back.data.seller_limits_lifted, 0)
  const again = await call('/api/lots/' + okId, { method: 'PUT', token: seller.token, json: { starting_bid: 31000 } })
  eq(again.status, 400)
  // A seller with the limits lifted lists above the cap at once.
  const hi = await createLot(trusted, { title: `E2E ${word(t, 'hi')} sideboard`, starting_bid: 90000 })
  ok(hi, 'a trusted seller lists $900')

  // Timing. A new seller's order is still held 3 days after delivery and released at 5; a trusted seller's is released at 2.
  const o1 = await delivered(seller, buyer, `E2E ${word(t, 'tm1')} new seller`)
  const o2 = await delivered(trusted, buyer, `E2E ${word(t, 'tm2')} trusted seller`)
  eq((await orderOf(buyer, o2)).hold_days, 2)
  await ageDelivery(o1, 3 * DAY); await ageDelivery(o2, 3 * DAY)
  eq((await orderOf(buyer, o1)).status, 'delivered', 'new seller: still held at 3 days')
  eq((await orderOf(buyer, o2)).status, 'confirmed', 'trusted seller: confirmed automatically after 2 days')
  await ageDelivery(o1, 2 * DAY + 60)
  eq((await orderOf(buyer, o1)).status, 'confirmed', 'new seller: confirmed automatically after 5 days')
  const told = await until(() => notices(seller), (n) => n.some((x) => /automatically/i.test(x.title || '')), { what: 'seller told about the automatic confirmation' })
  ok(told.length > 0)
})
