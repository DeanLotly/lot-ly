import { test } from '../lib/harness.mjs'
import { createLot } from '../lib/api.mjs'
import { goto, ok, eq, waitBody } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

const SHOTS = process.env.CATFIX_SHOTS || ''

function resetMetrics(page) {
  return page.evaluate(() => {
    window.__cls = 0
    window.__shifts = []
    window.__rawCls = 0
    window.__rawShifts = []
    if (!window.__clsHooked) {
      window.__clsHooked = true
      try {
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) {
            window.__rawCls = (window.__rawCls || 0) + e.value
            window.__rawShifts = window.__rawShifts || []
            window.__rawShifts.push({ v: Number(e.value.toFixed(4)), input: !!e.hadRecentInput, t: Math.round(e.startTime) })
            if (!e.hadRecentInput) window.__cls += e.value
          }
        }).observe({ type: 'layout-shift', buffered: true })
      } catch {}
    }
  })
}

function measure(page) {
  return page.evaluate(() => {
    const filtersBtn = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Filters')
    const grid = document.querySelector('.market-grid-slot')
    const head = document.querySelector('.market-feed-head')
    const toolbar = document.querySelector('.browse-toolbar')
    const title = document.querySelector('.browse-toolbar-title')
    const gap = (filtersBtn && grid)
      ? Math.round(grid.getBoundingClientRect().top - filtersBtn.getBoundingClientRect().bottom)
      : null
    const titleToGrid = (title && grid)
      ? Math.round(grid.getBoundingClientRect().top - title.getBoundingClientRect().bottom)
      : null
    const hole = (() => {
      if (!filtersBtn || !grid) return 0
      const a = filtersBtn.getBoundingClientRect()
      const b = grid.getBoundingClientRect()
      // empty space in the page-shell between the toolbar and the grid
      return Math.max(0, Math.round(b.top - a.bottom))
    })()
    return {
      href: location.pathname + location.search,
      scroll: Math.round(window.scrollY),
      cls: Number((window.__cls || 0).toFixed(4)),
      rawCls: Number((window.__rawCls || 0).toFixed(4)),
      matching: !!(title && /Matching items|Recently sold/.test(title.textContent)),
      matchingText: !!/Matching items/.test(document.body.innerText),
      forYouBtn: [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'For you'),
      newestBtn: [...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Newest'),
      tune: /Tune your feed/.test(document.body.innerText),
      sorts: document.querySelectorAll('select.filter-sort, select[aria-label="Sort"]').length,
      save: [...document.querySelectorAll('button')].some((b) => /^(Save search|Saved)$/.test(b.textContent.trim())),
      hero: !!document.querySelector('.hero-band'),
      rails: !!document.querySelector('.hearth-sections'),
      head: !!head,
      toolbar: !!toolbar,
      gap,
      titleToGrid,
      hole,
      chipSports: [...document.querySelectorAll('.cat-chip')].some((b) => b.textContent.trim() === 'Sports' && b.classList.contains('is-active')),
    }
  })
}

async function assertResults(t, page, { where }) {
  const m = await measure(page)
  ok(!m.forYouBtn, `${where}: For you should not show on results (${JSON.stringify(m)})`)
  ok(!m.newestBtn, `${where}: Newest toggle should not show on results`)
  ok(!m.tune, `${where}: Tune your feed should not show on results`)
  eq(m.sorts, 1, `${where}: exactly one sort control, got ${m.sorts}`)
  ok(m.save, `${where}: Save search should be in the toolbar`)
  ok(m.matchingText, `${where}: Matching items heading should be present`)
  ok(!m.hero, `${where}: home hero should be hidden`)
  ok(!m.rails, `${where}: home rails should be hidden`)
  ok(!m.head, `${where}: In the market header should be hidden`)
  ok(m.scroll <= 8, `${where}: page should stay at the top, scroll=${m.scroll}`)
  ok(m.gap != null && m.gap <= 96, `${where}: items should sit under the toolbar, gap=${m.gap}`)
  return m
}

test('category chip shows one sort row and does not jump', { quick: true, quickMobile: true, timeout: 180000 }, async (t) => {
  if (SHOTS) mkdirSync(SHOTS, { recursive: true })
  const seller = await t.user('catfixseller')
  const buyer = await t.user('catfixbuyer')
  const tag = `${t.run} ${t.project}${t.attempt}`
  await createLot(seller, { title: `E2E Sports puck ${tag}`, starting_bid: 1800, category: 'sports' })
  const page = await t.page(buyer)
  await goto(page, t.base, '/')
  await waitBody(page, /In the market|Just listed|For you/)
  await resetMetrics(page)

  const tile = page.locator('.cat-tile, .cat-chip', { hasText: /^Sports$/ }).first()
  await tile.waitFor({ timeout: 20000 })
  await tile.click()
  await page.waitForURL(/\/c\/sports/, { timeout: 15000 })
  await waitBody(page, /Matching items/)
  await page.locator('select.filter-sort, select[aria-label="Sort"]').first().waitFor({ timeout: 15000 })
  await page.waitForTimeout(800)
  const afterChip = await assertResults(t, page, { where: 'Sports tile' })
  await resetMetrics(page)
  await page.waitForTimeout(800)
  const settled = await measure(page)
  ok((settled.cls || 0) <= 0.1, `Sports tile: settled CLS ${settled.cls} should stay near 0`)
  ok(afterChip.chipSports, 'Sports chip is selected')
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/after-sports-${t.project}.png`, fullPage: true })
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/after-sports-view-${t.project}.png`, fullPage: false })

  // Scrolled home, then a chip click, should still land at the top with one toolbar.
  const all = page.locator('.cat-chip', { hasText: /^All$/ }).first()
  await all.click()
  await page.waitForURL((u) => u.pathname === '/', { timeout: 15000 })
  await waitBody(page, /In the market|Just listed/)
  const home = await measure(page)
  ok(home.hero || home.rails, 'All returns to the home layout')
  ok(!home.matching, 'All is not a results view')
  if (home.forYouBtn) ok(home.newestBtn, 'home can show For you / Newest')

  // Sticky chips appear once the category tiles have left the top of the viewport.
  // One scroll can undershoot on desktop if the home rails are still settling, and
  // Sports can sit off-screen in the chip row. Scroll until the sentinel is past the
  // top, wait for any chip, then bring Sports into view.
  await page.locator('.tiles-sentinel').waitFor({ timeout: 15000 })
  for (let i = 0; i < 8; i++) {
    const past = await page.evaluate(() => {
      const s = document.querySelector('.tiles-sentinel')
      if (!s) return false
      const bottom = s.getBoundingClientRect().bottom
      if (bottom <= 0) return true
      window.scrollTo(0, Math.ceil(window.scrollY + bottom + 48))
      return false
    })
    if (past) break
    await page.waitForTimeout(150)
  }
  await page.locator('.cat-chip').first().waitFor({ timeout: 15000 })
  await resetMetrics(page)
  const chip = page.locator('.cat-chip', { hasText: /^Sports$/ }).first()
  await chip.scrollIntoViewIfNeeded()
  await chip.waitFor({ state: 'visible', timeout: 10000 })
  await chip.click()
  await page.waitForURL(/\/c\/sports/, { timeout: 15000 })
  await waitBody(page, /Matching items/)
  await page.waitForTimeout(800)
  const afterScroll = await assertResults(t, page, { where: 'Sports chip after scroll' })
  await resetMetrics(page)
  await page.waitForTimeout(800)
  const settledScroll = await measure(page)
  ok((settledScroll.cls || 0) <= 0.1, `Sports chip after scroll: settled CLS ${settledScroll.cls} should stay near 0`)
  ok(afterScroll.chipSports, 'Sports chip stays selected after a mid-page click')

  // Search results use the same single toolbar.
  await goto(page, t.base, '/search?q=lamp')
  await waitBody(page, /Matching items/)
  await page.waitForTimeout(600)
  await assertResults(t, page, { where: 'search results' })
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/after-search-${t.project}.png`, fullPage: false })
})
