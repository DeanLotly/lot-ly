import { test } from '../lib/harness.mjs'
import { createLot } from '../lib/api.mjs'
import { goto, ok, eq, text } from '../lib/ui.mjs'

// Checkout shows the live shipping rate for a listing with "calculated" shipping, only when the API has labels switched on.
// The API answers are mocked in the browser (no EasyPost key exists yet); the page and its checkout call are real.
const cents = (s) => Math.round(parseFloat(String(s).replace(/[^0-9.]/g, '')) * 100)

test('checkout: live shipping rate replaces the estimate (labels on) and stays out of the way (labels off)', { timeout: 180000 }, async (t) => {
  const seller = await t.user('shipq74s'), buyer = await t.user('shipq74b')
  const title = `E2E ${t.run.replace(/[^a-z0-9]+/gi, '').slice(0, 6)}${t.project[0]}${t.attempt} rate lamp`
  const lotId = await createLot(seller, { title, starting_bid: 3000 })

  // 1. Labels off (today): no rate note, no quote request.
  const off = await t.page(buyer)
  let offQuotes = 0
  await off.route('**/api/shipping/quote', (r) => { offQuotes++; r.continue() })
  await goto(off, t.base, '/item/' + lotId)
  await off.getByRole('button', { name: 'Buy', exact: true }).click()
  await off.getByText('Checkout', { exact: true }).first().waitFor({ timeout: 20000 })
  await off.getByRole('button', { name: /^(Confirm|Continue to payment) ·/ }).waitFor({ timeout: 20000 })
  eq(await off.getByTestId('ship-rate-note').count(), 0, 'no rate note with labels off')
  eq(offQuotes, 0, 'no quote request with labels off')

  // 2. Labels on, listing marked calculated.
  const on = await t.page(buyer)
  const bodies = []
  let original = null
  await on.route('**/api/config', async (r) => { const res = await r.fetch(); const d = await res.json(); await r.fulfill({ response: res, json: { ...d, ship_labels_enabled: true } }) })
  await on.route(/\/api\/checkout\?/, async (r) => {
    const res = await r.fetch(); const d = await res.json()
    if (d && d.lot && !original) original = { shipping: d.shipping, total: d.total }
    await r.fulfill({ response: res, json: d && d.lot ? { ...d, lot: { ...d.lot, shipping_calc: 'placeholder' } } : d })
  })
  await on.route('**/api/shipping/quote', async (r) => {
    bodies.push(JSON.parse(r.request().postData() || '{}'))
    await r.fulfill({ json: { enabled: true, ok: true, cents: 847, text: '$8.47', service: 'USPS Ground Advantage', days: 3, size_class: 'small' } })
  })
  await goto(on, t.base, '/item/' + lotId)
  await on.getByRole('button', { name: 'Buy', exact: true }).click()
  await on.getByText('Checkout', { exact: true }).first().waitFor({ timeout: 20000 })
  const note = on.getByTestId('ship-rate-note')
  await note.waitFor({ timeout: 20000 })
  ok(bodies.length === 0, 'no request before an address is complete')
  await text(on, /Add your address to see the exact shipping price/)
  await on.getByPlaceholder('Full name').fill('E2E Buyer')
  await on.getByPlaceholder('Address line 1').fill('12 Market St')
  await on.getByPlaceholder('City').fill('Portland')
  await on.getByPlaceholder('State').fill('OR')
  await on.getByPlaceholder('ZIP').fill('97201')
  await text(on, /Exact price for your address · USPS Ground Advantage, about 3 days/, 20000)
  ok(bodies.length >= 1 && bodies[bodies.length - 1].lot_id === lotId && bodies[bodies.length - 1].address && bodies[bodies.length - 1].address.zip === '97201', 'quote asked with the lot and the typed address ' + JSON.stringify(bodies[bodies.length - 1]))
  const summary = on.locator('.checkout-summary')
  const shipRow = summary.locator('div', { hasText: /^Shipping/ }).first()
  await text(on, /\$8\.47/)
  const youPay = cents(await summary.locator('div', { hasText: /^You pay/ }).last().innerText())
  ok(original, 'saw the checkout answer')
  eq(youPay, original.total - (original.shipping || 0) + 847, 'You pay uses the live rate (before any sales tax)')
  // Shipping row shows the live price
  ok(/\$8\.47/.test(await shipRow.innerText()), 'Shipping row shows $8.47')
  await on.keyboard.press('Escape')
})
