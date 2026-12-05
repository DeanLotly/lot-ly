import { test } from '../lib/harness.mjs'
import { createLot, buyNow, orderAction, call, admin } from '../lib/api.mjs'
import { makePng } from '../lib/png.mjs'
import { goto, text, ok, eq, click, waitBody, until } from '../lib/ui.mjs'

async function deliveredOrder(seller, buyer, title) {
  const lotId = await createLot(seller, { title })
  const oid = await buyNow(buyer, lotId)
  await orderAction(seller, oid, 'ship', { carrier: 'USPS', tracking_number: '9400111899223197428490' })
  await orderAction(buyer, oid, 'deliver')
  return oid
}
const claimsOf = (u) => call('/api/claims', { token: u.token }).then((r) => r.data.claims || [])

test('claim: open with a photo, seller refunds; admin resolves a second', { quick: true }, async (t) => {
  const seller = await t.user('claimseller'), buyer = await t.user('claimbuyer')
  const t1 = `E2E Claim kettle ${t.run} ${t.project}${t.attempt}`
  const t2 = `E2E Claim toaster ${t.run} ${t.project}${t.attempt}`
  const o1 = await deliveredOrder(seller, buyer, t1)
  const o2 = await deliveredOrder(seller, buyer, t2)

  // Buyer opens a claim from the order card with a photo.
  const bp = await t.page(buyer)
  await goto(bp, t.base, '/account/orders')
  const card = bp.locator('div', { hasText: t1 }).filter({ has: bp.getByRole('button', { name: /Open a claim/ }) }).last()
  await card.getByRole('button', { name: /Open a claim/ }).click()
  await bp.getByText('Open a Buyer Protection claim').waitFor({ timeout: 20000 })
  await bp.locator('select').last().selectOption('not_as_described')
  await bp.getByPlaceholder('What went wrong?').fill('The kettle arrived dented, see the attached photo.')
  await bp.locator('input[type=file][multiple]').setInputFiles({ name: 'dent.png', mimeType: 'image/png', buffer: makePng(300, 200, [200, 60, 60]) })
  await bp.getByRole('button', { name: /Submit|Open claim|Send/ }).last().click()
  const c1 = (await until(() => claimsOf(buyer), (c) => c.some((x) => x.order_id === o1), { what: 'claim 1 created' })).find((x) => x.order_id === o1)
  eq(c1.reason, 'not_as_described'); eq(c1.status, 'open')

  // Seller sees it and accepts the refund in the UI (confirm dialog accepted).
  const sp = await t.page(seller)
  sp.on('dialog', (d) => d.accept())
  await goto(sp, t.base, '/account/claims')
  await sp.getByText(t1).first().click()
  await sp.getByRole('button', { name: 'Accept & refund buyer' }).click()
  const done = await until(() => claimsOf(seller), (c) => c.find((x) => x.id === c1.id && x.status === 'resolved_refund'), { what: 'claim 1 refunded' })
  ok(done)
  await waitBody(sp, /Refunded|buyer refunded/)

  // Second claim opened over the API, closed by an admin in favor of the seller.
  const c2r = await call('/api/claims', { method: 'POST', token: buyer.token, json: { order_id: o2, reason: 'other', description: 'Second claim for the admin path.' } })
  ok(c2r.ok, 'claim 2 opened: ' + c2r.text.slice(0, 120))
  const id2 = c2r.data.claim.id
  const d = await call('/api/claims/' + id2 + '/action', { method: 'POST', token: seller.token, json: { action: 'dispute', note: 'Item was fine.' } })
  ok(d.ok, 'seller disputes: ' + d.text.slice(0, 120))
  const es = await call('/api/claims/' + id2 + '/action', { method: 'POST', token: buyer.token, json: { action: 'escalate' } })
  ok(es.ok, 'buyer escalates: ' + es.text.slice(0, 120))
  const rr = await admin('/api/claims/' + id2 + '/resolve', { method: 'POST', json: { outcome: 'release', note: 'e2e admin close' } })
  ok(rr.ok, 'admin resolve: ' + rr.status + ' ' + rr.text.slice(0, 160))
  await goto(bp, t.base, '/account/claims')
  await waitBody(bp, /Closed, seller paid/)
})
