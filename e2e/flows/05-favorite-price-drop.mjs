import { test } from '../lib/harness.mjs'
import { createLot, call } from '../lib/api.mjs'
import { goto, text, ok, eq, bodyText, waitBody, until } from '../lib/ui.mjs'

test('favorite a listing and see the price drop', { quick: true }, async (t) => {
  const seller = await t.user('dropseller'), buyer = await t.user('dropbuyer')
  const title = `E2E Drop vase ${t.run} ${t.project}${t.attempt}`
  const lotId = await createLot(seller, { title, starting_bid: 6000 })
  const page = await t.page(buyer)
  await goto(page, t.base, '/item/' + lotId)
  await text(page, new RegExp(title.slice(0, 16)))
  await page.getByRole('button', { name: 'Favorite' }).last().click()
  const favs = await until(() => call('/api/favorites', { token: buyer.token }).then((r) => r.data), (d) => JSON.stringify(d).includes(lotId), { what: 'favorite saved' })
  ok(favs, 'favorite stored')

  // Favorites page lists it.
  await goto(page, t.base, '/account/favorites')
  await waitBody(page, new RegExp(title.slice(0, 16)))

  // Seller drops the price $60 -> $45.
  const r = await call('/api/lots/' + lotId, { method: 'PUT', token: seller.token, json: { price: '45' } })
  eq(r.status, 200, 'price edit ok: ' + r.text.slice(0, 120))
  eq(r.data.price_dropped, true)

  // Buyer gets a notification and the item page shows the drop.
  const notes = await until(() => call('/api/notifications', { token: buyer.token }).then((x) => x.data), (d) => JSON.stringify(d).includes('Price dropped'), { what: 'price_drop notification' })
  ok(notes)
  await goto(page, t.base, '/')
  await page.getByRole('button', { name: /Notifications/ }).first().click()
  await waitBody(page, /Price dropped/)
  await goto(page, t.base, '/item/' + lotId)
  await waitBody(page, /\$45\.00/)
  await waitBody(page, /\$60\.00/)
})
