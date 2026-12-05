import { test } from '../lib/harness.mjs'
import { createLot, getLot, call } from '../lib/api.mjs'
import { goto, text, ok, eq, click, bodyText, waitBody, until } from '../lib/ui.mjs'


test('vacation mode hides listings and blocks buying, then lifts', { quick: true }, async (t) => {
  const seller = await t.user('vacseller'), buyer = await t.user('vacbuyer')
  const word = 'zqv' + t.run.replace(/[^a-z0-9]/g, '').slice(0, 6) + t.project[0] + t.attempt
  const lotId = await createLot(seller, { title: `${word} vacation lamp`, starting_bid: 2500 })
  const sp = await t.page(seller)
  await goto(sp, t.base, '/account/settings')
  await sp.getByLabel("I'm on vacation").check()
  await sp.getByPlaceholder("Hi! I'm away right now and will reply when I'm back.").fill('Back soon, e2e away message.')
  await sp.getByLabel(/Also hide my listings/).check() // hiding from search is optional now
  await click(sp, 'Save vacation settings')
  await until(() => call('/api/seller-settings', { token: seller.token }).then((r) => r.data.settings || r.data), (s) => s.vacation_mode, { what: 'vacation saved' })

  // A buyer opening the link sees the away state and cannot buy; search hides the listing.
  const bp = await t.page(buyer)
  await goto(bp, t.base, '/item/' + lotId)
  await text(bp, /vacation lamp/)
  await waitBody(bp, /Away|away/)
  eq(await bp.getByRole('button', { name: 'Buy', exact: true }).count(), 0, 'no Buy button while away')
  // Anonymous catalog reads are edge-cached for 45s by design, so bust the key.
  const found = await call('/api/lots?q=' + word + '&cb=' + Date.now())
  eq((found.data.lots || []).length, 0, 'hidden from search')
  const buy = await call('/api/purchase', { method: 'POST', token: buyer.token, json: { lot_id: lotId, address: { name: 'x', line1: '1 A St', city: 'Portland', state: 'OR', zip: '97201', country: 'US' } } })
  ok(!buy.ok, 'purchase rejected while away: ' + buy.status)

  // Back from vacation.
  await goto(sp, t.base, '/account/settings')
  // The saved state loads after the form paints; wait for it before flipping the switch.
  await sp.waitForFunction(() => [...document.querySelectorAll('label')].some((l) => /on vacation/.test(l.innerText) && l.querySelector('input').checked), null, { timeout: 20000 })
  await sp.getByLabel("I'm on vacation").uncheck()
  await click(sp, 'Save vacation settings')
  await until(() => call('/api/seller-settings', { token: seller.token }).then((r) => r.data.settings || r.data), (s) => !s.vacation_mode, { what: 'vacation switched off in settings' })
  await until(() => call('/api/lots?q=' + word + '&cb=' + Date.now()), (r) => (r.data.lots || []).some((l) => l.id === lotId), { what: 'listing visible again', timeout: 30000 })
  await goto(bp, t.base, '/item/' + lotId)
  await bp.getByRole('button', { name: 'Buy', exact: true }).waitFor({ timeout: 20000 })
})

test('bulk price change on selected listings', {}, async (t) => {
  const seller = await t.user('bulkseller'), buyer = await t.user('bulkbuyer')
  const stamp = `${t.run} ${t.project}${t.attempt}`
  const a = await createLot(seller, { title: `E2E Bulk one ${stamp}`, starting_bid: 4000 })
  const b = await createLot(seller, { title: `E2E Bulk two ${stamp}`, starting_bid: 6000 })
  await call('/api/favorites', { method: 'POST', token: buyer.token, json: { lot_id: a } })
  const sp = await t.page(seller)
  await goto(sp, t.base, '/account/listings')
  await waitBody(sp, new RegExp('Bulk one'))
  await sp.getByLabel(/^Select/).first().check().catch(async () => { await sp.locator('input[type=checkbox]').first().check() })
  await click(sp, 'Change price')
  await sp.getByLabel('Decrease by %').check()
  await sp.getByPlaceholder('10').fill('25')
  await waitBody(sp, /\$30\.00|\$45\.00/)
  await click(sp, 'Apply')
  const la = await until(() => getLot(a, seller.token), (l) => l.starting_bid === 3000, { what: 'lot a repriced' })
  eq(la.starting_bid, 3000)
  eq((await getLot(b, seller.token)).starting_bid, 4500)
  // The favoriter of lot a is told about the drop.
  await until(() => call('/api/notifications', { token: buyer.token }).then((r) => JSON.stringify(r.data)), (s) => s.includes('Price dropped'), { what: 'price drop notification' })
})
