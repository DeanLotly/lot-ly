import { test } from '../lib/harness.mjs'
import { createLot, call } from '../lib/api.mjs'
import { API } from '../lib/config.mjs'
import { ok, eq } from '../lib/ui.mjs'

// Feature 50: throwaway QA sellers never show on public surfaces (home rails, browse, search, suggestions, similar items, sitemap).
// Only requests with the QA key (this suite) or the QA member themself see them. A plain visitor request has neither.
const plain = async (path, headers = {}) => {
  const r = await fetch(API + path, { headers })
  const text = await r.text()
  let data = null
  try { data = JSON.parse(text) } catch { /* not json */ }
  return { status: r.status, data, text }
}
const word = (t, p) => p + t.run.replace(/[^a-z0-9]+/g, '').slice(0, 6) + t.project[0] + t.attempt

test('QA listings stay off every public surface for a plain visitor, but this suite and the QA seller still see them', { quick: true, projects: ['desktop'], timeout: 120000 }, async (t) => {
  const seller = await t.user('qahide')
  const w = word(t, 'qah')
  const title = `E2E ${w} hidden lamp`
  const lotId = await createLot(seller, { title, category: 'home' })
  const q = encodeURIComponent(w)
  const has = (d) => JSON.stringify(d || {}).includes(lotId)

  // The suite (QA key) sees it in search and the newest list; a plain visitor does not.
  const withKey = await call(`/api/lots?q=${q}&fresh=1`)
  ok(has(withKey.data), 'QA key request sees the listing')
  const newestKey = await call('/api/lots?limit=40&fresh=1')
  ok(has(newestKey.data), 'QA key request sees it among the newest')
  for (const path of [`/api/lots?q=${q}`, `/api/lots?q=${q}&fresh=1`, '/api/lots?limit=60', '/api/lots?limit=60&sort=newest&fresh=1', '/api/lots?max_price=20&limit=60', `/api/lots?category=home&limit=60`]) {
    const r = await plain(path)
    eq(r.status, 200, path)
    ok(!r.text.includes(lotId) && !r.text.includes(w), 'plain visitor must not see the QA listing on ' + path)
  }
  const sugg = await plain(`/api/search/suggest?q=${q}`).catch(() => null)
  if (sugg && sugg.status === 200) ok(!sugg.text.includes(w), 'suggestions hide it')
  const sm = await plain('/api/sitemap')
  ok(!sm.text.includes(lotId) && !sm.text.includes(seller.username || 'zzzz-none'), 'sitemap hides the QA seller')
  // Signed in as someone else: still hidden. As the QA seller: visible.
  const other = await t.user('qahide2')
  const asOther = await plain(`/api/lots?q=${q}&fresh=1`, { Authorization: 'Bearer ' + other.token })
  ok(!asOther.text.includes(lotId), 'another member does not see it')
  const asSelf = await plain(`/api/lots?q=${q}&fresh=1`, { Authorization: 'Bearer ' + seller.token })
  ok(asSelf.text.includes(lotId), 'the QA seller sees their own listing')
  // The shop page API and similar items follow the same rule.
  const second = await createLot(seller, { title: `E2E ${w} second lamp`, category: 'home' })
  const item = await plain('/api/lots/' + encodeURIComponent(second))
  ok(item.status === 200 || item.status === 404, 'item request answered')
  ok(!JSON.stringify([item.data && item.data.similar, item.data && item.data.more_from_seller]).includes(lotId), 'similar items and more-from-seller hide QA listings')
  const itemKey = await call('/api/lots/' + encodeURIComponent(second) + '?fresh=1')
  ok(JSON.stringify(itemKey.data.more_from_seller || []).includes(lotId), 'the suite still sees its own seller\'s other listing')
})

import { goto, text } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

test('card heart: a soft round 32px button with no square box, filled when saved, same size and place on rails and in the grid', { quick: true, quickMobile: true, timeout: 120000 }, async (t) => {
  const me = await t.user('heart50')
  const dir = process.env.F50_SHOTS; if (dir) mkdirSync(dir, { recursive: true })
  const page = await t.page(me)
  await goto(page, t.base, '/')
  await page.locator('.hearth-rail-card .watch-btn').first().waitFor({ timeout: 30000 })
  const style = (loc) => loc.evaluate((el) => { const c = getComputedStyle(el); const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), radius: c.borderTopLeftRadius, border: c.borderTopWidth, shadow: c.boxShadow, label: el.getAttribute('aria-label'), pressed: el.getAttribute('aria-pressed') } })
  const rail = page.locator('.hearth-rail-card .watch-btn').first()
  const s0 = await style(rail)
  eq(s0.w, 32, 'rail heart is 32px wide'); eq(s0.h, 32, 'rail heart is 32px tall')
  eq(s0.border, '0px', 'no outline box'); ok(parseFloat(s0.radius) >= 16, 'round: ' + s0.radius); ok(s0.shadow && s0.shadow !== 'none', 'soft shadow')
  ok(/favorites|watchlist/i.test(s0.label), 'has an aria-label: ' + s0.label); eq(s0.pressed, 'false')
  // Saving fills the heart and moves nothing.
  const card = page.locator('.hearth-rail-card').first()
  const abs = () => card.evaluate((el) => { const r = el.getBoundingClientRect(); return JSON.stringify([Math.round(r.x + scrollX), Math.round(r.y + scrollY), Math.round(r.width), Math.round(r.height)]) })
  const before = await abs()
  await rail.click()
  await page.locator('.hearth-rail-card .watch-btn.is-on').first().waitFor({ timeout: 15000 })
  eq(await abs(), before, 'the card does not jump')
  eq(await rail.getAttribute('aria-pressed'), 'true')
  eq(await rail.locator('svg').evaluate((e) => getComputedStyle(e).fill !== 'none' && e.getAttribute('fill') === 'currentColor'), true, 'filled heart')
  if (dir) { await card.scrollIntoViewIfNeeded(); await page.screenshot({ path: dir + `/card-heart-rail-saved-${t.project}.png` }) }
  // Grid cards (search results) use the same button.
  await goto(page, t.base, '/search?q=yoga')
  const grid = page.locator('.lot-card .watch-btn').first()
  await grid.waitFor({ timeout: 30000 })
  const g = await style(grid)
  eq(g.w, 32, 'grid heart is 32px'); eq(g.border, '0px'); eq(g.h, 32)
  if (dir) await page.screenshot({ path: dir + `/card-heart-grid-${t.project}.png` })
  // Undo, so the member's favorites are empty again.
  await goto(page, t.base, '/')
  const saved = page.locator('.hearth-rail-card .watch-btn.is-on').first()
  await saved.waitFor({ timeout: 20000 }).then(() => saved.click(), () => {})
  void text
})
