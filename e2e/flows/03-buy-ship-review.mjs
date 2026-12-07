import { test } from '../lib/harness.mjs'
import { createLot, orderOf, orders, call } from '../lib/api.mjs'
import { goto, text, ok, eq, click, until } from '../lib/ui.mjs'

/** Fill the checkout dialog's address and confirm. */
export async function checkoutDialog(page, { fillAddress = true } = {}) {
  await page.getByText('Checkout', { exact: true }).first().waitFor({ state: 'visible', timeout: 20000 })
  const confirm = page.getByRole('button', { name: /^(Confirm|Continue to payment) ·/ })
  await confirm.waitFor({ state: 'visible', timeout: 20000 })
  if (fillAddress && await page.getByPlaceholder('Full name').count()) {
    const name = page.getByPlaceholder('Full name')
    if (!(await name.inputValue())) {
      await name.fill('E2E Buyer')
      await page.getByPlaceholder('Address line 1').fill('12 Market St')
      await page.getByPlaceholder('City').fill('Portland')
      await page.getByPlaceholder('State').fill('OR')
      await page.getByPlaceholder('ZIP').fill('97201')
    }
    if (process.env.F48_SHOTS) await page.screenshot({ path: `${process.env.F48_SHOTS}/checkout-labels-${page.viewportSize() && page.viewportSize().width < 600 ? 'mobile' : 'desktop'}.png` }).catch(() => {})
  }
  await confirm.click()
}

test('buy now, ship with tracking, deliver, confirm and review', { quick: true, quickMobile: true }, async (t) => {
  const seller = await t.user('seller'), buyer = await t.user('buyer')
  const title = `E2E Buy lamp ${t.run} ${t.project}${t.attempt}`
  const lotId = await createLot(seller, { title, starting_bid: 3000 })

  // Buyer purchases in the UI.
  const bp = await t.page(buyer)
  await goto(bp, t.base, '/item/' + lotId)
  await text(bp, new RegExp(title.slice(0, 18)))
  await bp.getByRole('button', { name: 'Buy', exact: true }).click()
  await checkoutDialog(bp)
  await bp.getByText('Checkout', { exact: true }).waitFor({ state: 'detached', timeout: 20000 })
  const buyerOrders = await orders(buyer)
  const ord = buyerOrders.find((o) => o.lot_id === lotId || (o.title || '').includes(title.slice(0, 18)))
  ok(ord, 'order exists for buyer'); eq(ord.status, 'pending')
  // fresh=1: anonymous reads of a listing are cached for up to 15s, so a plain read right after a sale can still say "active".
  const lot = (await call('/api/lots/' + lotId + '?fresh=1')).data.lot || {}
  ok(['sold', 'pending'].includes(lot.status) || lot.status !== 'active', 'lot is no longer active: ' + lot.status)

  // Seller ships with a tracking number in the UI.
  const sp = await t.page(seller)
  await goto(sp, t.base, '/account/sales')
  await sp.getByRole('heading', { name: /Sales \(1\)/ }).waitFor({ timeout: 20000 })
  await sp.getByPlaceholder('Tracking number').fill('9400111899223197428490')
  await sp.getByLabel('Carrier').selectOption({ label: 'USPS (recommended)' }).catch(() => sp.getByLabel('Carrier').selectOption('USPS'))
  await click(sp, 'Mark as shipped')
  const o = await until(() => orderOf(seller, ord.id), (x) => x.status === 'shipped', { what: 'order shipped' })
  eq(o.tracking_number, '9400111899223197428490')

  // Buyer marks delivered, then confirms receipt in the UI.
  await goto(bp, t.base, '/account/orders')
  await click(bp, 'Mark as delivered')
  await bp.getByRole('button', { name: "Everything's OK" }).waitFor({ timeout: 20000 })
  await bp.getByRole('button', { name: "Everything's OK" }).click()
  await bp.getByRole('button', { name: "Yes, everything's OK" }).click()
  await text(bp, /Order complete/)
  eq((await orderOf(buyer, ord.id)).status, 'confirmed')

  // Review the seller: 4 stars and a comment.
  await text(bp, /Leave a review of/)
  await bp.getByText('☆', { exact: true }).nth(3).click()
  await bp.getByPlaceholder('How did it go? (optional)').fill('Fast shipping, as described. E2E review.')
  await click(bp, 'Submit review')
  await text(bp, /You rated/)
  const rv = await orderOf(buyer, ord.id)
  eq(rv.my_review.rating, 4)
  // Seller sees it on their side.
  await goto(sp, t.base, '/account/sales')
  await sp.getByRole('heading', { name: /Sales \(1\)/ }).waitFor({ timeout: 20000 })
  await text(sp, /rated you/)
})
