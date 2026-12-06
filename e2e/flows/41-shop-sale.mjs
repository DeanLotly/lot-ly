import { test } from '../lib/harness.mjs'
import { createLot, call, getLot, buyNow, ADDRESS } from '../lib/api.mjs'
import { goto, text, ok, eq, match, until } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

const shotsDir = () => {
  const d = process.env.F58_SHOTS || '/workspace/lot-ly-notes/f58/shots'
  mkdirSync(d, { recursive: true })
  return d
}

test('shop-wide sale: sale prices on cards and the item page, checkout, offers, and ending early', { quick: true, quickMobile: true, timeout: 240000 }, async (t) => {
  const seller = await t.user('f58seller')
  const buyer = await t.user('f58buyer')
  const word = `E2ESale${t.run}${t.project}${t.attempt}`
  const lampTitle = `${word} oak lamp`
  const cupTitle = `${word} blue cup`
  const lampId = await createLot(seller, { title: lampTitle, starting_bid: 5000 })
  const cupId = await createLot(seller, { title: cupTitle, starting_bid: 2000 })
  const sh = shotsDir()

  const page = await t.page(seller)
  await goto(page, t.base, '/account/listings')
  await text(page, /Start a shop sale/)
  if (sh) await page.screenshot({ path: sh + `/listings-sale-form-${t.project}.png`, fullPage: true })
  await page.locator('.open-sale-btn').click() // the form starts collapsed so the listings stay on top
  await page.locator('.sale-percent').selectOption('20')
  await page.locator('.sale-days').selectOption('7')
  await page.locator('.sale-floor').fill('18')
  await page.locator('.start-sale-btn').click()
  await text(page, /Sale is on/, 20000)
  match(await page.locator('.shop-sale-panel').innerText(), /20% off/)
  if (sh) await page.screenshot({ path: sh + `/listings-sale-live-${t.project}.png`, fullPage: true })

  const lamp = await until(
    () => getLot(lampId, buyer.token),
    (l) => l && l.on_sale === true && l.sale_price === 4000 && l.current_bid === 5000,
    { what: 'lamp is on sale at $40, list price still $50' },
  )
  eq(lamp.original_price, 5000)
  eq(lamp.sale_percent, 20)
  ok(lamp.sale_ends_at > Math.floor(Date.now() / 1000))
  match(String(lamp.current_bid), /5000/)

  const cup = await getLot(cupId, buyer.token)
  eq(cup.current_bid, 2000)
  eq(cup.on_sale, true)
  eq(cup.sale_price, 1800, 'optional floor keeps the $20 cup at $18')

  const listed = await call('/api/lots?q=' + encodeURIComponent(word), { token: buyer.token })
  const card = (listed.data.lots || []).find((l) => l.id === lampId)
  ok(card, 'sale listing is in browse')
  eq(card.sale_price, 4000)
  eq(card.current_bid, 5000)

  const bp = await t.page(buyer)
  await goto(bp, t.base, '/item/' + lampId)
  await text(bp, new RegExp(lampTitle))
  await bp.locator('.sale-tag').waitFor({ timeout: 20000 })
  match(await bp.locator('.sale-tag').innerText(), /20% off · ends /)
  match(await bp.locator('.sale-was').innerText(), /\$50/)
  match(await bp.locator('.price-view').first().innerText(), /\$40/)
  if (sh) await bp.screenshot({ path: sh + `/item-sale-${t.project}.png`, fullPage: true })

  await goto(bp, t.base, '/shop/' + seller.username)
  await text(bp, /Shop-wide sale/)
  match(await bp.locator('.shop-sale-banner').innerText(), /20% off/)
  if (sh) await bp.screenshot({ path: sh + `/shop-sale-banner-${t.project}.png`, fullPage: true })

  const quote = await call('/api/checkout?lot_id=' + encodeURIComponent(lampId), { token: buyer.token })
  eq(quote.ok, true, 'checkout quote: ' + JSON.stringify(quote.data).slice(0, 180))
  eq(quote.data.item_price, 4000, 'checkout quote uses the sale price, not the list price')

  await goto(bp, t.base, '/item/' + lampId)
  await bp.getByRole('button', { name: 'Buy', exact: true }).click()
  const dlg = bp.getByRole('dialog', { name: 'Checkout' })
  await dlg.locator('.checkout-summary').waitFor({ timeout: 20000 })
  match(await dlg.locator('.checkout-summary').innerText(), /\$40\.00/)
  if (sh) await bp.screenshot({ path: sh + `/checkout-sale-${t.project}.png`, fullPage: true })
  await dlg.getByRole('button', { name: 'Close checkout' }).click()

  // Offers are based on the sale price ($40), not the $50 list price.
  const high = await call('/api/offers', { method: 'POST', token: buyer.token, json: { lot_id: lampId, amount: '45.00' } })
  eq(high.ok, false)
  match(String(high.data.error || ''), /below the price/i)

  // Checkout ignores a client-supplied list price and charges $40.
  const bought = await call('/api/purchase', {
    method: 'POST',
    token: buyer.token,
    json: { lot_id: lampId, address: ADDRESS, amount: 50, item_price: 5000, price: 5000 },
  })
  eq(bought.ok, true, 'purchase: ' + JSON.stringify(bought.data).slice(0, 200))
  eq(bought.data.itemPrice, 4000)
  eq(bought.data.item_price, 4000)

  await page.bringToFront()
  await goto(page, t.base, '/account/listings')
  await text(page, /Sale is on/)
  page.once('dialog', (d) => d.accept())
  await page.locator('.end-sale-btn').click()
  await until(
    () => getLot(cupId, buyer.token),
    (l) => l && !l.on_sale && l.current_bid === 2000 && !l.sale_price,
    { what: 'cup is back to $20 after the sale ends' },
  )
  await text(page, /Start a shop sale/, 20000)
  if (sh) await page.screenshot({ path: sh + `/listings-sale-ended-${t.project}.png`, fullPage: true })

  const after = await getLot(cupId, buyer.token)
  eq(after.on_sale, false)
  eq(after.current_bid, 2000)
})
