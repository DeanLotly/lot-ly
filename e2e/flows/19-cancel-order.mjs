import { test } from '../lib/harness.mjs'
import { createLot, buyNow, orderAction, orderOf, me } from '../lib/api.mjs'
import { goto, ok, eq, click, waitBody, until } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

test('cancel: buyer cancels in the grace period, seller cancels with a reason, shipped orders stay put', {}, async (t) => {
  const seller = await t.user('cxseller'), buyer = await t.user('cxbuyer')
  const mk = (n) => createLot(seller, { title: `E2E Cancel ${n} ${t.run} ${t.project}${t.attempt}` })
  const [lotA, lotB, lotC] = [await mk('A'), await mk('B'), await mk('C')]
  // Only one unshipped order exists at each UI step, so the single 'Cancel order' button is the right one.
  const [a, c] = [await buyNow(buyer, lotA), await buyNow(buyer, lotC)]
  const before = (await me(buyer)).balance

  // The shipped order cannot be cancelled by either side.
  await orderAction(seller, c, 'ship', { carrier: 'USPS', tracking_number: '9400111899223197428490' })
  for (const who of [buyer, seller]) {
    const r = await orderAction(who, c, 'cancel', { reason: who === buyer ? 'changed_mind' : 'other' })
    eq(r.status, 409)
  }
  // A request is pointless (and refused) while the free grace period is open.
  eq((await orderAction(buyer, a, 'cancel-request', { reason: 'changed_mind' })).status, 409)
  // A reason is required, and a seller reason is not a buyer reason.
  eq((await orderAction(buyer, a, 'cancel', { reason: 'out_of_stock' })).status, 400)

  // Buyer cancels order A from the order card.
  const bp = await t.page(buyer)
  await goto(bp, t.base, '/account/orders')
  await click(bp, 'Cancel order')
  await bp.getByRole('combobox', { name: /Reason/ }).last().scrollIntoViewIfNeeded()
  if (process.env.F37_SHOTS) { mkdirSync(process.env.F37_SHOTS, { recursive: true }); await bp.screenshot({ path: process.env.F37_SHOTS + '/buyer-cancel-form.png', fullPage: false }) }
  await bp.getByRole('combobox', { name: /Reason/ }).last().selectOption('changed_mind')
  await click(bp, 'Confirm cancellation')
  await waitBody(bp, /You cancelled this order: I changed my mind/)
  let o = await until(() => orderOf(buyer, a), (x) => x.status === 'refunded', { what: 'order A refunded' })
  eq(o.cancel_by, 'buyer')
  ok(o.cancelled_at)
  eq((await me(buyer)).balance, before + o.total)

  // Seller cancels order B from the sales tab.
  const b = await buyNow(buyer, lotB)
  const sp = await t.page(seller)
  await goto(sp, t.base, '/account/sales')
  await sp.getByRole('heading', { name: /Sales \(\d+\)/ }).waitFor({ timeout: 20000 })
  await click(sp, 'Cancel order')
  await sp.getByRole('combobox', { name: /Reason/ }).last().selectOption('out_of_stock')
  await click(sp, 'Confirm cancellation')
  // Cancelled orders move to the Done tab, so open it to read the cancelled line.
  await until(() => orderOf(buyer, b), (x) => x.status === 'refunded', { what: 'order B refunded' })
  await sp.getByRole('tab', { name: /Done/ }).click()
  await waitBody(sp, /You cancelled this order: Item is no longer available/)
  o = await until(() => orderOf(buyer, b), (x) => x.status === 'refunded', { what: 'order B refunded' })
  eq(o.cancel_by, 'seller')
  eq(o.cancel_reason, 'out_of_stock')
  eq((await me(buyer)).balance, before + o.total * 2)
  // Double cancel is refused.
  eq((await orderAction(seller, b, 'cancel', { reason: 'other' })).status, 409)

  // The buyer sees the seller's cancellation.
  await goto(bp, t.base, '/account/orders')
  await waitBody(bp, /The seller cancelled this order: Item is no longer available/)
  if (process.env.F37_SHOTS) await bp.screenshot({ path: process.env.F37_SHOTS + '/buyer-cancelled.png', fullPage: false })
})
