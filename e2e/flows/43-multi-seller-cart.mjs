import { test } from '../lib/harness.mjs'
import { createLot, call, getLot, buyNow, orders } from '../lib/api.mjs'
import { goto, text, ok, eq, match, until, overflow, waitBody } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Feature 60: a cart that holds items from more than one seller.
const shotsDir = () => {
  const d = process.env.F60_SHOTS || '/workspace/lot-ly-notes/f60/shots'
  mkdirSync(d, { recursive: true })
  return d
}

const cartLabel = (page) => page.locator('.hdr-cart').first().getAttribute('aria-label')

test('multi-seller cart: add as a guest, sign in, sold items drop out, one order per seller', { quick: true, quickMobile: true, timeout: 300000 }, async (t) => {
  const s1 = await t.user('f60sellera')
  const s2 = await t.user('f60sellerb')
  const buyer = await t.user('f60buyer')
  const other = await t.user('f60other')
  const word = `E2ECart${t.run}${t.project}${t.attempt}`
  const sh = shotsDir()
  const r = await call('/api/seller-settings', { method: 'PUT', token: s1.token, json: { bundle_tiers: [{ min: 2, pct: 10 }] } })
  eq(r.status, 200, 'tiers saved')
  const a1 = await createLot(s1, { title: `${word} oak lamp`, starting_bid: 3000 })
  const a2 = await createLot(s1, { title: `${word} brass bowl`, starting_bid: 2000 })
  const b1 = await createLot(s2, { title: `${word} wool scarf`, starting_bid: 4000, shipping_type: 'flat', shipping_cents: 600 })
  const b2 = await createLot(s2, { title: `${word} tea tin`, starting_bid: 1500, shipping_type: 'flat', shipping_cents: 600 })
  const mine = await createLot(buyer, { title: `${word} my own chair`, starting_bid: 900 })

  // 1. A guest adds from the item page: the header shows a count and the cart is kept in this browser.
  const page = await t.page(null)
  await goto(page, t.base, '/item/' + a1)
  await text(page, new RegExp(`${word} oak lamp`))
  // The item page also has "Add to cart" on More from this seller tiles; use the main button.
  const addBtn = page.locator('.btn-add-cart')
  await addBtn.waitFor({ timeout: 20000 })
  const buyBtn = page.getByRole('button', { name: /^Buy/ }).first()
  const [bb, ab] = [await buyBtn.boundingBox(), await addBtn.boundingBox()]
  ok(bb && ab, 'Buy and Add to cart are both on screen')
  if (!t.mobile) ok(Math.abs(bb.y - ab.y) < 4, 'Add to cart sits next to Buy on desktop')
  await addBtn.scrollIntoViewIfNeeded()
  if (sh) await page.screenshot({ path: sh + `/item-add-to-cart-${t.project}.png` })
  await addBtn.click()
  await page.getByRole('button', { name: /In your cart/ }).waitFor({ timeout: 10000 })
  match(await cartLabel(page), /Cart, 1 item/)
  eq(JSON.parse(await page.evaluate(() => localStorage.getItem('lotly-cart') || '[]')).length, 1, 'guest cart kept in the browser')
  await page.getByRole('button', { name: /In your cart/ }).click()
  await page.waitForFunction(() => location.pathname === '/cart', null, { timeout: 15000 })
  await text(page, /Sign in or create an account/)
  await text(page, /Shipping is worked out when you sign in/)
  if (sh) await page.screenshot({ path: sh + `/cart-guest-${t.project}.png`, fullPage: true })

  // 2. Signing in merges the guest cart into the saved one.
  await page.evaluate((tok) => localStorage.setItem('lotly-token', tok), buyer.token)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await until(async () => (await call('/api/cart', { token: buyer.token })).data.count, (n) => n === 1, { what: 'guest cart merged on the server' })
  // The server can record the merge before the page receives the response and clears the browser copy.
  await until(() => page.evaluate(() => localStorage.getItem('lotly-cart')), (v) => v == null, { what: 'browser cart emptied after the merge' })
  await page.locator('.hdr-cart[aria-label*="1 item"]').waitFor({ timeout: 20000 })

  // 3. More items: one from the second seller through the page, the rest through the API.
  await goto(page, t.base, '/item/' + b1)
  await text(page, new RegExp(`${word} wool scarf`))
  await page.locator('.btn-add-cart').click()
  await page.getByRole('button', { name: /In your cart/ }).waitFor({ timeout: 10000 })
  for (const id of [a2, b2]) eq((await call('/api/cart/items', { method: 'POST', token: buyer.token, json: { lot_id: id } })).status, 200)
  const own = await call('/api/cart/items', { method: 'POST', token: buyer.token, json: { lot_id: mine } })
  eq(own.status, 400)
  match(own.data.error, /your own listing/)
  const cartApi = await call('/api/cart', { token: buyer.token })
  eq(cartApi.data.count, 4)

  // 4. Someone else buys the tea tin first.
  await buyNow(other, b2)
  await until(async () => (await getLot(b2)).status, (s) => s !== 'active', { what: 'tea tin sold' })

  // 5. The cart page: sold item removed with a note; groups by seller with subtotal, shipping and a grand total.
  await goto(page, t.base, '/cart')
  await text(page, /Your cart/)
  await text(page, new RegExp(`${word} tea tin sold, so we took it out of your cart`), 20000)
  await text(page, /Bundle discount \(10%\)/)
  await waitBody(page, /Total\s+\$/)
  const groups = page.locator('.cart-group')
  eq(await groups.count(), 2, 'one group per seller')
  const body = (await page.locator('.cart-page').innerText()).replace(/\s+/g, ' ')
  match(body, /Subtotal \$50\.00/, 'seller A subtotal')
  match(body, /−\$5\.00/, 'seller A bundle discount')
  match(body, /Combined shipping Free/, 'seller A shipping')
  match(body, /Subtotal \$40\.00/, 'seller B subtotal')
  match(body, /Shipping \$6\.00/, 'seller B shipping')
  const quote = (await call('/api/cart/quote', { token: buyer.token })).data
  eq(quote.groups.length, 2)
  eq(quote.totals.order_count, 2)
  eq(quote.totals.total, quote.groups.reduce((n, g) => n + g.total, 0), 'grand total is the sum of the seller totals')
  eq(quote.totals.item_count, 3)
  match(body, new RegExp('Total \\$' + (quote.totals.total / 100).toFixed(2).replace('.', '\\.')), 'grand total on the page')
  const sums = quote.groups.map((g) => g.item_price)
  eq(sums.sort((x, y) => x - y).join(','), '4000,4500')
  eq((await call('/api/cart', { token: buyer.token })).data.count, 3, 'sold item left the saved cart')
  if (t.mobile) { const o = await overflow(page); ok(o.over <= 1, 'no sideways scroll on the cart page: ' + JSON.stringify(o)) }
  if (sh) await page.screenshot({ path: sh + `/cart-two-sellers-${t.project}.png`, fullPage: true })

  // 6. A stale total is refused, then checkout: one order per seller.
  const stale = await call('/api/cart/checkout', { method: 'POST', token: buyer.token, json: { address: { name: 'E2E Buyer', line1: '12 Market St', city: 'Portland', state: 'OR', zip: '97201', country: 'US' }, expected_total_cents: quote.totals.total - 100 } })
  eq(stale.status, 409)
  ok(stale.data.price_changed, 'a stale total is refused')
  eq((await orders(buyer)).length, 0, 'nothing ordered by the stale attempt')

  await page.getByRole('button', { name: /^Check out · \$/ }).click()
  await page.getByText('Checkout', { exact: true }).first().waitFor({ state: 'visible', timeout: 20000 })
  await text(page, /2 orders, one for each seller/)
  await page.getByPlaceholder('Full name').fill('E2E Buyer')
  await page.getByPlaceholder('Address line 1').fill('12 Market St')
  await page.getByPlaceholder('City').fill('Portland')
  await page.getByPlaceholder('State').fill('OR')
  await page.getByPlaceholder('ZIP').fill('97201')
  if (sh) await page.screenshot({ path: sh + `/checkout-two-orders-${t.project}.png`, fullPage: true })
  await page.getByRole('button', { name: /^Place 2 orders · \$/ }).click()
  await page.getByText('Checkout', { exact: true }).waitFor({ state: 'detached', timeout: 25000 })
  const made = await until(() => orders(buyer), (o) => o.length >= 2, { what: 'two orders' })
  eq(made.length, 2, 'one order per seller')
  eq(made.map((o) => o.seller_id).sort().join(','), [s1.id, s2.id].sort().join(','))
  for (const o of made) { eq(o.status, 'pending'); eq(o.source, 'cart') }
  const oa = made.find((o) => o.seller_id === s1.id)
  const ob = made.find((o) => o.seller_id === s2.id)
  eq(oa.item_count, 2)
  eq(oa.amount, 4500)
  eq(oa.discount, 500)
  eq(ob.item_count, 1)
  eq(ob.shipping, 600)
  eq(oa.total + ob.total, quote.totals.total, 'orders add up to the total the buyer saw')
  for (const id of [a1, a2, b1]) ok((await getLot(id)).status !== 'active', 'purchased lot is no longer active')
  eq((await call('/api/cart', { token: buyer.token })).data.count, 0, 'cart is empty after checkout')
  await text(page, /Orders|order/i)
  if (sh) await page.screenshot({ path: sh + `/orders-after-cart-${t.project}.png` })

  // 7. A race: an item sells between the quote and the order. No order is made for anyone.
  const c1 = await createLot(s1, { title: `${word} cane stool`, starting_bid: 2500 })
  const d1 = await createLot(s2, { title: `${word} mixing bowl`, starting_bid: 1800 })
  for (const id of [c1, d1]) eq((await call('/api/cart/items', { method: 'POST', token: buyer.token, json: { lot_id: id } })).status, 200)
  const q2 = (await call('/api/cart/quote', { token: buyer.token })).data
  eq(q2.totals.order_count, 2)
  await buyNow(other, d1)
  const raced = await call('/api/cart/checkout', { method: 'POST', token: buyer.token, json: { address: { name: 'E2E Buyer', line1: '12 Market St', city: 'Portland', state: 'OR', zip: '97201', country: 'US' }, expected_total_cents: q2.totals.total } })
  eq(raced.status, 409)
  ok(raced.data.changed, 'told the cart changed')
  match(JSON.stringify(raced.data.removed), /sold, so we took it out/)
  eq((await orders(buyer)).length, 2, 'no extra order for the other seller')
  eq((await getLot(c1)).status, 'active', 'the unsold item is still available')
  eq((await call('/api/cart', { token: buyer.token })).data.count, 1, 'only the unsold item is left')
})
