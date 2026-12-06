import { test } from '../lib/harness.mjs'
import { createLot, buyNow, orderAction, call } from '../lib/api.mjs'
import { goto, text, ok, eq, click, waitBody, until } from '../lib/ui.mjs'

const claimsOf = (u) => call('/api/claims', { token: u.token }).then((r) => r.data.claims || [])

test('claim return: offer, accept, ship back, confirm and refund', { quick: true, quickMobile: true }, async (t) => {
  const seller = await t.user('clretseller'), buyer = await t.user('clretbuyer')
  const title = `E2E Claim return mug ${t.run} ${t.project}${t.attempt}`
  const lotId = await createLot(seller, { title })
  const oid = await buyNow(buyer, lotId)
  await orderAction(seller, oid, 'ship', { carrier: 'USPS', tracking_number: '9400111899223197428490' })
  await orderAction(buyer, oid, 'deliver')

  const opened = await call('/api/claims', { method: 'POST', token: buyer.token, json: { order_id: oid, reason: 'not_as_described', description: 'The mug arrived chipped. I would like to send it back.' } })
  ok(opened.ok, 'claim opened: ' + opened.text.slice(0, 160))
  const claimId = opened.data.claim.id

  // Seller offers a return from the claim page.
  const sp = await t.page(seller)
  await goto(sp, t.base, '/account/claims')
  await sp.getByText(title).first().click()
  await click(sp, 'Offer a return')
  const offered = (await until(() => claimsOf(seller), (c) => c.find((x) => x.id === claimId && x.status === 'return_offered'), { what: 'return offered' })).find((x) => x.id === claimId)
  ok(offered)

  // Buyer accepts the offer and is asked for return tracking.
  const bp = await t.page(buyer)
  await goto(bp, t.base, '/account/claims')
  await bp.getByText(title).first().click()
  await click(bp, 'Accept return offer')
  const accepted = (await until(() => claimsOf(buyer), (c) => c.find((x) => x.id === claimId && x.status === 'return_accepted' && x.return && x.return.id), { what: 'return accepted and opened' })).find((x) => x.id === claimId)
  eq(accepted.return.status, 'accepted')
  await waitBody(bp, /Ship the item back|Add tracking|Return tracking number/)
  await bp.getByPlaceholder('Return tracking number').fill('9400111899223197428001')
  await bp.getByRole('button', { name: 'Add tracking' }).click()
  const shipped = (await until(() => claimsOf(buyer), (c) => c.find((x) => x.id === claimId && x.return && x.return.status === 'shipped'), { what: 'return shipped' })).find((x) => x.id === claimId)
  eq(shipped.return.tracking_number, '9400111899223197428001')
  await waitBody(bp, /9400111899223197428001/)

  // Seller confirms receipt, which refunds the buyer and closes the claim.
  sp.on('dialog', (d) => d.accept())
  await goto(sp, t.base, '/account/claims')
  await sp.getByText(title).first().click()
  await sp.getByRole('button', { name: 'Confirm return received' }).waitFor({ timeout: 20000 })
  await sp.getByRole('button', { name: 'Confirm return received' }).click()
  const closed = (await until(() => claimsOf(seller), (c) => c.find((x) => x.id === claimId && x.status === 'resolved_refund'), { what: 'claim refunded after return' })).find((x) => x.id === claimId)
  ok(closed)
  eq(closed.return.status, 'refunded')
  await waitBody(sp, /Refunded|buyer refunded|buyer has been refunded/)

  await goto(bp, t.base, '/account/claims')
  await bp.getByText(title).first().click()
  await waitBody(bp, /Refunded|buyer refunded/)
})
