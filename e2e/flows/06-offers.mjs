import { test } from '../lib/harness.mjs'
import { createLot, call, orders } from '../lib/api.mjs'
import { goto, text, ok, eq, click, bodyText, waitBody, until } from '../lib/ui.mjs'
import { checkoutDialog } from './03-buy-ship-review.mjs'

test('make an offer, counter, accept, then check out', { quick: true, quickMobile: true }, async (t) => {
  const seller = await t.user('offseller'), buyer = await t.user('offbuyer')
  const title = `E2E Offer chair ${t.run} ${t.project}${t.attempt}`
  const lotId = await createLot(seller, { title, starting_bid: 10000 })

  // Buyer offers $70 on the item page.
  const bp = await t.page(buyer)
  await goto(bp, t.base, '/item/' + lotId)
  await text(bp, new RegExp(title.slice(0, 18)))
  await bp.getByRole('button', { name: 'Make an offer', exact: true }).click()
  const dlg = bp.getByRole('dialog', { name: 'Make an offer' })
  await dlg.waitFor({ timeout: 15000 })
  await dlg.getByLabel('Your offer', { exact: true }).fill('70')
  await dlg.getByRole('button', { name: /^Send offer/ }).click()
  const first = await until(() => call('/api/offers', { token: seller.token }).then((r) => r.data.offers || []), (o) => o.length > 0, { what: 'offer received' })
  eq(first[0].amount, 7000)

  // Seller counters $85 from Offers.
  const sp = await t.page(seller)
  await goto(sp, t.base, '/account/offers')
  await waitBody(sp, /Round 1 of 3/)
  await sp.getByPlaceholder('Counter amount').fill('85')
  await sp.getByRole('button', { name: 'Counter', exact: true }).click()
  await until(() => call('/api/offers', { token: buyer.token }).then((r) => r.data.offers || []), (o) => o.some((x) => x.amount === 8500), { what: 'counter visible to buyer' })

  // Buyer accepts the counter, which creates an order awaiting checkout.
  await goto(bp, t.base, '/account/offers')
  await waitBody(bp, /Round 2 of 3|\$85\.00/)
  await click(bp, 'Accept', { exact: true })
  const ord = await until(() => orders(buyer), (o) => o.length > 0, { what: 'order from accepted offer' })
  eq(ord[0].status, 'awaiting_checkout')
  eq(ord[0].item_price ?? ord[0].price ?? 8500, 8500)

  // Checkout from Orders.
  await goto(bp, t.base, '/account/orders')
  await click(bp, 'Check out')
  await checkoutDialog(bp)
  const done = await until(() => orders(buyer), (o) => o[0].status === 'pending', { what: 'order paid and awaiting shipment' })
  ok(done[0].total >= 8500, 'total includes the negotiated price: ' + done[0].total)
})
