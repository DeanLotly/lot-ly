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

  // Public item page renders it.
  await goto(page, t.base, '/item/' + row.id)
  await text(page, new RegExp(title.slice(0, 20)))
  await text(page, /Nike/)
})
