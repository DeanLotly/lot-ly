import { test } from '../lib/harness.mjs'
import { createLot, call, getLot, orders } from '../lib/api.mjs'
import { goto, text, ok, eq, match, until, overflow, waitBody } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Feature 62: Save for later, quantity above 1, and a cart price-drop notice.
const shotsDir = () => {
  const d = process.env.F62_SHOTS || '/workspace/lot-ly-notes/f62/shots'
  mkdirSync(d, { recursive: true })
  return d
}

test('cart: save for later, quantity above 1, and a price-drop notice', { quick: true, quickMobile: true, timeout: 300000 }, async (t) => {
  const seller = await t.user('f62seller')
  const buyer = await t.user('f62buyer')
  const word = `E2ESave${t.run}${t.project}${t.attempt}`
  const sh = shotsDir()
  const lamp = await createLot(seller, { title: `${word} oak lamp`, starting_bid: 3000 })
  const mugs = await createLot(seller, { title: `${word} stone mugs`, starting_bid: 1500, quantity: 5 })
  const stool = await createLot(seller, { title: `${word} oak stool`, starting_bid: 4000 })

  // 1. A guest can add to the cart, but Save for later asks them to sign in.
  const page = await t.page(null)
  await goto(page, t.base, '/item/' + lamp)
  await text(page, new RegExp(`${word} oak lamp`))
  await page.locator('.btn-add-cart').click()
  await page.getByRole('button', { name: /In your cart/ }).waitFor({ timeout: 10000 })
  await goto(page, t.base, '/cart')
  await text(page, /Sign in or create an account/)
  await page.getByRole('button', { name: 'Save for later' }).click()
  await text(page, /Sign in to check out/)
  if (sh) await page.screenshot({ path: sh + `/guest-save-signin-${t.project}.png`, fullPage: true })

  // 2. Sign in, then save the lamp for later and move it back.
  await page.evaluate((tok) => localStorage.setItem('lotly-token', tok), buyer.token)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await until(async () => (await call('/api/cart', { token: buyer.token })).data.count, (n) => n === 1, { what: 'guest cart merged' })
  await goto(page, t.base, '/cart')
  await text(page, new RegExp(`${word} oak lamp`))
  await page.getByRole('button', { name: 'Save for later' }).click()
  await text(page, /Saved for later/)
  await text(page, /Your cart is empty. Items you saved for later are below/)
  eq((await call('/api/cart', { token: buyer.token })).data.count, 0, 'saved items are not in the cart count')
  const quoted = (await call('/api/cart/quote', { token: buyer.token })).data
  eq(quoted.saved.length, 1)
  eq(quoted.totals.item_count, 0)
  eq(quoted.totals.total, 0)
  if (sh) await page.screenshot({ path: sh + `/saved-for-later-${t.project}.png`, fullPage: true })
  await page.getByRole('button', { name: 'Move to cart' }).click()
  await until(async () => (await call('/api/cart', { token: buyer.token })).data.count, (n) => n === 1, { what: 'moved back to the cart' })
  await text(page, /Check out · \$/)

  // 3. A listing with stock above 1 gets a quantity stepper, capped at what's left.
  await call('/api/cart/items', { method: 'POST', token: buyer.token, json: { lot_id: mugs } })
  await goto(page, t.base, '/cart')
  await text(page, new RegExp(`${word} stone mugs`))
  const raise = page.getByRole('button', { name: /Raise quantity of/ })
  await raise.waitFor({ timeout: 15000 })
  await raise.click()
  await until(async () => (await call('/api/cart', { token: buyer.token })).data, (d) => {
    const row = (d.items || []).find((i) => i.lot_id === mugs)
    return row && row.qty === 2
  }, { what: 'quantity is 2' })
  await waitBody(page, /\$15\.00 each/)
  const over = await call('/api/cart/items/' + mugs + '/qty', { method: 'POST', token: buyer.token, json: { qty: 9 } })
  eq(over.status, 409)
  match(over.data.error, /Only 5 left/)
  const classic = await call('/api/cart/items/' + lamp + '/qty', { method: 'POST', token: buyer.token, json: { qty: 2 } })
  eq(classic.status, 400)
  match(classic.data.error, /one at a time/)
  if (sh) await page.screenshot({ path: sh + `/cart-quantity-${t.project}.png`, fullPage: true })
  if (t.mobile) { const o = await overflow(page); ok(o.over <= 1, 'no sideways scroll: ' + JSON.stringify(o)) }

  // 4. Checkout charges for two mugs and leaves three in stock. The lamp stays in the cart if we... actually both are in the cart.
  // Check out both the lamp (qty 1) and the mugs (qty 2): item_count 3, stock on mugs becomes 3.
  const quote = (await call('/api/cart/quote', { token: buyer.token })).data
  eq(quote.totals.item_count, 3)
  eq(quote.groups[0].items.find((i) => i.id === mugs).qty, 2)
  await page.getByRole('button', { name: /^Check out · \$/ }).click()
  await page.getByText('Checkout', { exact: true }).first().waitFor({ state: 'visible', timeout: 20000 })
  await waitBody(page, /× 2/)
  await page.getByPlaceholder('Full name').fill('E2E Buyer')
  await page.getByPlaceholder('Address line 1').fill('12 Market St')
  await page.getByPlaceholder('City').fill('Portland')
  await page.getByPlaceholder('State').fill('OR')
  await page.getByPlaceholder('ZIP').fill('97201')
  if (sh) await page.screenshot({ path: sh + `/checkout-qty-${t.project}.png`, fullPage: true })
  await page.getByRole('button', { name: /^Place (an )?order · \$/ }).click()
  await page.getByText('Checkout', { exact: true }).waitFor({ state: 'detached', timeout: 25000 })
  const made = await until(() => orders(buyer), (o) => o.length >= 1, { what: 'order placed' })
  eq(made.length, 1)
  eq(made[0].item_count, 3)
  eq(made[0].source, 'cart')
  const mugLine = (made[0].items || []).find((i) => i.id === mugs || i.lot_id === mugs || i.title && i.title.includes('stone mugs'))
  if (mugLine && mugLine.quantity != null) eq(mugLine.quantity, 2)
  eq((await getLot(mugs)).quantity, 3, 'three mugs left')
  eq((await getLot(lamp)).status, 'sold')
  eq((await call('/api/cart', { token: buyer.token })).data.count, 0)

  // 5. A price drop on an item in the cart (and one saved for later) sends one in-app notice, no email.
  const addStool = await call('/api/cart/items', { method: 'POST', token: buyer.token, json: { lot_id: stool } })
  eq(addStool.status, 200)
  const tiny = await call('/api/lots/' + stool, { method: 'PUT', token: seller.token, json: { price: '39.50' } })
  eq(tiny.status, 200)
  const big = await call('/api/lots/' + stool, { method: 'PUT', token: seller.token, json: { price: '28.00' } })
  eq(big.status, 200); eq(big.data.price_dropped, true)
  const notes = await until(() => call('/api/notifications', { token: buyer.token }).then((x) => x.data), (d) => JSON.stringify(d).includes('in your cart'), { what: 'cart price_drop notification' })
  const list = (notes.notifications || notes.items || []).filter((n) => n.type === 'price_drop')
  eq(list.length, 1, 'the tiny drop sent nothing, the real drop sent one notice')
  ok(/in your cart dropped from \$39\.50 to \$28\.00/.test(list[0].body), 'body: ' + list[0].body)
  eq(list[0].link, '/cart')
  // A second edit to the same price is de-duplicated.
  const again = await call('/api/lots/' + stool, { method: 'PUT', token: seller.token, json: { price: '40.00' } })
  eq(again.status, 200)
  const same = await call('/api/lots/' + stool, { method: 'PUT', token: seller.token, json: { price: '28.00' } })
  eq(same.status, 200)
  const after = (await call('/api/notifications', { token: buyer.token })).data
  const drops = (after.notifications || after.items || []).filter((n) => n.type === 'price_drop')
  eq(drops.length, 1, 'the same new price does not send a second notice')
  await goto(page, t.base, '/cart')
  await waitBody(page, /\$28\.00/)
  if (sh) await page.screenshot({ path: sh + `/cart-price-drop-${t.project}.png`, fullPage: true })
})
