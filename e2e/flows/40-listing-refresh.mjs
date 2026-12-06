import { test } from '../lib/harness.mjs'
import { createLot, call, getLot } from '../lib/api.mjs'
import { goto, text, ok, eq, match, until } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Feature 57: a seller can refresh an active listing to the top of Newest, then wait 24 hours.
const shotsDir = () => {
  const d = process.env.F57_SHOTS || '/workspace/lot-ly-notes/f57/shots'
  mkdirSync(d, { recursive: true })
  return d
}

test('refresh a listing to the top of Newest, then wait 24 hours', { quick: true, quickMobile: true, timeout: 180000 }, async (t) => {
  const seller = await t.user('f57rseller')
  const word = `E2ERefresh${t.run}${t.project}${t.attempt}`
  const olderTitle = `${word} older chair`
  const newerTitle = `${word} newer lamp`
  const olderId = await createLot(seller, { title: olderTitle, starting_bid: 1500 })
  const newerId = await createLot(seller, { title: newerTitle, starting_bid: 1600 })
  const sh = shotsDir()

  const listed = await until(
    () => call('/api/lots?q=' + encodeURIComponent(word) + '&sort=newest', { token: seller.token }).then((r) => r.data),
    (d) => Array.isArray(d.lots) && d.lots[0] && d.lots[0].id === newerId && d.lots.some((l) => l.id === olderId),
    { what: 'newer listing is first in Newest before the refresh' },
  )
  eq(listed.lots[0].id, newerId)

  const before = await getLot(olderId, seller.token)
  eq(before.can_refresh, true)
  eq(before.refresh_label, 'Refresh to top')
  const createdAt = before.created_at

  const page = await t.page(seller)
  await goto(page, t.base, '/item/' + olderId)
  await text(page, new RegExp(olderTitle))
  const itemBtn = page.locator('.refresh-listing-btn')
  await itemBtn.waitFor({ timeout: 20000 })
  eq((await itemBtn.innerText()).trim(), 'Refresh to top')
  if (sh) await page.screenshot({ path: sh + `/item-refresh-before-${t.project}.png`, fullPage: true })
  await itemBtn.click()
  await text(page, /Your listing is back at the top of Newest|You can refresh again in 24h/, 20000)
  await page.getByRole('button', { name: /You can refresh again in 24h/ }).waitFor({ timeout: 20000 })
  if (sh) await page.screenshot({ path: sh + `/item-refresh-after-${t.project}.png`, fullPage: true })

  const after = await until(
    () => getLot(olderId, seller.token),
    (l) => l.can_refresh === false && l.bumped_at > 0 && l.created_at === createdAt,
    { what: 'listing recorded the refresh and kept created_at' },
  )
  ok(after.bumped_at >= createdAt)
  eq(after.created_at, createdAt)
  match(after.refresh_label, /You can refresh again in 24h/)

  const resorted = await until(
    () => call('/api/lots?q=' + encodeURIComponent(word) + '&sort=newest', { token: seller.token }).then((r) => r.data),
    (d) => Array.isArray(d.lots) && d.lots[0] && d.lots[0].id === olderId,
    { what: 'refreshed listing is first in Newest' },
  )
  eq(resorted.lots[0].id, olderId)
  ok(resorted.lots.some((l) => l.id === newerId))

  const blocked = await call('/api/lots/' + olderId + '/refresh', { method: 'POST', token: seller.token })
  eq(blocked.status, 429)
  match(String(blocked.data.error || ''), /You can refresh again in 24h/)

  await goto(page, t.base, '/account/listings')
  await text(page, new RegExp(olderTitle))
  const row = page.locator('.my-lot-row', { hasText: olderTitle })
  await row.waitFor({ timeout: 20000 })
  match(await row.locator('.refresh-listing-btn').innerText(), /You can refresh again in 24h/)
  if (sh) await page.screenshot({ path: sh + `/listings-refresh-${t.project}.png`, fullPage: true })
})
