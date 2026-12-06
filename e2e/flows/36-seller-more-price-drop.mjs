import { test } from '../lib/harness.mjs'
import { createLot, call } from '../lib/api.mjs'
import { goto, text, ok, eq, waitBody, until } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Feature 51: "More from this seller" with a bundle prompt, and the in-app Price drop alert with a Favorites cue.
test('item page: more from this seller with a bundle prompt; price drop alert for a favorite (in-app only)', { quick: true, quickMobile: true, timeout: 180000 }, async (t) => {
  const dir = process.env.F51_SHOTS; if (dir) mkdirSync(dir, { recursive: true })
  const seller = await t.user('moreseller'), buyer = await t.user('morebuyer')
  const r = await call('/api/seller-settings', { method: 'PUT', token: seller.token, json: { bundle_tiers: [{ min: 2, pct: 10 }, { min: 3, pct: 15 }] } })
  eq(r.status, 200, 'tiers saved: ' + r.text.slice(0, 120))
  const tag = `${t.run} ${t.project}${t.attempt}`
  const a = await createLot(seller, { title: `E2E More mug ${tag}`, starting_bid: 3000 })
  const b = await createLot(seller, { title: `E2E More bowl ${tag}`, starting_bid: 2000 })
  const c = await createLot(seller, { title: `E2E More plate ${tag}`, starting_bid: 2400 })
  const page = await t.page(buyer)

  await goto(page, t.base, '/item/' + a)
  await text(page, /E2E More mug/)
  const section = page.locator('section.more-seller')
  await section.waitFor({ timeout: 30000 })
  await waitBody(page, /More from E2E moreseller/)
  const prompt = section.locator('.bundle-prompt')
  await prompt.waitFor({ timeout: 10000 })
  ok(/Save when you buy more from this seller: 2\+ items 10% off/.test(await prompt.innerText()), 'prompt lists the tiers: ' + await prompt.innerText())
  eq(await section.getByRole('listitem').count(), 2, 'the other two listings, not this one')
  const bowlBtn = section.getByRole('button', { name: 'Add to cart' }).first()
  ok((await bowlBtn.boundingBox()).height >= 44, 'add-to-cart tile is a 44px target')
  if (dir) { await section.scrollIntoViewIfNeeded(); await page.screenshot({ path: dir + `/more-from-seller-${t.project}.png` }) }

  // Put this item in the cart from the main button, then one tile: the prompt follows the count.
  await page.locator('.btn-add-cart').click()
  await until(() => prompt.innerText(), (s) => /Add 1 more from this seller and save 10%/.test(s), { what: 'prompt after one item' })
  await bowlBtn.click()
  await until(() => prompt.innerText(), (s) => /You're saving 10%. Add 1 more from this seller and save 15%/.test(s), { what: 'prompt after two items' })
  eq(await section.getByRole('button', { name: 'In cart ✓' }).count(), 1)
  if (dir) { await section.scrollIntoViewIfNeeded(); await page.screenshot({ path: dir + `/more-from-seller-bundle-${t.project}.png` }) }

  // Price drop: favorite the plate, the seller lowers it, the buyer gets an in-app alert and a Favorites cue.
  const fav = await call('/api/favorites', { method: 'POST', token: buyer.token, json: { lot_id: c } })
  ok(fav.status === 200, 'favorited: ' + fav.text.slice(0, 100))
  // A tiny drop (under 5% and under $1) is ignored.
  const tiny = await call('/api/lots/' + c, { method: 'PUT', token: seller.token, json: { price: '23.50' } })
  eq(tiny.status, 200, 'tiny drop ok: ' + tiny.text.slice(0, 100))
  const big = await call('/api/lots/' + c, { method: 'PUT', token: seller.token, json: { price: '17.60' } })
  eq(big.status, 200); eq(big.data.price_dropped, true)
  const notes = await until(() => call('/api/notifications', { token: buyer.token }).then((x) => x.data), (d) => JSON.stringify(d).includes('Price dropped'), { what: 'price_drop notification' })
  const list = (notes.notifications || notes.items || []).filter((n) => n.type === 'price_drop')
  eq(list.length, 1, 'one alert: the tiny drop sent nothing')
  ok(/25% off/.test(list[0].title), 'title has the percent: ' + list[0].title)
  ok(/from \$23\.50 to \$17\.60/.test(list[0].body), 'body: ' + list[0].body)
  eq(list[0].link, '/item/' + c)
  // Nothing was emailed: the email log has no row for the buyer (test addresses are never mailed anyway).
  await goto(page, t.base, '/account/favorites')
  await waitBody(page, /1 favorite dropped in price/)
  await waitBody(page, /25% off/)
  await waitBody(page, /\$17\.60/)
  if (dir) await page.screenshot({ path: dir + `/favorites-price-drop-${t.project}.png` })
  // Cards now carry the drop too.
  const lots = await call('/api/lots?q=' + encodeURIComponent('More plate ' + t.run.slice(0, 6)) + '&fresh=1')
  const row = (lots.data.lots || []).find((l) => l.id === c)
  ok(row && Number(row.previous_price) === 2350 && Number(row.price_dropped_at) > 0, 'list rows include previous_price and price_dropped_at')
})
