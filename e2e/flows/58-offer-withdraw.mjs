import { test } from '../lib/harness.mjs'
import { createLot, call } from '../lib/api.mjs'
import { goto, ok, eq, until, waitBody } from '../lib/ui.mjs'

// A buyer can take back their own pending offer; the seller's Offers page then shows it as Withdrawn.
test('buyer withdraws a pending offer and the seller sees Withdrawn', { quick: true }, async (t) => {
  t.allowErrors(/40[39]/)
  const seller = await t.user('wdseller'), buyer = await t.user('wdbuyer')
  const title = `E2E Withdraw vase ${t.run} ${t.project}${t.attempt}`
  const lotId = await createLot(seller, { title, starting_bid: 10000 })
  const sent = await call('/api/offers', { method: 'POST', token: buyer.token, json: { lot_id: lotId, amount: 70 } })
  eq(sent.status, 200, 'offer sent: ' + JSON.stringify(sent.data))
  const offersOf = async (u) => (await call('/api/offers', { token: u.token })).data.offers || []
  const mine = (await offersOf(buyer)).find((o) => o.lot_id === lotId)
  ok(mine && mine.can_withdraw === true, 'buyer can withdraw their pending offer')
  const theirs = (await offersOf(seller)).find((o) => o.lot_id === lotId)
  ok(theirs && !theirs.can_withdraw, 'seller cannot withdraw a buyer offer')

  // Seller trying to withdraw is refused.
  eq((await call('/api/offers/respond', { method: 'POST', token: seller.token, json: { offer_id: mine.id, action: 'withdraw' } })).status, 403, 'seller refused')

  // Buyer clicks "Withdraw offer" on their Offers page.
  const bp = await t.page(buyer)
  await goto(bp, t.base, '/account/offers')
  await waitBody(bp, new RegExp(title.slice(0, 14)))
  await bp.getByRole('button', { name: 'Withdraw offer', exact: true }).first().click()
  await until(() => offersOf(buyer), (o) => o.some((x) => x.id === mine.id && x.status === 'withdrawn'), { what: 'offer withdrawn' })
  await goto(bp, t.base, '/account/offers')
  await waitBody(bp, /Withdrawn/)
  eq(await bp.getByRole('button', { name: 'Withdraw offer', exact: true }).count(), 0, 'no withdraw button once withdrawn')

  // Seller's view shows Withdrawn, and the seller can't accept it any more.
  const sp = await t.page(seller)
  await goto(sp, t.base, '/account/offers')
  await waitBody(sp, /Withdrawn/)
  const after = (await offersOf(seller)).find((o) => o.id === mine.id)
  ok(after && !after.can_accept, 'seller cannot accept a withdrawn offer')
  eq((await call('/api/offers/respond', { method: 'POST', token: buyer.token, json: { offer_id: mine.id, action: 'withdraw' } })).status, 409, 'second withdraw refused')
})
