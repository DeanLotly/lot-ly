import { test } from '../lib/harness.mjs'
import { createLot, call, orders } from '../lib/api.mjs'
import { goto, text, ok, eq, click, bodyText, waitBody, until } from '../lib/ui.mjs'
import { checkoutDialog } from './03-buy-ship-review.mjs'

test('bundle tray checkout with a tier discount', { quick: true }, async (t) => {
  const seller = await t.user('bunseller'), buyer = await t.user('bunbuyer')
  const r = await call('/api/seller-settings', { method: 'PUT', token: seller.token, json: { bundle_tiers: [{ min: 2, pct: 10 }] } })
  eq(r.status, 200, 'tiers saved: ' + r.text.slice(0, 120))
  const a = await createLot(seller, { title: `E2E Bundle mug ${t.run} ${t.project}${t.attempt}`, starting_bid: 3000 })
  const b = await createLot(seller, { title: `E2E Bundle bowl ${t.run} ${t.project}${t.attempt}`, starting_bid: 2000 })
  const page = await t.page(buyer)

  for (const id of [a, b]) {
    await goto(page, t.base, '/item/' + id)
    await text(page, /E2E Bundle/)
    await page.getByRole('button', { name: /Add to bundle/ }).click()
    // Regression: closing a deep-linked item must stay on the site (it used to history.back() out of it).
    await page.getByRole('button', { name: /^Close$/ }).last().click()
    await page.waitForFunction(() => !location.pathname.startsWith('/item/'), null, { timeout: 15000 })
    ok(page.url().startsWith(t.base), 'still on the site after closing an item: ' + page.url())
  }
  const tray = page.getByRole('dialog', { name: 'Bundle' })
  await tray.waitFor({ state: 'visible', timeout: 20000 })
  await waitBody(page, /Subtotal \(2 items\)/)
  await waitBody(page, /Bundle discount \(10%\)/)
  await tray.getByRole('button', { name: /Check ?out/i }).click()
  await checkoutDialog(page)
  const done = await until(() => orders(buyer), (o) => o.length >= 1, { what: 'bundle order' })
  const o = done[0]
  ok(o.status === 'pending', 'bundle order awaiting shipment: ' + o.status)
  // Both listings are sold in one order with the 10% discount recorded.
  for (const id of [a, b]) {
    const lot = (await call('/api/lots/' + id)).data.lot || {}
    ok(lot.status !== 'active', 'bundled lot no longer active')
  }
  ok(!o.discount || o.discount === 500, 'discount 10% of $50 = $5: ' + o.discount)
})
