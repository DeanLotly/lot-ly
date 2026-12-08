import { test } from '../lib/harness.mjs'
import { call, createLot } from '../lib/api.mjs'
import { goto, ok, eq, text, until } from '../lib/ui.mjs'

// Optional "Who it's for" (gender, age group) on clothing: saved by the API, edited in the form, shown on the listing.
const fresh = (id, token) => call('/api/lots/' + id + '?fresh=1', { token })

test('who it\'s for: saved, validated, edited in the form and shown on the listing', { timeout: 180000 }, async (t) => {
  const seller = await t.user('whofor74')
  const word = t.run.replace(/[^a-z0-9]+/gi, '').slice(0, 6) + t.project[0] + t.attempt
  const title = `E2E ${word} denim jacket`
  const id = await createLot(seller, { title, category: 'fashion', gender: 'women', age_group: 'kids' })
  let lot = (await fresh(id, seller.token)).data.lot
  eq(lot.gender, 'women'); eq(lot.age_group, 'kids')

  // A value we don't know is refused with a plain message and changes nothing.
  const bad = await call('/api/lots/' + id, { method: 'PUT', token: seller.token, json: { gender: 'robots' } })
  eq(bad.status, 400)
  ok(/women, men or unisex/.test(bad.data.error), bad.data.error)
  eq((await fresh(id, seller.token)).data.lot.gender, 'women')

  // The listing page says who it's for.
  const page = await t.page(seller)
  await goto(page, t.base, '/item/' + id)
  await text(page, /Who it's for/, 25000)
  await text(page, /Women · Kids/)

  // The edit form shows both choices (16px inputs), keeps them, and saves a change.
  await goto(page, t.base, '/account/listings')
  await page.locator(`[data-lot-id="${id}"]`).getByRole('button', { name: 'Edit' }).click({ timeout: 25000 })
  const g = page.getByLabel('Gender'), a = page.getByLabel('Age group')
  await g.waitFor({ timeout: 20000 })
  eq(await g.inputValue(), 'women'); eq(await a.inputValue(), 'kids')
  for (const el of [g, a]) ok(parseFloat(await el.evaluate((e) => getComputedStyle(e).fontSize)) >= 16, 'inputs are at least 16px')
  await g.selectOption('men'); await a.selectOption('adult')
  await page.getByRole('button', { name: 'Save changes' }).click()
  lot = (await until(() => fresh(id, seller.token), (r) => r.data.lot && r.data.lot.gender === 'men', { what: 'edit saved' })).data.lot
  eq(lot.age_group, 'adult')

  // Clearing both goes back to "guess from the title".
  const clear = await call('/api/lots/' + id, { method: 'PUT', token: seller.token, json: { gender: '', age_group: '' } })
  ok(clear.ok, JSON.stringify(clear.data).slice(0, 120))
  lot = (await fresh(id, seller.token)).data.lot
  ok(!lot.gender && !lot.age_group, 'cleared')

  // Other categories don't show the fields in the form.
  const other = await createLot(seller, { title: `E2E ${word} lamp` })
  await goto(page, t.base, '/account/listings')
  await page.locator(`[data-lot-id="${other}"]`).getByRole('button', { name: 'Edit' }).click({ timeout: 25000 })
  await page.getByLabel('Measurements').waitFor({ timeout: 20000 })
  eq(await page.getByLabel('Gender').count(), 0)
})
