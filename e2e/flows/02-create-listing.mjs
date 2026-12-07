import { test } from '../lib/harness.mjs'
import { call, getLot } from '../lib/api.mjs'
import { makePng } from '../lib/png.mjs'
import { goto, text, ok, eq } from '../lib/ui.mjs'

test('create a listing with photos and attributes', { quick: true, quickMobile: true }, async (t) => {
  const seller = await t.user('lister')
  const page = await t.page(seller)
  const title = `E2E Nike windbreaker ${t.run} ${t.project}${t.attempt}`
  await goto(page, t.base, '/')
  // Phones expose Sell in the tab bar; desktop in the header.
  await page.locator('.btn-sell, .tabbar .tab-item:has-text("Sell")').first().click({ timeout: 20000 })
  await page.getByLabel('Category').selectOption('fashion')
  await page.getByLabel('Condition').selectOption('very_good')
  await page.getByPlaceholder('Title').fill(title)
  await page.getByPlaceholder('Brand').fill('Nike')
  await page.getByPlaceholder("Description (flaws, what's included)").fill('Light windbreaker, worn twice. One tiny pull near the cuff, shown in photo two.')
  await page.locator('select:has(option[value="XXS"])').selectOption('M')
  await page.getByPlaceholder('Measurements (optional)').fill('Chest 22in, length 28in')
  await page.locator('select:has(option[value="Black"])').selectOption('Black')
  await page.locator('select:has(option[value="Cotton"])').selectOption('Polyester')
  await page.locator('select:has(option[value="pickup"])').selectOption('free')
  await page.locator('input[type=file]').first().setInputFiles([
    { name: 'front.png', mimeType: 'image/png', buffer: makePng(320, 240, [20, 20, 20]) },
    { name: 'detail.png', mimeType: 'image/png', buffer: makePng(320, 240, [90, 90, 160]) },
  ])
  await page.getByRole('button', { name: 'Fixed price' }).click()
  const more = page.getByRole('switch', { name: /I have more than one of these/ })
  await more.waitFor({ state: 'visible', timeout: 10000 })
  eq(await more.isChecked(), false, 'quantity switch starts off')
  eq(await page.locator('input[name=quantity]').count(), 0, 'quantity field is hidden by default')
  await page.getByPlaceholder(/Starting bid|Price/).first().fill('25')
  await page.getByRole('button', { name: 'List item' }).click()

  // A success screen replaces the old skeleton flash on the item page.
  const success = page.getByRole('dialog', { name: 'Your item is live' })
  await success.waitFor({ state: 'visible', timeout: 30000 })
  await success.getByText(title).waitFor({ timeout: 10000 })
  await success.getByText('$25.00').waitFor({ timeout: 5000 })
  for (const label of ['View listing', 'Share', 'List another item', 'Go to my listings']) {
    ok(await success.getByRole('button', { name: label, exact: true }).isVisible(), label)
  }
  await success.getByRole('button', { name: 'View listing' }).click()
  await success.waitFor({ state: 'hidden', timeout: 15000 })

  // The modal closes and the listing is live with every attribute we typed.
  await page.waitForFunction(() => !document.querySelector('input[placeholder="Title"]'), null, { timeout: 10000 })
  const mine = (await call('/api/my-lots', { token: seller.token })).data
  const row = (mine.lots || mine).find((l) => l.title === title)
  ok(row, 'listing exists in my-lots')
  const lot = await getLot(row.id, seller.token)
  eq(lot.status, 'active'); eq(lot.listing_type, 'fixed'); eq(lot.category, 'fashion')
  eq(lot.brand, 'Nike'); eq(lot.size, 'M'); eq(lot.condition, 'very_good')
  eq(lot.color, 'Black'); eq(lot.material, 'Polyester'); eq(lot.shipping_type, 'free')
  eq(String(lot.image_keys).split(',').filter(Boolean).length, 2, 'two photos stored')
  eq(lot.starting_bid, 2500)
  eq(lot.quantity, null, 'a listing with the switch off is a single item')

  // Public item page renders it.
  await goto(page, t.base, '/item/' + row.id)
  await text(page, new RegExp(title.slice(0, 20)))
  await text(page, /Nike/)
  eq(await page.locator('.stock-left').count(), 0, 'single-item listings do not show stock to buyers')
  ok(!(/in stock/i.test(await page.locator('body').innerText())), 'no in-stock wording on a single item')
})

test('listing form: switch on to sell more than one, then off again on edit', { quick: true, quickMobile: true }, async (t) => {
  const seller = await t.user('qtylister')
  const buyer = await t.user('qtybuyer')
  const page = await t.page(seller)
  const title = `E2E stone mugs ${t.run} ${t.project}${t.attempt}`
  await goto(page, t.base, '/')
  await page.locator('.btn-sell, .tabbar .tab-item:has-text("Sell")').first().click({ timeout: 20000 })
  await page.getByPlaceholder('Title').fill(title)
  await page.getByPlaceholder("Description (flaws, what's included)").fill('A set of the same mug. No chips.')
  await page.locator('input[type=file]').first().setInputFiles([
    { name: 'mug.png', mimeType: 'image/png', buffer: makePng(320, 240, [160, 80, 40]) },
  ])
  await page.getByRole('button', { name: 'Fixed price' }).click()
  await page.getByPlaceholder(/Starting bid|Price/).first().fill('8')
  const more = page.getByRole('switch', { name: /I have more than one of these/ })
  await more.check()
  const qty = page.getByLabel('How many are you selling?')
  await qty.waitFor({ state: 'visible', timeout: 8000 })
  eq(await qty.inputValue(), '2')
  await qty.fill('4')
  await page.getByRole('button', { name: 'List item' }).click()
  const success = page.getByRole('dialog', { name: 'Your item is live' })
  await success.waitFor({ state: 'visible', timeout: 30000 })
  await success.getByRole('button', { name: 'View listing' }).click()
  await success.waitFor({ state: 'hidden', timeout: 15000 })

  const mine = (await call('/api/my-lots', { token: seller.token })).data
  const row = (mine.lots || mine).find((l) => l.title === title)
  ok(row, 'listing exists')
  let lot = await getLot(row.id, seller.token)
  eq(lot.quantity, 4)
  eq(lot.status, 'active')

  // Buyers see how many are left, not on a single-item listing.
  const bp = await t.page(buyer)
  await goto(bp, t.base, '/item/' + row.id)
  await text(bp, /4 available/)

  // Edit: the switch stays on; turning it off makes it a single item again.
  await page.getByRole('button', { name: 'Edit listing' }).click({ timeout: 25000 })
  const editor = page.locator('section.stock-editor')
  await editor.waitFor({ state: 'visible', timeout: 20000 })
  eq(await editor.getByRole('switch', { name: /I have more than one of these/ }).isChecked(), true)
  eq(await editor.getByLabel('How many are you selling?').inputValue(), '4')
  await editor.getByRole('switch', { name: /I have more than one of these/ }).uncheck()
  eq(await editor.locator('input[name=quantity]').count(), 0, 'quantity hides when the switch is off')
  await page.getByRole('button', { name: /^(Save changes|Update listing|Save)$/ }).first().click()
  await page.getByRole('dialog', { name: /Edit listing/ }).waitFor({ state: 'hidden', timeout: 20000 }).catch(() => {})
  lot = await getLot(row.id, seller.token)
  eq(lot.quantity, null, 'switch off saves a single item')
  await bp.reload({ waitUntil: 'domcontentloaded' })
  await text(bp, new RegExp(title.slice(0, 20)))
  eq(await bp.locator('.stock-left').count(), 0, 'buyers no longer see how many are left')
})
