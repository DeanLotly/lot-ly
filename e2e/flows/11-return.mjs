import { test } from '../lib/harness.mjs'
import { createLot, buyNow, orderAction, orderOf } from '../lib/api.mjs'
import { goto, ok, eq, click, waitBody, until } from '../lib/ui.mjs'

test('return: request, accept, ship back, receive and refund', {}, async (t) => {
  const seller = await t.user('retseller'), buyer = await t.user('retbuyer')
  const title = `E2E Return jacket ${t.run} ${t.project}${t.attempt}`
  const lotId = await createLot(seller, { title, return_policy: '14' })
  const oid = await buyNow(buyer, lotId)
  await orderAction(seller, oid, 'ship', { carrier: 'USPS', tracking_number: '9400111899223197428490' })
  await orderAction(buyer, oid, 'deliver')

  // Buyer requests a return from the order card.
  const bp = await t.page(buyer)
  await goto(bp, t.base, '/account/orders')
  await click(bp, 'Request a return')
  await bp.locator('select').last().selectOption({ index: 1 })
  await click(bp, 'Submit request')
  await waitBody(bp, /Return requested/)
  let o = await until(() => orderOf(buyer, oid), (x) => x.return_id, { what: 'return created' })
  eq(o.return_status, 'requested')

  // Seller accepts in the UI.
  const sp = await t.page(seller)
  await goto(sp, t.base, '/account/sales')
  await sp.getByRole('heading', { name: /Sales \(1\)/ }).waitFor({ timeout: 20000 })
  await click(sp, 'Accept return')
  await until(() => orderOf(seller, oid), (x) => x.return_status === 'accepted', { what: 'return accepted' })

  // Buyer ships it back with tracking.
  await goto(bp, t.base, '/account/orders')
  await waitBody(bp, /Return accepted/)
  await bp.getByPlaceholder('Return tracking number').fill('9400111899223197428001')
  await bp.getByRole('button', { name: 'Add tracking' }).click()
  await until(() => orderOf(buyer, oid), (x) => x.return_status === 'shipped', { what: 'return shipped' })

  // Seller confirms receipt, which refunds the buyer.
  sp.on('dialog', (d) => d.accept())
  await goto(sp, t.base, '/account/sales')
  await sp.getByRole('heading', { name: /Sales \(1\)/ }).waitFor({ timeout: 20000 })
  await sp.getByRole('button', { name: 'Confirm return received' }).click()
  o = await until(() => orderOf(buyer, oid), (x) => x.return_status === 'refunded' || x.status === 'refunded', { what: 'return refunded' })
  ok(o)
  await goto(bp, t.base, '/account/orders')
  await waitBody(bp, /Refunded/)
})
