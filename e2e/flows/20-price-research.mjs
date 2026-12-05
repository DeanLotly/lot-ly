import { test } from '../lib/harness.mjs'
import { createLot, buyNow, orderAction, call } from '../lib/api.mjs'
import { goto, ok, eq, click, waitBody, bodyText, match } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Public GETs are edge-cached by URL, so each call gets its own cache-busting value.
let bust = 0
const fresh = (u, token) => call(u + (u.includes('?') ? '&' : '?') + 'fresh=1&_=' + (++bust), { token }).then((r) => r.data)

test('price research: sold filter, similar sold strip and a suggested price in the listing form', {}, async (t) => {
  const seller = await t.user('prseller'), buyer = await t.user('prbuyer')
  const word = 'zpr' + t.run.replace(/[^a-z0-9]/g, '').slice(0, 6) + t.project[0] + t.attempt
  const brand = 'Zprbrand' + word.slice(3, 7)
  const mk = (price, extra = {}) => createLot(seller, { title: `${word} brass widget`, brand, starting_bid: price, ...extra })
  const soldIds = []
  for (const price of [2000, 2500, 3000]) soldIds.push(await buyNow(buyer, await mk(price)))
  const target = await mk(2700)

  // API: sold list, similar strip, suggestion.
  let list = await fresh(`/api/lots?type=sold&q=${word}`)
  eq(list.total, 3, 'three sold lots')
  ok(list.lots.every((l) => l.status === 'sold' && l.sold_at && l.sold_price > 0), 'sold lots carry date and price')
  eq(list.lots.map((l) => l.sold_price).sort((a, b) => a - b).join(), '2000,2500,3000')
  const sim = await fresh(`/api/lots/${target}/sold-similar`)
  eq(sim.items.length, 3)
  eq(sim.summary.median, 2500)
  ok(!sim.items.some((i) => i.id === target))
  const sug = await fresh(`/api/price-suggest?title=${encodeURIComponent(word + ' brass widget')}&brand=${brand}&category=home&condition=good`)
  eq(sug.source, 'sold'); eq(sug.n, 3)
  ok(sug.low <= sug.mid && sug.mid <= sug.high, 'range is ordered')
  match(sug.note, /3 similar recent sales/)

  // UI: Sold toggle in search.
  const bp = await t.page(buyer)
  await goto(bp, t.base, `/search?q=${word}`)
  await waitBody(bp, /1 item\b/)
  await bp.getByRole('button', { name: 'Sold', exact: true }).first().click()
  await bp.waitForURL(/type=sold/)
  await waitBody(bp, /3 items/)
  const body = await bodyText(bp)
  match(body, /Sold/); match(body, /\$30/)
  eq(await bp.getByRole('button', { name: 'Sold', exact: true }).first().getAttribute('aria-pressed'), 'true')
  const shots = process.env.F38_SHOTS
  if (shots) { mkdirSync(shots, { recursive: true }); await bp.screenshot({ path: shots + '/sold-filter.png' }) }

  // UI: the active listing's page shows the strip with a median.
  await goto(bp, t.base, `/search?q=${word}`)
  await bp.getByText(`${word} brass widget`).first().click()
  await bp.getByRole('heading', { name: 'Similar sold items' }).waitFor({ state: 'visible', timeout: 20000 })
  await waitBody(bp, /Median \$25\.00 across 3 recent sales/)
  await bp.getByRole('heading', { name: 'Similar sold items' }).scrollIntoViewIfNeeded()
  if (shots) await bp.screenshot({ path: shots + '/similar-sold-strip.png' })

  // A cancelled sale stops counting.
  eq((await orderAction(seller, soldIds[0], 'cancel', { reason: 'out_of_stock' })).status, 200)
  list = await fresh(`/api/lots?type=sold&q=${word}`)
  eq(list.total, 2, 'cancelled sale is gone')
  eq((await fresh(`/api/lots/${target}/sold-similar`)).items.length, 2)

  // UI: suggested price in the listing form, one click fills the field.
  const sp = await t.page(seller)
  await goto(sp, t.base, '/')
  await sp.locator('.btn-sell, .tabbar .tab-item:has-text("Sell")').first().click({ timeout: 20000 })
  await sp.getByLabel('Category').selectOption('home')
  await sp.getByLabel('Condition').selectOption('good')
  await sp.getByPlaceholder('Brand').fill(brand)
  await sp.getByPlaceholder('Title').fill(`${word} brass widget`)
  await sp.getByRole('button', { name: 'Fixed price' }).click()
  await sp.evaluate(() => document.querySelector('form').scrollTo(0, 0))
  const box = sp.getByRole('region', { name: 'Price suggestion' })
  await box.getByText(/Similar items go for/).waitFor({ state: 'visible', timeout: 20000 })
  match(await box.innerText(), /Based on 2 similar recent sales/)
  await box.scrollIntoViewIfNeeded()
  if (shots) {
    const form = sp.locator('form, [role=dialog], .modal').filter({ has: box }).last()
    await (await form.count() ? form : box).screenshot({ path: shots + '/price-suggestion.png' })
  }
  await box.getByRole('button', { name: /^Use \$/ }).first().click()
  const val = await sp.getByLabel('Price', { exact: true }).inputValue()
  ok(Number(val) >= 20 && Number(val) <= 30, 'price field filled from the suggestion: ' + val)
})
