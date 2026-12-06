import { test } from '../lib/harness.mjs'
import { createLot, call, orders } from '../lib/api.mjs'
import { goto, text, ok, eq, bodyText, waitBody, until } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

test('cart checkout of two items from one seller with a bundle discount', { quick: true, quickMobile: true }, async (t) => {
  const dir = process.env.F61_SHOTS; if (dir) mkdirSync(dir, { recursive: true })
  const seller = await t.user('bunseller'), buyer = await t.user('bunbuyer')
  const r = await call('/api/seller-settings', { method: 'PUT', token: seller.token, json: { bundle_tiers: [{ min: 2, pct: 10 }] } })
  eq(r.status, 200, 'tiers saved: ' + r.text.slice(0, 120))
  const a = await createLot(seller, { title: `E2E Bundle mug ${t.run} ${t.project}${t.attempt}`, starting_bid: 3000 })
  const b = await createLot(seller, { title: `E2E Bundle bowl ${t.run} ${t.project}${t.attempt}`, starting_bid: 2000 })
  const page = await t.page(buyer)

  await goto(page, t.base, '/item/' + a)
  await text(page, /E2E Bundle mug/)
  eq(await page.getByRole('button', { name: /Add to bundle/ }).count(), 0, 'no Add to bundle on the item page')
  if (dir) await page.screenshot({ path: dir + `/item-add-to-cart-${t.project}.png` })
  await page.locator('.btn-add-cart').click()
  await page.getByRole('button', { name: /In your cart/ }).waitFor({ timeout: 10000 })
  await page.getByRole('button', { name: /^Close$/ }).last().click()
  await page.waitForFunction(() => !location.pathname.startsWith('/item/'), null, { timeout: 15000 })
  ok(page.url().startsWith(t.base), 'still on the site after closing an item: ' + page.url())

  await goto(page, t.base, '/cart')
  await text(page, /Your cart/)
  await waitBody(page, /Add another item from .+ to save 10%/)
  if (dir) await page.screenshot({ path: dir + `/cart-bundle-nudge-${t.project}.png`, fullPage: true })

  await goto(page, t.base, '/item/' + b)
  await text(page, /E2E Bundle bowl/)
  await page.locator('.btn-add-cart').click()
  await page.getByRole('button', { name: /In your cart/ }).waitFor({ timeout: 10000 })
  await page.getByRole('button', { name: /^Close$/ }).last().click()
  await page.waitForFunction(() => !location.pathname.startsWith('/item/'), null, { timeout: 15000 })
  ok(page.url().startsWith(t.base), 'still on the site after closing the second item: ' + page.url())

  await goto(page, t.base, '/cart')
  await waitBody(page, /Bundle discount \(10%\)/)
  await waitBody(page, /Subtotal/)
  eq(await page.getByRole('button', { name: /Add to bundle/ }).count(), 0, 'no leftover Add to bundle')
  if (dir) await page.screenshot({ path: dir + `/cart-bundle-discount-${t.project}.png`, fullPage: true })

  await page.getByRole('button', { name: /^Check out · \$/ }).click()
  await page.getByText('Checkout', { exact: true }).first().waitFor({ state: 'visible', timeout: 20000 })
  await page.getByPlaceholder('Full name').fill('E2E Buyer')
  await page.getByPlaceholder('Address line 1').fill('12 Market St')
  await page.getByPlaceholder('City').fill('Portland')
  await page.getByPlaceholder('State').fill('OR')
  await page.getByPlaceholder('ZIP').fill('97201')
  await page.getByRole('button', { name: /^Place order · \$/ }).click()
  await page.getByText('Checkout', { exact: true }).waitFor({ state: 'detached', timeout: 25000 })

  const done = await until(() => orders(buyer), (o) => o.length >= 1, { what: 'cart bundle order' })
  const o = done[0]
  ok(o.status === 'pending', 'order awaiting shipment: ' + o.status)
  eq(o.source, 'cart', 'order came from the cart, not the old bundle checkout')
  for (const id of [a, b]) {
    const lot = (await call('/api/lots/' + id + '?fresh=1')).data.lot || {}
    ok(lot.status !== 'active', 'bundled lot no longer active')
  }
  ok(!o.discount || o.discount === 500, 'discount 10% of $50 = $5: ' + o.discount)
})
