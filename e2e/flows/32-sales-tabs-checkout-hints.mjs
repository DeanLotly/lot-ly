import { test } from '../lib/harness.mjs'
import { createLot, call, buyNow, orderAction, orderOf, orders } from '../lib/api.mjs'
import { goto, ok, eq, match, until } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Feature 49: Sales tabs with counts, bulk "Mark shipped", "Print all label previews"; a clearer checkout;
// a "new matches" count on saved searches; a one-time pinch hint in the mobile photo viewer.
const shots = () => { const d = process.env.F49_SHOTS; if (d) mkdirSync(d, { recursive: true }); return d }
const word = (t, p) => p + t.run.replace(/[^a-z0-9]+/g, '').slice(0, 6) + t.project[0] + t.attempt
const tabText = async (page, name) => (await page.getByRole('tab', { name }).innerText()).replace(/\s+/g, ' ').trim()

test('sales tabs: To ship, Shipped and Done with counts; ship several at once with or without tracking; print every label preview together', { quick: true, quickMobile: true, timeout: 300000 }, async (t) => {
  const seller = await t.user('s49seller'), buyer = await t.user('s49buyer')
  const w = word(t, 'stz'); const sh = shots()
  const lots = []
  for (const n of ['one', 'two', 'three', 'four']) lots.push(await createLot(seller, { title: `E2E ${w} ${n}`, starting_bid: 2000 + lots.length * 100 }))
  for (const id of lots) await buyNow(buyer, id)
  const all = await orders(seller)
  const byTitle = (n) => all.find((o) => (o.title || '').includes(`${w} ${n}`))
  const [a, b, c, d] = ['one', 'two', 'three', 'four'].map(byTitle)
  ok(a && b && c && d, 'four sales exist')
  // three: shipped. four: shipped, delivered and confirmed.
  eq((await orderAction(seller, c.id, 'ship', { carrier: 'USPS', tracking_number: '9400111899223197428490' })).status, 200)
  eq((await orderAction(seller, d.id, 'ship', {})).status, 200)
  eq((await orderAction(seller, d.id, 'deliver', {})).status, 200)
  eq((await orderAction(buyer, d.id, 'confirm', {})).status, 200)

  const sp = await t.page(seller)
  await goto(sp, t.base, '/account/sales')
  await sp.getByRole('heading', { name: 'Sales (4)' }).waitFor({ timeout: 25000 })
  eq(await tabText(sp, /To ship/), 'To ship (2)'); eq(await tabText(sp, /Shipped/), 'Shipped (1)'); eq(await tabText(sp, /Done/), 'Done (1)')
  eq(await sp.getByRole('tab', { name: /To ship/ }).getAttribute('aria-selected'), 'true', 'opens on To ship')
  eq(await sp.locator('#sales-tabpanel').getByText(`E2E ${w} one`).count() + await sp.locator('#sales-tabpanel').getByText(`E2E ${w} two`).count() >= 2, true, 'both unshipped orders are listed')
  eq(await sp.locator('#sales-tabpanel').getByText(`E2E ${w} three`).count(), 0, 'a shipped order is not under To ship')
  await sp.getByRole('tab', { name: /Shipped/ }).click()
  await sp.locator('#sales-tabpanel').getByText(`E2E ${w} three`).first().waitFor({ timeout: 10000 })
  eq(await sp.locator('#sales-tabpanel').getByText(`E2E ${w} one`).count(), 0)
  await sp.getByRole('tab', { name: /Done/ }).click()
  await sp.locator('#sales-tabpanel').getByText(`E2E ${w} four`).first().waitFor({ timeout: 10000 })
  match(sp.url(), /tab=done/, 'the tab is in the link')
  // A link straight to a tab.
  await goto(sp, t.base, '/account/sales?tab=shipped')
  await sp.locator('#sales-tabpanel').getByText(`E2E ${w} three`).first().waitFor({ timeout: 25000 })
  eq(await sp.getByRole('tab', { name: /Shipped/ }).getAttribute('aria-selected'), 'true')
  await sp.getByRole('tab', { name: /To ship/ }).click()
  if (sh) await sp.screenshot({ path: sh + `/sales-tabs-${t.project}.png` })

  // Print all label previews: both unshipped orders, one sheet each, still preview only.
  await sp.getByRole('button', { name: /Print all label previews \(2\)/ }).click()
  const dlg = sp.getByRole('dialog', { name: 'All label previews' })
  await dlg.waitFor({ timeout: 15000 })
  await dlg.getByRole('heading', { name: 'All label previews (2)' }).waitFor()
  await until(() => dlg.locator('.lp-label').count(), (n) => n === 2, { what: 'two label sheets' })
  eq(await dlg.locator('.lp-slip').count(), 2, 'and two packing slips')
  await dlg.getByRole('button', { name: 'Print 2 previews' }).waitFor({ timeout: 15000 })
  if (sh) await sp.screenshot({ path: sh + `/print-all-labels-${t.project}.png` })
  await sp.keyboard.press('Escape')
  await dlg.waitFor({ state: 'detached', timeout: 10000 })

  // Bulk ship: tracking for the first, skipped for the second.
  await sp.getByRole('button', { name: 'Mark several as shipped' }).click()
  const panel = sp.locator('.bulk-ship')
  await panel.waitFor({ timeout: 10000 })
  eq(await panel.locator('.bulk-row').count(), 2)
  await panel.getByLabel(`Tracking number for E2E ${w} one`).fill('9400111899223197428499')
  if (sh) await sp.screenshot({ path: sh + `/bulk-ship-${t.project}.png` })
  await panel.getByRole('button', { name: 'Mark 2 orders as shipped' }).click()
  await panel.getByText('✓ Marked as shipped').first().waitFor({ timeout: 25000 })
  await until(async () => [await orderOf(seller, a.id), await orderOf(seller, b.id)], ([x, y]) => x.status === 'shipped' && y.status === 'shipped', { what: 'both shipped' })
  const [sa, sb] = [await orderOf(seller, a.id), await orderOf(seller, b.id)]
  eq(sa.tracking_number, '9400111899223197428499', 'tracking saved'); eq(sb.tracking_number, null, 'a skipped tracking number stays empty')
  // The page follows: nothing left to ship, three in Shipped.
  await until(() => tabText(sp, /To ship/), (x) => x === 'To ship (0)', { what: 'To ship count drops' })
  eq(await tabText(sp, /Shipped/), 'Shipped (3)')
  eq((await call('/api/notifications?limit=1', { token: seller.token })).data.to_ship, 0, 'the badge count follows')
})

test('checkout: how you get it first, one plain line for each fee, and a "How this works" panel that opens on demand', { quick: true, quickMobile: true, timeout: 240000 }, async (t) => {
  const seller = await t.user('c49seller'), buyer = await t.user('c49buyer')
  const w = word(t, 'ckz'); const sh = shots()
  const shipLot = await createLot(seller, { title: `E2E ${w} ship`, starting_bid: 4000 })
  const pickLot = await createLot(seller, { title: `E2E ${w} pickup`, starting_bid: 3000, shipping_type: 'pickup', pickup_city: 'Portland' })
  const bp = await t.page(buyer)
  await goto(bp, t.base, '/item/' + shipLot)
  await bp.locator('.item-delivery').first().waitFor({ timeout: 25000 })
  const idt = await bp.locator('.item-delivery').first().innerText(); match(idt, /Shipped to you[\s\S]*free shipping/i, 'item page delivery line: ' + JSON.stringify(idt))
  await bp.getByRole('button', { name: 'Buy', exact: true }).click()
  const dlg = bp.getByRole('dialog', { name: 'Checkout' })
  await dlg.locator('.delivery-choice').waitFor({ timeout: 20000 })
  const top = (sel) => dlg.locator(sel).first().evaluate((el) => el.getBoundingClientRect().top)
  ok(await top('.delivery-choice') < await top('.checkout-summary'), 'how you get it comes before the prices')
  ok(await top('.checkout-summary') < await dlg.getByText('Shipping address', { exact: true }).evaluate((el) => el.getBoundingClientRect().top), 'prices come before the address')
  match(await dlg.locator('.delivery-choice').innerText(), /Shipped to you/)
  match(await dlg.locator('.fee-line').innerText(), /refund if it doesn't arrive or isn't as described/)
  match(await dlg.locator('.checkout-summary').innerText(), /You pay/)
  const how = dlg.getByRole('button', { name: /How this works/ })
  eq(await how.getAttribute('aria-expanded'), 'false', 'closed to begin with')
  eq(await dlg.locator('#how-this-works-panel').count(), 0)
  await how.click()
  eq(await how.getAttribute('aria-expanded'), 'true')
  match(await dlg.locator('#how-this-works-panel').innerText(), /What you pay[\s\S]*When the seller is paid[\s\S]*If something is wrong[\s\S]*2 days/)
  if (sh) await bp.screenshot({ path: sh + `/checkout-clear-${t.project}.png` })
  await how.click()
  eq(await dlg.locator('#how-this-works-panel').count(), 0, 'closes again')
  await dlg.getByRole('button', { name: 'Close checkout' }).click()

  // A pickup listing: the choice is plain, and there is no address to fill in.
  await goto(bp, t.base, '/item/' + pickLot)
  await bp.locator('.item-delivery').first().waitFor({ timeout: 25000 })
  match(await bp.locator('.item-delivery').first().innerText(), /Local pickup.*Portland/s)
  await bp.getByRole('button', { name: 'Buy', exact: true }).click()
  const d2 = bp.getByRole('dialog', { name: 'Checkout' })
  await d2.locator('.delivery-choice').waitFor({ timeout: 20000 })
  match(await d2.locator('.delivery-choice').innerText(), /Local pickup[\s\S]*Pick up in Portland/)
  eq(await d2.getByPlaceholder('Full name').count(), 0, 'no address form for pickup')
  if (sh) await bp.screenshot({ path: sh + `/checkout-pickup-${t.project}.png` })
  await d2.getByRole('button', { name: 'Close checkout' }).click()
})

test('saved search: a "new matches" count that grows with each match and starts again when you open the search', { quick: true, timeout: 240000 }, async (t) => {
  const seller = await t.user('nm49seller'), buyer = await t.user('nm49buyer')
  const w = word(t, 'nmz'); const sh = shots()
  const made = (await call('/api/saved-searches', { method: 'POST', token: buyer.token, json: { name: `Lamps ${w}`, filters: { q: w + 'lamp', category: 'home' } } })).data.search
  const quiet = (await call('/api/saved-searches', { method: 'POST', token: buyer.token, json: { name: `Quiet ${w}`, filters: { q: w + 'lamp' }, alerts: false } })).data.search
  const count = async (id) => (await call('/api/saved-searches', { token: buyer.token })).data.searches.find((s) => s.id === id).new_matches
  eq(await count(made.id), 0, 'starts at zero')
  await createLot(seller, { title: `E2E ${w}lamp brass`, starting_bid: 3300, category: 'home' })
  await until(() => count(made.id), (n) => n === 1, { what: 'one new match' })
  await createLot(seller, { title: `E2E ${w}lamp copper`, starting_bid: 3400, category: 'home' })
  await until(() => count(made.id), (n) => n === 2, { what: 'two new matches' })
  eq(await count(quiet.id), 0, 'a search with alerts off keeps no count')
  const bp = await t.page(buyer)
  await goto(bp, t.base, '/account/searches')
  const card = bp.locator('.saved-search-card', { hasText: `Lamps ${w}` })
  await card.waitFor({ timeout: 25000 })
  eq((await card.locator('.ss-new').innerText()).trim(), '2 new')
  eq(await bp.locator('.saved-search-card', { hasText: `Quiet ${w}` }).locator('.ss-new').count(), 0)
  if (sh) await bp.screenshot({ path: sh + `/saved-search-new-${t.project}.png` })
  // Opening the search starts it again from zero, and the server remembers.
  await card.getByText(`Lamps ${w}`).first().click()
  await until(() => count(made.id), (n) => n === 0, { what: 'count reset on open' })
  // Someone else cannot clear it.
  const other = await t.user('nm49other')
  eq((await call('/api/saved-searches/' + made.id, { method: 'PUT', token: other.token, json: { seen: true } })).status, 404)
})

test('photo viewer: a phone gets a one-time "pinch to zoom" hint, a desktop never does', { quick: true, quickMobile: true, timeout: 240000 }, async (t) => {
  const { upload } = await import('../lib/api.mjs')
  const seller = await t.user('ph49seller'), viewer = await t.user('ph49viewer')
  const w = word(t, 'phz'); const sh = shots()
  const keys = [await upload(seller.token, [210, 130, 70]), await upload(seller.token, [70, 130, 210])].join(',')
  const lot = await createLot(seller, { title: `E2E ${w} hint table`, starting_bid: 5200, image_keys: keys })
  const page = await t.page(viewer)
  await goto(page, t.base, '/item/' + lot)
  const open = page.locator('.photo-zoom-open')
  await open.waitFor({ timeout: 25000 })
  const mobile = t.project !== 'desktop'
  await open.click()
  await page.locator('.photo-zoom').waitFor({ timeout: 15000 })
  const hint = page.locator('.photo-pinch-hint')
  if (!mobile) {
    await page.waitForTimeout(600)
    eq(await hint.count(), 0, 'no pinch hint on a desktop')
    return
  }
  await hint.waitFor({ timeout: 10000 })
  match(await hint.innerText(), /Pinch to zoom, swipe for the next photo/)
  // It floats over the photo and cannot be tapped, so it moves nothing.
  eq(await hint.evaluate((el) => getComputedStyle(el).pointerEvents), 'none')
  eq(await hint.evaluate((el) => getComputedStyle(el).position), 'absolute')
  if (sh) await page.screenshot({ path: sh + '/pinch-hint-mobile.png' })
  // The first touch dismisses it.
  await page.evaluate(() => { const el = document.querySelector('.photo-zoom-stage'); el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 100, clientY: 200, bubbles: true, cancelable: true, button: 0 })); el.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: 100, clientY: 200, bubbles: true, cancelable: true, button: 0 })) })
  await hint.waitFor({ state: 'detached', timeout: 10000 })
  // Never again: close and open the viewer once more.
  await page.getByRole('button', { name: 'Close photo viewer' }).click()
  await page.locator('.photo-zoom').waitFor({ state: 'detached', timeout: 10000 })
  await open.click()
  await page.locator('.photo-zoom').waitFor({ timeout: 15000 })
  await page.waitForTimeout(700)
  eq(await hint.count(), 0, 'the hint does not come back')
})
