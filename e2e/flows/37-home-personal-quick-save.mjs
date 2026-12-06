import { test } from '../lib/harness.mjs'
import { createLot, call } from '../lib/api.mjs'
import { goto, text, ok, eq, waitBody, until } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Feature 52: signed-in home rails (Recently viewed, Because you favorited) and one-click Save search in the results header.
test('signed-in home shows Recently viewed and Because you favorited rails', { quick: true, quickMobile: true, timeout: 180000 }, async (t) => {
  const dir = process.env.F52_SHOTS; if (dir) mkdirSync(dir, { recursive: true })
  const seller = await t.user('railsseller'), buyer = await t.user('railsbuyer')
  const tag = `${t.run} ${t.project}${t.attempt}`
  const viewed = await createLot(seller, { title: `E2E Viewed tray ${tag}`, starting_bid: 1800, category: 'home' })
  const fav = await createLot(seller, { title: `E2E Fav mug ${tag}`, starting_bid: 2200, category: 'home' })
  await createLot(seller, { title: `E2E Because bowl ${tag}`, starting_bid: 1600, category: 'home' })
  await createLot(seller, { title: `E2E Because plate ${tag}`, starting_bid: 1900, category: 'home' })
  const r = await call('/api/favorites', { method: 'POST', token: buyer.token, json: { lot_id: fav } })
  eq(r.status, 200, 'favorited: ' + r.text.slice(0, 120))
  const v = await call('/api/recent-views', { method: 'POST', token: buyer.token, json: { lot_id: viewed } })
  eq(v.status, 200, 'view recorded: ' + v.text.slice(0, 120))
  const personal = await until(
    () => call('/api/home-personal', { token: buyer.token }).then((x) => x.data),
    (d) => d && d.because && (d.because.lots || []).length > 0,
    { what: 'because-you-favorited lots' }
  )
  ok(/Because you favorited E2E Fav mug/.test(personal.because.title), 'title: ' + personal.because.title)
  ok(personal.because.lots.every((l) => l.id !== fav), 'favorited item is not in the because rail')
  ok(personal.because.lots.some((l) => /Because bowl|Because plate|Viewed tray/.test(l.title)), 'same-category items appear')

  const page = await t.page(buyer)
  await goto(page, t.base, '/')
  await waitBody(page, /Recently viewed/)
  await waitBody(page, /E2E Viewed tray/)
  await waitBody(page, /Because you favorited/)
  await waitBody(page, /E2E Because bowl|E2E Because plate|E2E Viewed tray/)
  if (dir) await page.screenshot({ path: dir + `/home-personal-${t.project}.png`, fullPage: true })
})

test('search results header saves the search in one tap', { quick: true, quickMobile: true, timeout: 120000 }, async (t) => {
  const dir = process.env.F52_SHOTS; if (dir) mkdirSync(dir, { recursive: true })
  const seller = await t.user('qsseller'), buyer = await t.user('qsbuyer')
  const word = 'zqf' + t.run.replace(/[^a-z0-9]/g, '').slice(0, 6) + t.project[0] + t.attempt
  await createLot(seller, { title: `${word} quick lamp`, starting_bid: 2700 })
  const page = await t.page(buyer)
  await goto(page, t.base, `/search?q=${word}`)
  await waitBody(page, /Matching items/)
  await waitBody(page, /1 item\b/)
  const btn = page.getByRole('button', { name: 'Save search', exact: true })
  await btn.waitFor({ timeout: 15000 })
  if (dir) await page.screenshot({ path: dir + `/quick-save-before-${t.project}.png` })
  await btn.click()
  await page.getByRole('button', { name: 'Saved', exact: true }).waitFor({ timeout: 15000 })
  if (dir) await page.screenshot({ path: dir + `/quick-save-after-${t.project}.png` })
  const list = await until(() => call('/api/saved-searches', { token: buyer.token }).then((r) => r.data.searches || []), (s) => s.length === 1, { what: 'search stored in one tap' })
  ok(list[0].name.toLowerCase().includes(word), 'auto name: ' + list[0].name)
})
