import { test } from '../lib/harness.mjs'
import { createLot, call, getLot } from '../lib/api.mjs'
import { goto, text, ok, eq, click, waitBody, until } from '../lib/ui.mjs'

test('auction: proxy bid, outbid and quick-bid', { quick: true }, async (t) => {
  const seller = await t.user('aucseller'), a = await t.user('bidderA'), b = await t.user('bidderB')
  const title = `E2E Auction clock ${t.run} ${t.project}${t.attempt}`
  const lotId = await createLot(seller, { title, listing_type: 'auction', starting_bid: 1000, duration_hours: 24 })

  // A sets a private max of $12 in the UI and is winning at the minimum.
  const pa = await t.page(a)
  await goto(pa, t.base, '/item/' + lotId)
  await text(pa, new RegExp(title.slice(0, 18)))
  await pa.getByPlaceholder('Your max bid').fill('12')
  await click(pa, 'Set max bid')
  await waitBody(pa, /You're winning/)
  let lot = await until(() => getLot(lotId, a.token), (l) => l.my_bid_state === 'winning', { what: 'A winning' })
  ok(lot.current_bid <= 1200 && lot.my_max === 1200, `proxy keeps A at the minimum with a private max: current ${lot.current_bid}, max ${lot.my_max}`)
  const seen = await getLot(lotId, b.token)
  ok(seen.my_max == null || seen.my_max === 0, 'A\'s max is not exposed to other bidders')

  // B bids below A's max: B is outbid straight away and the price moves up for A's proxy.
  const pb = await t.page(b)
  await goto(pb, t.base, '/item/' + lotId)
  await text(pb, new RegExp(title.slice(0, 18)))
  await pb.getByPlaceholder('Your max bid').fill('11')
  await click(pb, 'Set max bid')
  await waitBody(pb, /Outbid/)
  lot = await getLot(lotId, a.token)
  eq(lot.my_bid_state, 'winning', 'A still winning after B bid under the max')

  // B quick-bids the third step, which clears A's $12 max.
  // Wait for the quick-bid buttons to reflect the refreshed minimum before tapping the third step.
  const fresh = await getLot(lotId, b.token)
  const want = '$' + ((fresh.min_bid + 2 * (fresh.bid_increment || 100)) / 100).toFixed(2)
  await pb.locator('.bid-quick-btn').nth(2).filter({ hasText: want }).waitFor({ timeout: 15000 }).catch(async (e) => { throw new Error(`quick buttons never showed ${want} (min_bid ${fresh.min_bid}, increment ${fresh.bid_increment}); buttons: ${JSON.stringify(await pb.locator('.bid-quick-btn').allInnerTexts())}`) })
  await pb.locator('.bid-quick-btn').nth(2).click()
  await until(() => getLot(lotId, b.token), (l) => l.my_bid_state === 'winning', { what: 'B winning after quick bid' })
  lot = await getLot(lotId, a.token)
  eq(lot.my_bid_state, 'outbid', 'A is outbid')
  const notes = await call('/api/notifications', { token: a.token })
  ok(JSON.stringify(notes.data).includes('Outbid') || /outbid/i.test(JSON.stringify(notes.data)), 'A has an outbid notification')

  // A sees the Outbid state on the listing.
  await goto(pa, t.base, '/item/' + lotId)
  await waitBody(pa, /Outbid/)
  await goto(pa, t.base, '/account/bids')
  await waitBody(pa, /Your bid: \$\d+\.\d\d · Current: \$12\.50/)
})
