import { test } from '../lib/harness.mjs'
import { createLot, call, orders, orderOf, buyNow, ADDRESS, getLot } from '../lib/api.mjs'
import { goto, ok, eq, match, until, waitBody, bodyText } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Feature 44: saved addresses, seller shipping presets, requirement warning, buyer track-record chip.
let bust = 0
const shots = () => { const d = process.env.F44_SHOTS; if (d) mkdirSync(d, { recursive: true }); return d }
const word = (t, p) => p + t.run.replace(/[^a-z0-9]+/g, '').slice(0, 6) + t.project[0] + t.attempt
const bid = (u, lotId, amount) => call('/api/bids', { method: 'POST', token: u.token, json: { lot_id: lotId, amount } })
const setReq = (seller, body) => call('/api/seller-settings', { method: 'PUT', token: seller.token, json: body })
const auction = (seller, title, extra = {}) => createLot(seller, { title, listing_type: 'auction', starting_bid: 1000, duration_hours: 24, ...extra })
const fillAddr = async (scope, a) => {
  await scope.getByPlaceholder('Full name').fill(a.name)
  await scope.getByPlaceholder('Address line 1').fill(a.line1)
  await scope.getByPlaceholder('City').fill(a.city)
  await scope.getByPlaceholder('State').fill(a.state)
  await scope.getByPlaceholder('ZIP').fill(a.zip)
}

test('saved addresses: validation, label, default, edit, delete, checkout pre-fill and switch, seller sees ship-to only when paid', { quick: true, quickMobile: true, timeout: 300000 }, async (t) => {
  const seller = await t.user('adseller'), buyer = await t.user('adbuyer')
  const w = word(t, 'adrz')
  const sh = shots()
  const page = await t.page(buyer)
  await goto(page, t.base, '/account/addresses')
  const book = page.locator('.address-book')
  await book.waitFor({ state: 'visible', timeout: 25000 })
  await book.getByText('No saved addresses yet').waitFor({ timeout: 15000 })

  // Validation: a made-up state and a short ZIP are caught in the form, before anything is sent.
  await book.getByRole('button', { name: 'Add address' }).click()
  const editor = page.locator('.address-editor')
  await fillAddr(editor, { name: 'Ada Buyer', line1: '12 Market St', city: 'Portland', state: 'Narnia', zip: '97' })
  await editor.getByLabel('Address label').fill('Home')
  await editor.getByRole('button', { name: 'Save address' }).click()
  await editor.getByText(/Use a US state/).waitFor({ timeout: 10000 })
  await editor.getByText(/Use 5 digits, or ZIP\+4/).waitFor({ timeout: 10000 })
  eq((await call('/api/addresses', { token: buyer.token })).data.addresses.length, 0, 'nothing saved while invalid')
  // The server enforces the same rules for anything that skips the form.
  const bad = await call('/api/addresses', { method: 'POST', token: buyer.token, json: { name: 'X', line1: '1 A St', city: 'Y', state: 'ZZ', zip: '97201' } })
  eq(bad.status, 400); eq(bad.data.field, 'state')
  if (sh) await page.screenshot({ path: sh + `/address-validation-${t.project}.png` })

  // Valid: "oregon" and a ZIP+4 without the hyphen are normalized; the first address becomes the default.
  await editor.getByPlaceholder('State').fill('oregon')
  await editor.getByPlaceholder('State').blur()
  eq(await editor.getByPlaceholder('State').inputValue(), 'OR')
  await editor.getByPlaceholder('ZIP').fill('972011234')
  await editor.getByPlaceholder('ZIP').blur()
  eq(await editor.getByPlaceholder('ZIP').inputValue(), '97201-1234')
  await editor.getByRole('button', { name: 'Save address' }).click()
  const homeCard = book.locator('.address-card', { hasText: 'Home' })
  await homeCard.waitFor({ timeout: 15000 })
  match(await homeCard.innerText(), /Default address/); match(await homeCard.innerText(), /Portland, OR, 97201-1234/)

  // A second address; make it the default; edit the first; deleting the default promotes the other.
  await book.getByRole('button', { name: 'Add address' }).click()
  const ed2 = page.locator('.address-editor')
  await fillAddr(ed2, { name: 'Ada Buyer', line1: '5 Pine Ave', city: 'Seattle', state: 'WA', zip: '98101' })
  await ed2.getByLabel('Address label').fill('Work')
  await ed2.getByRole('button', { name: 'Save address' }).click()
  const workCard = book.locator('.address-card', { hasText: 'Work' })
  await workCard.waitFor({ timeout: 15000 })
  eq(await workCard.getAttribute('data-default'), '0')
  await workCard.getByRole('button', { name: 'Make default' }).click()
  await until(() => workCard.getAttribute('data-default'), (v) => v === '1', { what: 'work becomes default' })
  await book.locator('.address-card', { hasText: 'Home' }).getByRole('button', { name: /^Edit address/ }).click()
  const ed3 = page.locator('.address-editor')
  await ed3.getByPlaceholder('City').fill('Salem')
  await ed3.getByRole('button', { name: 'Save address' }).click()
  await book.locator('.address-card', { hasText: 'Salem' }).waitFor({ timeout: 15000 })
  if (sh) { await book.evaluate((e) => e.scrollIntoView({ block: 'start' })); await page.screenshot({ path: sh + `/addresses-list-${t.project}.png` }) }

  // Checkout: the default (Work) is pre-selected; switching to Home uses that address on the order.
  const lotId = await createLot(seller, { title: `E2E ${w} lamp`, starting_bid: 3000, shipping_type: 'flat', shipping_cents: 400 })
  await goto(page, t.base, '/item/' + lotId)
  await page.getByRole('button', { name: 'Buy', exact: true }).click()
  const group = page.getByRole('radiogroup', { name: 'Saved addresses' })
  await group.waitFor({ state: 'visible', timeout: 20000 })
  const picked = group.locator('.saved-addr.is-picked')
  match(await picked.innerText(), /Work/); match(await picked.innerText(), /Default/)
  await group.locator('.saved-addr', { hasText: 'Salem' }).click()
  match(await group.locator('.saved-addr.is-picked').innerText(), /Salem/)
  // "Use a new address" shows the form, and a bad ZIP is caught before the order is placed.
  await group.getByText('Use a new address').click()
  await fillAddr(page.locator('.address-fields'), { name: 'Ada', line1: '1 A St', city: 'Reno', state: 'NV', zip: '8950' })
  await page.getByRole('button', { name: /^(Confirm|Continue to payment) ·/ }).click()
  await page.getByText(/Use 5 digits, or ZIP\+4/).first().waitFor({ timeout: 10000 })
  eq((await orders(buyer)).length, 0, 'no order from an invalid address')
  if (sh) await page.screenshot({ path: sh + `/checkout-addresses-${t.project}.png` })
  await group.locator('.saved-addr', { hasText: 'Salem' }).click()
  await page.getByRole('button', { name: /^(Confirm|Continue to payment) ·/ }).click()
  await page.getByText('Checkout', { exact: true }).waitFor({ state: 'detached', timeout: 20000 })
  const ord = (await orders(buyer)).find((o) => o.lot_id === lotId)
  ok(ord, 'order exists'); eq(ord.ship_city, 'Salem'); eq(ord.ship_state, 'OR')
  // A paid order shows the ship-to to its seller; nobody else (here: another member) can read the order at all.
  const so = await orderOf(seller, ord.id)
  eq(so.ship_address.line1, '12 Market St'); eq(so.ship_address.zip, '97201-1234')
  const stranger = await t.user('adstranger')
  eq((await call('/api/orders/' + ord.id, { token: stranger.token })).status, 403)
  // Deleting the default hands the role on.
  await goto(page, t.base, '/account/addresses')
  await book.waitFor({ state: 'visible', timeout: 25000 })
  page.once('dialog', (d) => d.accept())
  await book.locator('.address-card', { hasText: 'Work' }).getByRole('button', { name: /^Delete address/ }).click()
  await until(() => call('/api/addresses?_=' + (++bust), { token: buyer.token }), (r) => r.data.addresses.length === 1 && r.data.addresses[0].is_default === 1, { what: 'default promoted' })
})

test('shipping presets: manage, pick in the listing form, apply in bulk, ship-from stays private', { quick: true, quickMobile: true, timeout: 300000 }, async (t) => {
  const seller = await t.user('psseller'), bidder = await t.user('psbidder'), shopper = await t.user('psshopper')
  const w = word(t, 'prsz')
  t.allowErrors(/status of 400.*\/api\/shipping-presets/)
  const sh = shots()
  const sp = await t.page(seller)
  await goto(sp, t.base, '/account/settings')
  const card = sp.locator('.shipping-presets')
  await card.waitFor({ state: 'visible', timeout: 25000 })
  await card.locator('.preset-empty').waitFor({ timeout: 15000 })
  await card.getByRole('button', { name: 'Add preset' }).click()
  const form = card.locator('.preset-form')
  // A made-up ZIP is refused with a plain message.
  await form.locator('input[name="preset_name"]').fill(`Est ${w}`)
  await form.getByRole('radio', { name: 'Medium' }).click()
  await form.locator('select[name="preset_handling"]').selectOption('2')
  await form.locator('input[name="preset_zip"]').fill('9720')
  await form.locator('select[name="preset_mode"]').selectOption('calculated')
  await form.getByRole('button', { name: 'Save preset' }).click()
  await form.locator('.preset-error').waitFor({ timeout: 10000 })
  match(await form.locator('.preset-error').innerText(), /5 digits/)
  await form.locator('input[name="preset_zip"]').fill('97201')
  if (sh) { await card.evaluate((e) => e.scrollIntoView({ block: 'start' })); await sp.screenshot({ path: sh + `/preset-form-${t.project}.png` }) }
  await form.getByRole('button', { name: 'Save preset' }).click()
  const row = card.locator('.preset-row', { hasText: `Est ${w}` })
  await row.waitFor({ timeout: 15000 })
  match(await row.innerText(), /Calculated \(estimate \$9\.00\)/); match(await row.innerText(), /12×10×8 in/); match(await row.innerText(), /From 97201/)
  const presets = (await call('/api/shipping-presets', { token: seller.token })).data.presets
  const est = presets.find((p) => p.name === `Est ${w}`)
  ok(est && est.price_cents === 900 && est.handling_days === 2, JSON.stringify(est))
  const flatR = await call('/api/shipping-presets', { method: 'POST', token: seller.token, json: { name: `Flat ${w}`, size_class: 'small', price: 4.5, handling_days: 1, ship_from_zip: '97201' } })
  ok(flatR.ok, JSON.stringify(flatR.data)); const flat = flatR.data.preset
  eq((await call('/api/shipping-presets', { method: 'POST', token: seller.token, json: { name: `est ${w}`, size_class: 'small', price: 1 } })).status, 409, 'names are unique ignoring case')

  // Listings: two fixed price, one auction with a bid, one local pickup.
  const mk = (title, extra) => createLot(seller, { title: `E2E ${w} ${title}`, starting_bid: 2000, shipping_type: 'flat', shipping_cents: 100, ...extra })
  const lotA = await mk('alpha'), lotB = await mk('bravo')
  const lotC = await auction(seller, `E2E ${w} charlie`, { shipping_type: 'flat', shipping_cents: 100 })
  const lotD = await mk('delta', { shipping_type: 'pickup', pickup_city: 'Portland' })
  ok((await bid(bidder, lotC, 15)).ok, 'bid on the auction')
  // Create with a preset id through the API: values are copied.
  const lotE = await mk('echo', { shipping_preset_id: flat.id })
  const e = await getLot(lotE, seller.token)
  eq(e.shipping_cents, 450); eq(e.handling_days, 1); eq(e.package_preset, 'small'); eq(e.ship_from_zip, '97201'); eq(e.shipping_preset_id, flat.id)

  // Bulk apply in My listings.
  await goto(sp, t.base, '/account/listings')
  for (const n of ['alpha', 'bravo', 'charlie', 'delta']) await sp.getByRole('checkbox', { name: `Select E2E ${w} ${n}` }).waitFor({ timeout: 25000 })
  for (const n of ['alpha', 'bravo', 'charlie', 'delta']) await sp.getByRole('checkbox', { name: `Select E2E ${w} ${n}` }).check()
  await sp.locator('.bulk-preset-btn').click()
  const panel = sp.locator('.bulk-preset')
  await panel.waitFor({ timeout: 15000 })
  await panel.getByLabel('Shipping preset').selectOption(est.id)
  if (sh) { await panel.evaluate((e2) => e2.scrollIntoView({ block: 'center' })); await sp.screenshot({ path: sh + `/bulk-preset-${t.project}.png` }) }
  await panel.locator('.bulk-preset-apply').click()
  await waitBody(sp, /already has bids/)
  await waitBody(sp, /local pickup/)
  const a = await getLot(lotA, seller.token), b = await getLot(lotB, seller.token), c = await getLot(lotC, seller.token), d = await getLot(lotD, seller.token)
  for (const x of [a, b]) { eq(x.shipping_cents, 900); eq(x.shipping_calc, 'placeholder'); eq(x.package_preset, 'medium'); eq(x.handling_days, 2); eq(x.ship_from_zip, '97201'); eq(x.shipping_preset_id, est.id) }
  eq(c.shipping_cents, 100, 'auction with bids is skipped'); eq(d.shipping_type, 'pickup', 'pickup is skipped')

  // Listing form: the picker fills the shipping fields.
  await goto(sp, t.base, '/account/listings')
  await sp.getByRole('button', { name: 'List an item' }).click()
  const dlg = sp.getByRole('dialog', { name: 'Create listing' })
  await dlg.waitFor({ timeout: 15000 })
  const picker = dlg.locator('#shipping-preset-select')
  await picker.waitFor({ timeout: 15000 })
  await picker.selectOption(flat.id)
  eq(await dlg.getByPlaceholder('Shipping $').inputValue(), '4.5')
  match(await dlg.locator('.preset-picked').innerText(), /Small · 8×6×4 in/)
  await picker.selectOption(est.id)
  eq(await dlg.getByPlaceholder('Shipping $').inputValue(), '9')
  match(await dlg.locator('.preset-picked').innerText(), /estimate until USPS rates are live/)
  await dlg.locator('.preset-picker').evaluate((e2) => e2.scrollIntoView({ block: 'center' }))
  if (sh) await sp.screenshot({ path: sh + `/listing-form-preset-${t.project}.png` })
  // Typing a different shipping price takes the preset off.
  await dlg.getByPlaceholder('Shipping $').fill('12')
  eq(await picker.inputValue(), '')
  await dlg.getByRole('button', { name: '×' }).click()

  // Update the preset and carry it to the listings that use it; deleting it unlinks without changing them.
  const up = await call('/api/shipping-presets/' + est.id, { method: 'PUT', token: seller.token, json: { price: 11, apply_to_linked: true } })
  eq(up.status, 200); eq(up.data.updated.length, 2)
  eq((await getLot(lotA, seller.token)).shipping_cents, 1100)
  const del = await call('/api/shipping-presets/' + est.id, { method: 'DELETE', token: seller.token })
  eq(del.data.unlinked, 2)
  const a2 = await getLot(lotA, seller.token); eq(a2.shipping_cents, 1100); eq(a2.shipping_preset_id, null)

  // Buyers see the shipping price and handling time, never the seller's ship-from ZIP or preset.
  const pub = await getLot(lotE, shopper.token)
  eq(pub.shipping_cents, 450); eq(pub.ship_from_zip, undefined); eq(pub.shipping_preset_id, undefined)
  const anon = (await call('/api/lots/' + lotE + '?fresh=1&_=' + (++bust))).data.lot
  eq(anon.ship_from_zip, undefined)
  eq((await call('/api/shipping-presets', { token: shopper.token })).data.presets.length, 0, 'presets are private')
})

test('requirement warning and buyer track-record chip', { quick: true, quickMobile: true, timeout: 300000 }, async (t) => {
  const seller = await t.user('rwseller'), fresh1 = await t.user('rwfresh', { fresh: true }), plain = await t.user('rwplain'), watcher = await t.user('rwwatcher')
  const w = word(t, 'rwnz')
  const sh = shots()
  const big = await auction(seller, `E2E ${w} big auction`, { starting_bid: 3000 })
  const small = await auction(seller, `E2E ${w} small auction`, { starting_bid: 500 })
  const fixed = await createLot(seller, { title: `E2E ${w} fixed vase`, starting_bid: 3000 })
  ok((await setReq(seller, { req_verified_email: true, req_prior_purchase: true, req_bid_threshold: '20' })).ok)

  // An unverified new account sees both steps, in plain words.
  const fp = await t.page(fresh1)
  await goto(fp, t.base, '/item/' + big)
  const notice = fp.locator('.bid-notice')
  await notice.waitFor({ state: 'visible', timeout: 25000 })
  const txt = await notice.innerText()
  match(txt, /Before you bid/); match(txt, /on bids over \$20\.00 to have a verified email and at least one completed purchase/)
  match(txt, /Verify your email/); match(txt, /Complete one purchase/)
  ok(!/strike|unpaid|block|banned/i.test(txt), 'wording stays gentle: ' + txt)
  await notice.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  if (sh) await fp.screenshot({ path: sh + `/requirement-notice-${t.project}.png` })
  // A verified member with no purchase yet only sees the purchase step.
  const pp = await t.page(plain)
  await goto(pp, t.base, '/item/' + big)
  await pp.locator('.bid-notice').waitFor({ state: 'visible', timeout: 25000 })
  const t2 = await pp.locator('.bid-notice').innerText()
  match(t2, /at least one completed purchase/); ok(!/verified email/.test(t2), t2)
  // Nothing on a buy-now listing, and nothing for the seller.
  await goto(pp, t.base, '/item/' + fixed)
  await bodyText(pp)
  await pp.getByRole('button', { name: 'Buy', exact: true }).waitFor({ timeout: 20000 })
  eq(await pp.locator('.bid-notice').count(), 0)
  const sp = await t.page(seller)
  await goto(sp, t.base, '/item/' + big)
  await sp.getByText(/Bid history|No bids yet|Edit/).first().waitFor({ timeout: 20000 })
  eq(await sp.locator('.bid-notice').count(), 0)
  // The server still refuses the bid itself.
  const refused = await bid(fresh1, big, 40)
  eq(refused.status, 403); eq(refused.data.code, 'verify_email')
  // Strike-only gating is never mentioned: with only that rule on, there is no notice at all.
  ok((await setReq(seller, { req_verified_email: false, req_prior_purchase: false, req_unpaid_block: true })).ok)
  eq((await call('/api/lots/' + big + '/bid-notice', { token: fresh1.token })).data.notice, null)
  ok((await setReq(seller, { req_unpaid_block: false })).ok)

  // Track record: the seller sees it beside bids and offers; the bidder and others never do.
  ok((await bid(plain, small, 12)).ok)
  ok((await call('/api/offers', { method: 'POST', token: watcher.token, json: { lot_id: fixed, amount: 25 } })).ok)
  await goto(sp, t.base, '/item/' + small)
  const chip = sp.locator('.bid-history .buyer-chip').first()
  await chip.waitFor({ state: 'visible', timeout: 25000 })
  const ct = await chip.innerText()
  match(ct, /0 purchases/); match(ct, /Member since/); match(ct, /No unpaid orders/)
  await chip.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  if (sh) await sp.screenshot({ path: sh + `/bid-chip-${t.project}.png` })
  await goto(sp, t.base, '/account/offers')
  const ochip = sp.locator('.buyer-chip').first()
  await ochip.waitFor({ state: 'visible', timeout: 25000 })
  match(await ochip.innerText(), /0 purchases · Member since/)
  await ochip.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  if (sh) await sp.screenshot({ path: sh + `/offer-chip-${t.project}.png` })
  await goto(pp, t.base, '/item/' + small)
  await pp.getByText(/Bid history/).first().waitFor({ timeout: 20000 })
  eq(await pp.locator('.buyer-chip').count(), 0, "a bidder doesn't see chips")
  eq((await call('/api/lots/' + small + '/bids', { token: watcher.token })).data.bids.some((x) => x.buyer_record), false)
})
