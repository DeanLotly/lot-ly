import { test } from '../lib/harness.mjs'
import { createLot, call, ageOfferHold } from '../lib/api.mjs'
import { goto, ok, eq, until, waitBody, click } from '../lib/ui.mjs'
import { checkoutDialog } from './03-buy-ship-review.mjs'

// Offers work in two steps: the seller accepts (nothing is sold or charged, the item is reserved for 24 hours),
// then the buyer presses Buy. A hold that runs out expires, and the buyer can withdraw before buying.
const offersOf = async (u) => (await call('/api/offers', { token: u.token })).data.offers || []
const orders = async (u) => (await call('/api/orders', { token: u.token })).data.orders || []
const lotOf = (id, token) => call('/api/lots/' + id + '?_=' + Date.now(), { token }).then((r) => r.data)
const ADDR = { name: 'Q', line1: '1 A St', city: 'Portland', state: 'OR', zip: '97201', country: 'US' }
const buy = (u, id) => call('/api/offers/buy', { method: 'POST', token: u.token, json: { offer_id: id } })

test('seller accepts, the item is held, the buyer presses Buy and checks out', { quick: true, quickMobile: true }, async (t) => {
  t.allowErrors(/40[39]/)
  const seller = await t.user('tsseller'), buyer = await t.user('tsbuyer'), other = await t.user('tsother')
  const title = `E2E Two step lamp ${t.run} ${t.project}${t.attempt}`
  const lotId = await createLot(seller, { title, starting_bid: 10000 })
  const sent = await call('/api/offers', { method: 'POST', token: buyer.token, json: { lot_id: lotId, amount: 70 } })
  eq(sent.status, 200, 'offer sent: ' + JSON.stringify(sent.data))
  const offerId = sent.data.id

  // The buyer can't buy before the seller accepts.
  eq((await buy(buyer, offerId)).status, 409, 'cannot buy a pending offer')

  // The seller accepts from Offers.
  const sp = await t.page(seller)
  await goto(sp, t.base, '/account/offers')
  await waitBody(sp, new RegExp(title.slice(0, 14)))
  await click(sp, 'Accept', { exact: true })
  const mine = (await until(() => offersOf(buyer), (o) => o.some((x) => x.id === offerId && x.status === 'accepted'), { what: 'offer accepted' })).find((x) => x.id === offerId)
  ok(mine.can_buy && mine.awaiting_buy && mine.can_withdraw, 'buyer can buy or withdraw')
  const left = mine.buy_by - Math.floor(Date.now() / 1000)
  ok(left > 23 * 3600 && left <= 24 * 3600 + 60, 'about 24 hours to buy: ' + left)

  // Accepting made no order and sold nothing.
  eq((await orders(buyer)).length, 0, 'no order yet')
  eq((await lotOf(lotId, buyer.token)).lot.status, 'active', 'still for sale to the buyer')
  const seen = await lotOf(lotId, other.token)
  eq(seen.lot.reserved, true, 'others see it as Reserved')
  const theirs = await call('/api/offers', { method: 'POST', token: other.token, json: { lot_id: lotId, amount: 90 } })
  ok(theirs.status >= 400, 'someone else cannot offer on it while it is held')
  const direct = await call('/api/purchase', { method: 'POST', token: other.token, json: { lot_id: lotId, address: ADDR } })
  eq(direct.status, 409, 'someone else cannot buy it while it is held'); eq(direct.data.code, 'reserved')
  eq((await buy(other, offerId)).status, 403, 'only the buyer can buy')
  ok((await lotOf(lotId, buyer.token)).accepted_offer, 'the item page offers the buyer a Buy button')

  // The buyer presses Buy on the offer card and gets the normal checkout at $70.
  const bp = await t.page(buyer)
  await goto(bp, t.base, '/account/offers')
  await waitBody(bp, /to buy/)
  await click(bp, 'Buy for $70.00', { exact: true })
  const ord = (await until(() => orders(buyer), (o) => o.length > 0, { what: 'order after Buy' }))[0]
  eq(ord.status, 'awaiting_checkout'); eq(ord.item_price ?? ord.amount ?? ord.price, 7000)
  await checkoutDialog(bp)
  // Only once: a second press, or a stale one, is refused.
  const again = await buy(buyer, offerId)
  eq(again.status, 409, 'second Buy refused'); eq(again.data.code, 'already_bought')
  eq((await lotOf(lotId, other.token)).lot.status, 'sold')
})

test('an accepted offer the buyer never buys expires, and the buyer can withdraw before buying', { quick: true }, async (t) => {
  t.allowErrors(/40[39]/)
  const seller = await t.user('tesseller'), buyer = await t.user('tesbuyer'), other = await t.user('tesother')
  const lotId = await createLot(seller, { title: `E2E Hold lapse ${t.run} ${t.project}${t.attempt}`, starting_bid: 10000 })
  const send = (amount) => call('/api/offers', { method: 'POST', token: buyer.token, json: { lot_id: lotId, amount } })
  const respond = (u, id, action) => call('/api/offers/respond', { method: 'POST', token: u.token, json: { offer_id: id, action } })

  // Expiry: 24 hours pass with no purchase.
  const o1 = (await send(70)).data.id
  ok((await respond(seller, o1, 'accepted')).data.reserved, 'accepted and held')
  eq((await respond(seller, o1, 'declined')).status, 409, 'an accepted offer is not open to decline')
  await ageOfferHold(o1)
  eq((await buy(buyer, o1)).status, 409, 'Buy after the deadline is refused')
  const gone = (await until(() => offersOf(buyer), (o) => o.some((x) => x.id === o1 && x.status === 'expired'), { what: 'offer expired' })).find((x) => x.id === o1)
  ok(!gone.can_buy && !gone.awaiting_buy, 'no Buy button once expired')
  eq((await lotOf(lotId, other.token)).lot.reserved, false, 'the hold is released')
  const notes = (await call('/api/notifications', { token: buyer.token })).data
  ok(JSON.stringify(notes).includes('Offer expired'), 'the buyer is told quietly')
  const sellerNotes = (await call('/api/notifications', { token: seller.token })).data
  ok(JSON.stringify(sellerNotes).includes('Offer expired'), 'the seller is told quietly')

  // Withdrawing an accepted offer releases the item at once, and someone else can then have it.
  const o2 = (await send(75)).data.id
  ok((await respond(seller, o2, 'accepted')).data.reserved, 'accepted again')
  eq((await respond(seller, o2, 'withdraw')).status, 403, 'the seller cannot withdraw it')
  ok((await respond(buyer, o2, 'withdraw')).ok, 'buyer withdraws before buying')
  eq((await buy(buyer, o2)).status, 409, 'cannot buy a withdrawn offer')
  const free = await call('/api/offers', { method: 'POST', token: other.token, json: { lot_id: lotId, amount: 80 } })
  eq(free.status, 200, 'released: another buyer can offer: ' + JSON.stringify(free.data))
  ok((await respond(seller, free.data.id, 'accepted')).data.reserved, 'and the seller can accept theirs')
})
