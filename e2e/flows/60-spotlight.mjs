import { test } from '../lib/harness.mjs'
import { call, createLot, buyNow, orderAction, PASSWORD } from '../lib/api.mjs'
import { RUN } from '../lib/config.mjs'
import { goto, ok, eq, match, text, until, overflow } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Spotlight: free credits for "list 5, sell 1", invite bonus, using a credit, boosted results, and paid Spotlights "Coming soon".
const shots = () => { const d = process.env.F70_SHOTS; if (d) mkdirSync(d, { recursive: true }); return d }
const status = (u) => call('/api/spotlight', { token: u.token }).then((r) => r.data)

test('spotlight: earn free Spotlights, invite bonus, use one, boosted first in results, buying is coming soon', { quick: true, quickMobile: true, timeout: 300000 }, async (t) => {
  const sh = shots()
  const inviter = await t.user('spotinviter'), buyer = await t.user('spotbuyer')
  const word = `E2ESpot${t.run.replace(/[^a-z0-9]+/g, '').slice(0, 6)}${t.project[0]}${t.attempt}`

  const s0 = await status(inviter)
  eq(s0.credits, 0); eq(s0.purchase_enabled, false); eq(s0.price_cents, 199)
  match(String(s0.invite_url), /^https:\/\/lot-ly\.com\/\?ref=[a-z0-9]{8}$/)
  const code = s0.invite_code

  // Same device as the inviter (same IP and browser as the inviter's session): the invite is ignored.
  const sameEmail = `qa-e2e-spotsame-${t.project[0]}${t.attempt}-${RUN}@lot-ly.test`
  const same = await call('/api/register', { method: 'POST', headers: { 'User-Agent': 'node' }, json: { email: sameEmail, password: PASSWORD, name: 'E2E spot same', ref: code } })
  ok(same.ok, 'register same-device ' + same.status)
  // A friend on another device: linked to the inviter.
  const friendEmail = `qa-e2e-spotfriend-${t.project[0]}${t.attempt}-${RUN}@lot-ly.test`
  const reg = await call('/api/register', { method: 'POST', headers: { 'User-Agent': 'E2E-Spotlight-Friend/1.0' }, json: { email: friendEmail, password: PASSWORD, name: 'E2E spot friend', ref: code } })
  ok(reg.ok, 'register friend ' + reg.status)
  const friend = { token: reg.data.token, id: reg.data.user.id, email: friendEmail, password: PASSWORD }
  await call('/api/me/feed-prefs', { method: 'PUT', token: friend.token, json: { skipped: true } })
  eq((await status(inviter)).invited, 1, 'only the friend counts as invited')

  // List 5 and sell 1 (delivered).
  const ids = []
  for (let i = 0; i < 5; i++) ids.push(await createLot(friend, { title: `${word} item ${i} vintage mug`, starting_bid: 1200 + i }))
  const mid = await status(friend)
  eq(mid.progress.listed, 5); eq(mid.progress.sales, 0); eq(mid.credits, 0)
  const oid = await buyNow(buyer, ids[0])
  await orderAction(friend, oid, 'ship', { carrier: 'USPS', tracking_number: '9400111899223197428490' })
  await orderAction(buyer, oid, 'deliver')
  const earned = await until(() => status(friend), (d) => d.credits === 3, { what: 'friend earned 3 credits' })
  eq(earned.earned, true)
  eq((await status(friend)).credits, 3, 'awarded once')
  const inv = await until(() => status(inviter), (d) => d.credits === 1, { what: 'inviter got +1' })
  eq(inv.invites_qualified, 1)

  // Buying stays off until card payments are set up.
  const pay = await call('/api/lots/' + ids[1] + '/spotlight', { method: 'POST', token: friend.token, json: { pay: true } })
  eq(pay.status, 503); eq(pay.data.coming_soon, true)
  const buy = await call('/api/spotlight/buy', { method: 'POST', token: friend.token, json: {} })
  eq(buy.status, 503)
  // Someone else's listing cannot be Spotlighted.
  eq((await call('/api/lots/' + ids[1] + '/spotlight', { method: 'POST', token: inviter.token, json: {} })).status, 403)

  // Use one credit on the oldest unsold listing; it moves to the top of Newest results.
  const use = await call('/api/lots/' + ids[1] + '/spotlight', { method: 'POST', token: friend.token, json: {} })
  eq(use.status, 200); eq(use.data.credits, 2)
  ok(use.data.spotlight_until > Date.now() / 1000 + 2.9 * 86400)
  eq((await call('/api/lots/' + ids[1] + '/spotlight', { method: 'POST', token: friend.token, json: {} })).status, 409)
  const res = await until(
    () => call('/api/lots?q=' + encodeURIComponent(word) + '&cb=' + Date.now(), { token: buyer.token }).then((r) => r.data),
    (d) => Array.isArray(d.spotlight) && d.spotlight.some((l) => l.id === ids[1]),
    { what: 'spotlight listing returned with page 1' },
  )
  ok(res.lots.some((l) => l.id === ids[1] && l.spotlight_until > 0))
  const row = await call('/api/lots?spotlight=1&q=' + encodeURIComponent(word) + '&cb=' + Date.now(), { token: buyer.token })
  eq(row.data.lots.map((l) => l.id).join(','), ids[1])

  // UI: search shows the Spotlight listing first with its tag.
  const page = await t.page(buyer)
  await goto(page, t.base, '/search?q=' + encodeURIComponent(word))
  const first = page.locator('.lot-card').first()
  await first.waitFor({ timeout: 25000 })
  await until(async () => (await first.innerText()), (s) => /item 1/.test(s) && /Spotlight/.test(s), { what: 'first card is the Spotlight listing with its tag' })
  const o = await overflow(page)
  ok(o.over <= 0, 'no sideways scroll ' + JSON.stringify(o))
  if (sh) await page.screenshot({ path: sh + `/search-${t.project}.png` })

  // UI: the friend's listing manager shows credits, progress and the buttons.
  const fp = await t.page(friend)
  await goto(fp, t.base, '/account/listings')
  const card = fp.locator('.spotlight-card .spotlight-credits')
  await card.waitFor({ timeout: 25000 })
  await until(async () => card.innerText(), (s) => /2 free Spotlights/.test(s), { what: 'credits on the account card' })
  const on = fp.locator('.my-lot-row', { hasText: `${word} item 1` }).locator('.spotlight-on')
  await on.waitFor({ timeout: 20000 })
  match(await on.innerText(), /In Spotlight · 3 days left/)
  const useBtn = fp.locator('.my-lot-row', { hasText: `${word} item 2` }).locator('.spotlight-use-btn')
  await useBtn.waitFor({ timeout: 20000 })
  match(await useBtn.innerText(), /Spotlight for 3 days · 2 free left/)
  await useBtn.click()
  await text(fp, /Your listing is in Spotlight for 3 days/, 20000)
  await until(() => status(friend), (d) => d.credits === 1, { what: 'credit used from the listing manager' })
  if (sh) await fp.screenshot({ path: sh + `/listings-${t.project}.png`, fullPage: true })

  // A seller with no credits sees "Coming soon" and a plain progress line.
  const bLot = await createLot(buyer, { title: `${word} buyer lamp`, starting_bid: 900 })
  await goto(page, t.base, '/account/listings')
  const prog = page.locator('.spotlight-card .spotlight-progress')
  await prog.waitFor({ timeout: 25000 })
  match(await prog.innerText(), /List 5 items and make 1 sale to earn 3 free Spotlights\. 1 of 5 listed, 0 of 1 sold\./)
  const soon = page.locator('.my-lot-row', { hasText: `${word} buyer lamp` }).locator('.spotlight-soon-btn')
  await soon.waitFor({ timeout: 20000 })
  match(await soon.innerText(), /Spotlight · \$1\.99 · Coming soon/)
  eq(await soon.isDisabled(), true)
  if (sh) await page.screenshot({ path: sh + `/listings-none-${t.project}.png`, fullPage: true })
  ok(bLot)
})
