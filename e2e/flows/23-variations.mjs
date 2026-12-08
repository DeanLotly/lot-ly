import { test } from '../lib/harness.mjs'
import { createLot, call, getLot, upload, orders, orderAction, ADDRESS } from '../lib/api.mjs'
import { goto, ok, eq, match, until, waitBody } from '../lib/ui.mjs'
import { checkoutDialog } from './03-buy-ship-review.mjs'
import { mkdirSync } from 'node:fs'

// Feature 41: multi-quantity listings and variations.
let bust = 0
const fresh = (u, token) => call(u + (u.includes('?') ? '&' : '?') + 'fresh=1&_=' + (++bust), { token }).then((r) => r.data)
const shots = () => { const d = process.env.F41_SHOTS; if (d) mkdirSync(d, { recursive: true }); return d }
const buy = (u, json) => call('/api/purchase', { method: 'POST', token: u.token, json: { address: ADDRESS, ...json } })
const notes = (u) => call('/api/notifications', { token: u.token }).then((r) => (r.data.notifications || r.data.items || []))

test('stock: concurrent buyers never oversell, cancel restocks, sold out leaves search, classic lots unchanged', { quick: true }, async (t) => {
  const seller = await t.user('stseller'), a = await t.user('stbuyera'), b = await t.user('stbuyerb')
  const tag = `${t.run} ${t.project}${t.attempt}`
  const word = 'stkz' + t.run.replace(/[^a-z0-9]+/g, '').slice(0, 6) + t.project[0] + t.attempt
  // Two units, five buyers at once (light: one burst of five requests).
  const id = await createLot(seller, { title: `E2E ${word} stock mugs`, quantity: 2, starting_bid: 1200 })
  let lot = await fresh('/api/lots/' + id, seller.token).then((d) => d.lot)
  eq(lot.quantity, 2); eq(lot.stocked, true)
  const racers = await Promise.all([a, b, a, b, a].map((u) => buy(u, { lot_id: id, quantity: 1 })))
  eq(racers.filter((r) => r.status === 200).length, 2, 'exactly two buyers got one: ' + racers.map((r) => r.status).join(','))
  ok(racers.filter((r) => r.status !== 200).every((r) => r.status === 409 && r.data.code === 'out_of_stock'), 'the rest were told it sold out: ' + racers.map((r) => r.status + ':' + (r.data && r.data.code || r.data && r.data.error || '')).join(','))
  lot = await fresh('/api/lots/' + id, seller.token).then((d) => d.lot)
  eq(lot.quantity, 0); eq(lot.status, 'sold'); eq(lot.sold_out, true)
  const mine = [...(await orders(a)), ...(await orders(b))].filter((o) => o.lot_id === id)
  eq(mine.length, 2, 'two orders, no oversell')
  ok(mine.every((o) => o.quantity === 1 && o.amount === 1200), 'one unit each at $12')
  const search = await fresh('/api/lots?q=' + encodeURIComponent(word), a.token)
  ok(!(search.lots || []).some((l) => l.id === id), 'a sold-out listing is not in search')
  // The seller cancels one: the unit comes back and the listing is on sale again.
  const cancel = await orderAction(seller, mine[0].id, 'cancel', { reason: 'out_of_stock' })
  ok(cancel.ok, 'seller cancels: ' + JSON.stringify(cancel.data).slice(0, 160))
  lot = await fresh('/api/lots/' + id, seller.token).then((d) => d.lot)
  eq(lot.quantity, 1, 'restocked'); eq(lot.status, 'active')
  ok((await fresh('/api/lots?q=' + encodeURIComponent(word), a.token)).lots.some((l) => l.id === id), 'back in search')
  // Asking for more than is left fails cleanly; auctions refuse stock.
  const over = await buy(b, { lot_id: id, quantity: 2 })
  eq(over.status, 409); eq(over.data.code, 'out_of_stock')
  const auc = await call('/api/lots', { method: 'POST', token: seller.token, json: { title: `E2E Stock auction ${tag}`, description: 'Auction that tries to sell several units.', category: 'home', condition: 'good', listing_type: 'auction', starting_bid: 1000, quantity: 3, image_keys: await upload(seller.token) } })
  eq(auc.status, 400); match(auc.data.error, /Auctions sell a single item/)
  // A classic listing still sells exactly once.
  const classic = await createLot(seller, { title: `E2E Stock classic ${tag}`, starting_bid: 900 })
  eq((await getLot(classic, a.token)).quantity, null)
  const c = await Promise.all([buy(a, { lot_id: classic }), buy(b, { lot_id: classic })])
  eq(c.filter((r) => r.status === 200).length, 1, 'classic: one winner ' + c.map((r) => r.status).join(','))
})

test('variations: edit the grid, pick an option on an accessible radio group, buy two, see it everywhere', { timeout: 240000 }, async (t) => {
  const seller = await t.user('varseller'), buyer = await t.user('varbuyer'), offerer = await t.user('varofferer')
  const word = 'varz' + t.run.replace(/[^a-z0-9]+/g, '').slice(0, 6) + t.project[0] + t.attempt
  const title = `E2E ${word} cotton tee`
  const k1 = await upload(seller.token, [40, 90, 160]), k2 = await upload(seller.token, [170, 40, 40])
  const id = await createLot(seller, {
    title, category: 'clothing', starting_bid: 2000, image_keys: `${k1},${k2}`,
    variants: { dims: ['Size', 'Colour'], variants: [
      { opt1: 'S', opt2: 'Blue', quantity: 1 }, { opt1: 'M', opt2: 'Blue', quantity: 3, price_cents: 2500 },
      { opt1: 'M', opt2: 'Red', quantity: 0, image_key: k2 }, { opt1: 'L', opt2: 'Red', quantity: 2, image_key: k2 },
    ] },
  })
  let lot = await fresh('/api/lots/' + id, seller.token).then((d) => d.lot)
  eq(lot.quantity, 6); eq(lot.variants.length, 4); eq(lot.price_from, 2000, 'from the cheapest option')
  const v = (o1, o2) => lot.variants.find((x) => x.opt1 === o1 && x.opt2 === o2)

  // API rules: offers on a variation listing need an option; size search matches variant sizes in stock.
  const noPick = await call('/api/offers', { method: 'POST', token: offerer.token, json: { lot_id: id, amount: 15 } })
  eq(noPick.status, 400); eq(noPick.data.code, 'variant_required')
  const off = await call('/api/offers', { method: 'POST', token: offerer.token, json: { lot_id: id, amount: 15, variant_id: v('S', 'Blue').id } })
  ok(off.ok, 'offer on Size S: ' + JSON.stringify(off.data).slice(0, 160))
  const bySize = async (s) => ((await fresh(`/api/lots?q=${encodeURIComponent(word)}&size=${s}`, buyer.token)).lots || []).some((l) => l.id === id)
  ok(await bySize('L'), 'size L finds it'); ok(!(await bySize('XL')), 'size XL does not')

  // Seller: the listing form shows the grid; set S/Blue to 2 and save.
  const sp = await t.page(seller)
  const sh = shots()
  await goto(sp, t.base, '/item/' + id)
  await sp.getByRole('button', { name: 'Edit listing' }).click({ timeout: 25000 })
  const editor = sp.locator('section.stock-editor')
  await editor.waitFor({ state: 'visible', timeout: 20000 })
  eq(await editor.getByRole('checkbox', { name: /different options/ }).isChecked(), true)
  eq(await editor.locator('table.variant-grid tbody tr').count(), 6, 'every Size × Colour combination has a row')
  const qS = editor.getByLabel('Quantity for S / Blue')
  eq(await qS.inputValue(), '1')
  await qS.fill('2')
  eq(await editor.getByLabel('Price for M / Blue').inputValue(), '25.00')
  eq(await editor.getByLabel('Photo for L / Red').inputValue() !== '', true, 'L / Red keeps its photo')
  // The two combinations that were never listed (S / Red, L / Blue) default to 1; set them to 0.
  await editor.getByLabel('Quantity for S / Red').fill('0')
  await editor.getByLabel('Quantity for L / Blue').fill('0')
  await editor.evaluate((e) => e.scrollIntoView({ block: 'start' }))
  if (sh) await editor.screenshot({ path: sh + `/variations-editor-${t.project}.png` })
  await sp.getByRole('button', { name: /^(Save changes|Update listing|Save)$/ }).first().click()
  await until(() => fresh('/api/lots/' + id, seller.token).then((d) => d.lot), (l) => l.quantity === 7, { what: 'stock saved (7)' })
  lot = await fresh('/api/lots/' + id, seller.token).then((d) => d.lot)
  eq(v('S', 'Blue').quantity, 2); eq(lot.variants.length, 6)

  // Buyer: radio groups, sold-out option disabled, price and stock for the chosen option, quantity 2.
  const bp = await t.page(buyer)
  await goto(bp, t.base, '/item/' + id)
  const sizes = bp.getByRole('radiogroup', { name: /^Size/ })
  const colours = bp.getByRole('radiogroup', { name: /^Colour/ })
  await sizes.waitFor({ state: 'visible', timeout: 25000 })
  eq(await sizes.getByRole('radio').count(), 3); eq(await colours.getByRole('radio').count(), 2)
  await bp.getByRole('button', { name: 'Buy', exact: true }).click()
  await bp.locator('.variant-error[role="alert"]').waitFor({ state: 'visible' })
  match(await bp.locator('.variant-error').innerText(), /Choose size and colour first/)
  await sizes.getByRole('radio', { name: 'M', exact: true }).check({ force: true })
  ok(await colours.getByRole('radio', { name: /^Red/ }).isDisabled(), 'M / Red is sold out, so Red is disabled for M')
  await sizes.getByRole('radio', { name: 'M', exact: true }).focus()
  await bp.keyboard.press('Tab')
  await colours.getByRole('radio', { name: 'Blue', exact: true }).check({ force: true })
  const status = bp.locator('.variant-status')
  await until(() => status.innerText(), (s) => /\$25\.00/.test(s) && /3 available/.test(s), { what: 'price and stock for M / Blue' })
  await bp.getByLabel('Quantity', { exact: true }).selectOption('2')
  match(await bp.locator('body').innerText(), /Item × 2/)
  await bp.locator('.variant-picker').evaluate((e) => e.scrollIntoView({ block: 'center' }))
  if (sh) await bp.locator('.variant-picker').screenshot({ path: sh + `/variant-picker-${t.project}.png` })
  await bp.getByRole('button', { name: 'Buy 2', exact: true }).click()
  await bp.locator('.checkout-line').waitFor({ state: 'visible', timeout: 20000 })
  match(await bp.locator('.checkout-line').innerText(), /Size: M · Colour: Blue · Quantity 2 × \$25\.00/)
  if (sh) await bp.locator('[role=dialog][aria-label="Checkout"] > div').screenshot({ path: sh + `/checkout-${t.project}.png` })
  await checkoutDialog(bp)
  await bp.getByText('Checkout', { exact: true }).waitFor({ state: 'detached', timeout: 20000 })
  const ord = (await orders(buyer)).find((o) => o.lot_id === id)
  ok(ord, 'order placed'); eq(ord.quantity, 2); eq(ord.amount, 5000); eq(ord.variant_label, 'Size: M · Colour: Blue')
  eq(ord.line_label, 'Size: M · Colour: Blue × 2')
  lot = await fresh('/api/lots/' + id, seller.token).then((d) => d.lot)
  eq(v('M', 'Blue').quantity, 1); eq(lot.quantity, 5); eq(lot.status, 'active')

  // Orders page, notification, thread message, seller dashboard.
  await waitBody(bp, /Size: M · Colour: Blue × 2/)
  const n = await until(() => notes(seller), (l) => l.some((x) => x.type === 'item_sold'), { what: 'item_sold' })
  match(n.find((x) => x.type === 'item_sold').body, /\(Size: M · Colour: Blue × 2\) sold for \$50\.00/)
  await goto(bp, t.base, '/account/messages/' + encodeURIComponent(id + '.' + seller.id))
  await waitBody(bp, /Item: Size: M · Colour: Blue × 2\./)
  await goto(sp, t.base, '/account/dashboard')
  const panel = sp.locator('section.stock-panel')
  await panel.waitFor({ state: 'visible', timeout: 25000 })
  match(await panel.innerText(), new RegExp(word + '[\\s\\S]*5 left'))
  match(await panel.locator('.stock-sale').first().innerText(), /Size: M · Colour: Blue × 2\s+\$50\.00/)
  await panel.evaluate((e) => e.scrollIntoView({ block: 'center' }))
  if (sh) await panel.screenshot({ path: sh + `/dashboard-stock-${t.project}.png` })

  // The pending offer is for S / Blue; the seller accepts it and one unit of that option goes.
  const acc = await call('/api/offers/respond', { method: 'POST', token: seller.token, json: { offer_id: off.data.id, action: 'accepted' } })
  ok(acc.ok && acc.data.reserved && !acc.data.order_id, 'accepting only reserves: ' + JSON.stringify(acc.data).slice(0, 160))
  lot = await fresh('/api/lots/' + id, seller.token).then((d) => d.lot)
  eq(v('S', 'Blue').quantity, 2, 'nothing leaves stock until the buyer presses Buy')
  const bought = await call('/api/offers/buy', { method: 'POST', token: offerer.token, json: { offer_id: off.data.id } })
  ok(bought.ok && bought.data.order_id, 'buyer presses Buy: ' + JSON.stringify(bought.data).slice(0, 160))
  lot = await fresh('/api/lots/' + id, seller.token).then((d) => d.lot)
  eq(v('S', 'Blue').quantity, 1); eq(lot.current_bid, 2000, 'an offer never changes the listing price')
})
