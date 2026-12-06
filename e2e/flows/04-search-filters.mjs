import { test } from '../lib/harness.mjs'
import { createLot } from '../lib/api.mjs'
import { goto, text, ok, eq, match, bodyText, waitBody } from '../lib/ui.mjs'

test('search and filters keep their state in the URL', { quick: true, quickMobile: true }, async (t) => {
  const seller = await t.user('searcher')
  const word = 'zqe' + t.run.replace(/[^a-z0-9]/g, '').slice(0, 6) + t.project[0] + t.attempt
  const cheap = await createLot(seller, { title: `${word} cheap lamp`, starting_bid: 2000 })
  const pricey = await createLot(seller, { title: `${word} pricey lamp`, starting_bid: 8000 })
  const auction = await createLot(seller, { title: `${word} auction lamp`, listing_type: 'auction', starting_bid: 1500, duration_hours: 24 })
  const page = await t.page(await t.user('browser'))
  await goto(page, t.base, '/')

  const box = page.getByPlaceholder(/Search listings/).first()
  await box.fill(word)
  await box.press('Enter')
  await page.waitForURL(/\/search\?.*q=/, { timeout: 20000 })
  await waitBody(page, /3 items/)
  ok(new URL(page.url()).searchParams.get('q') === word, 'q in URL')

  // Quick pill: Buy now narrows to the two fixed listings and writes type=fixed.
  await page.getByRole('button', { name: 'Buy now', exact: true }).first().click()
  await page.waitForURL(/type=fixed/)
  await waitBody(page, /2 items/)
  eq(/auction lamp/i.test(await bodyText(page)), false, 'auction hidden under Buy now')

  // Filter dialog: max price $50 keeps only the cheap lamp.
  await page.getByRole('button', { name: 'Filters', exact: true }).click()
  const dlg = page.getByRole('dialog', { name: 'Filters' })
  await dlg.getByRole('button', { name: 'Price' }).click()
  await dlg.getByPlaceholder('Max $').fill('50')
  await dlg.getByRole('button', { name: /Show (\d+ )?results?/ }).click()
  await page.waitForURL(/max_price=5000/)
  await waitBody(page, /1 item\b/)
  const body = await bodyText(page)
  match(body, /cheap lamp/); eq(/pricey lamp/i.test(body), false)

  // URL state survives reload and back/forward.
  const url = page.url()
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitBody(page, /1 item\b/)
  eq(page.url(), url, 'url unchanged by reload')
  match(await bodyText(page), /cheap lamp/)

  // Removing a chip updates results and URL; sort change is written too.
  await page.getByRole('button', { name: /^\$?Up to \$50|Up to \$50/ }).first().click()
  await page.waitForFunction(() => !location.search.includes('max_price'), null, { timeout: 15000 })
  await waitBody(page, /2 items/)
  await page.getByLabel('Sort').selectOption({ index: 1 })
  await page.waitForFunction(() => /sort=/.test(location.search), null, { timeout: 15000 })
  await page.goBack()
  await page.waitForFunction(() => !/sort=/.test(location.search), null, { timeout: 15000 })

  // A deep link renders the same filtered list in a fresh page.
  await goto(page, t.base, `/search?q=${word}&type=auction`)
  await waitBody(page, /1 item\b/)
  match(await bodyText(page), /auction lamp/)
})
