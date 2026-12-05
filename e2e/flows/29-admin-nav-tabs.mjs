import { test } from '../lib/harness.mjs'
import { ADMIN_TOKEN } from '../lib/config.mjs'
import { call } from '../lib/api.mjs'
import { goto, ok, eq } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Feature 46: an Admin link in the top nav (admins only), grouped Account tabs, and an action-first admin Overview.
const shots = () => { const d = process.env.F46_SHOTS; if (d) mkdirSync(d, { recursive: true }); return d }
const box = (page, sel) => page.locator(sel).first().boundingBox()

test('account tabs: grouped on desktop, a fading swipe row on a phone, and they never move when you switch sections', { quick: true, quickMobile: true }, async (t) => {
  const user = await t.user('tabsuser')
  const page = await t.page(user)
  const sh = shots()
  await goto(page, t.base, '/account')
  await page.locator('.account-tabs').first().waitFor({ timeout: 25000 })
  const mobile = t.project === 'mobile'
  const tabs = page.locator('.account-tabs [aria-current], .account-tabs [role="link"]')
  ok((await tabs.count()) >= 20, 'every section has a pill (' + (await tabs.count()) + ')')
  eq(await page.locator('.nav-admin').count(), 0, 'no Admin link for an ordinary user')
  eq(await page.locator('.account-tabs [role="link"]:has-text("Admin")').count(), 0, 'no Admin pill for an ordinary user')
  const before = await box(page, '.account-tabs')
  if (!mobile) {
    ok((await page.locator('.account-tab-group').count()) >= 4, 'sections are grouped')
    for (const g of ['Buying', 'Selling', 'Account']) ok((await page.locator('.account-tab-group-label', { hasText: g }).count()) === 1, g + ' group label')
    const vw = page.viewportSize().width
    const rects = await tabs.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, w: r.width } }))
    ok(rects.every((r) => r.w > 0 && r.l >= 0 && r.r <= vw + 1), 'every pill is on screen with no scrolling')
    const sw = await page.locator('.account-tabs').first().evaluate((e) => e.scrollWidth - e.clientWidth)
    ok(sw <= 1, 'the tab area never scrolls sideways on desktop (' + sw + ')')
  } else {
    ok((await page.locator('.account-tabs.is-scroll').count()) === 1, 'phone keeps one swipe row')
    await page.locator('.account-tabs-arrow.is-right').waitFor({ timeout: 8000 })
    await page.locator('.account-tabs-arrow.is-right').click()
    await page.locator('.account-tabs-arrow.is-left').waitFor({ timeout: 8000 })
  }
  if (sh) await page.screenshot({ path: sh + `/account-tabs-${t.project}.png` })
  // Switching sections keeps the tab block exactly where it was.
  const target = page.locator('.account-tabs [role="link"]:has-text("Addresses")').first()
  await target.scrollIntoViewIfNeeded()
  await target.click()
  await page.waitForURL(/\/account\/addresses/, { timeout: 15000 })
  await page.locator('.account-tabs [aria-current="page"]').first().waitFor({ timeout: 10000 })
  const after = await box(page, '.account-tabs')
  eq(Math.round(after.height), Math.round(before.height), 'tab block keeps its height when the section changes')
  eq(Math.round(after.y + (await page.evaluate(() => window.scrollY))), Math.round(before.y), 'tab block keeps its place')
})

test('admin: top-nav link, action-first Overview with a Needs attention list, four headline numbers, the rest behind More stats', { quick: true }, async (t) => {
  if (!ADMIN_TOKEN) { t.note && t.note('no E2E_ADMIN_TOKEN: skipped'); return }
  const sh = shots()
  const page = await t.page({ name: 'e2e-admin', token: ADMIN_TOKEN }, 'admin')
  await goto(page, t.base, '/')
  const link = page.locator('.nav-admin')
  await link.waitFor({ timeout: 25000 })
  if (sh) await page.screenshot({ path: sh + `/admin-nav-link-${t.project}.png`, clip: { x: 0, y: 0, width: page.viewportSize().width, height: 150 } })
  await link.click()
  await page.waitForURL(/\/account\/admin/, { timeout: 15000 })
  await page.locator('.admin-attention').waitFor({ timeout: 25000 })
  // Needs attention: either the calm all-clear, or rows that each have a count and lead to a queue.
  await page.waitForFunction(() => !/Checking the queues/.test(document.body.innerText), null, { timeout: 25000 })
  const rows = await page.locator('.admin-attention-item').count()
  const clear = await page.locator('.admin-all-clear').count()
  ok(rows > 0 || clear === 1, 'attention list or All clear')
  const att = await call('/api/admin/attention', { token: ADMIN_TOKEN })
  ok(att.ok, 'attention endpoint: ' + att.status)
  const want = ['claims', 'returns', 'reports', 'moderation', 'tickets', 'flagged_users', 'stuck_orders', 'payments_flagged'].filter((k) => (att.data[k] || 0) > 0).length
  eq(rows > 0 ? await page.locator('.admin-attention-item').count() : 0, want, 'only queues with something in them are listed')
  if (rows > 0) {
    const key = await page.locator('.admin-attention-item').first().getAttribute('data-queue')
    await page.locator('.admin-attention-item').first().click()
    await page.locator('.admin-subtabs [aria-selected="true"]').first().waitFor({ timeout: 10000 })
    ok(!(await page.locator('.admin-attention').count()), 'a row opens its queue (' + key + ')')
    await page.locator('.admin-subtabs [role="tab"]:has-text("Overview")').first().click()
    await page.locator('.admin-attention').waitFor({ timeout: 10000 })
  }
  eq(await page.locator('.admin-headline > *').count(), 4, 'four headline numbers')
  await page.locator('.admin-headline').getByText('GMV', { exact: true }).waitFor({ timeout: 25000 })
  for (const l of ['Orders', 'New members', 'Active listings']) await page.locator('.admin-headline').getByText(l, { exact: true }).waitFor({ timeout: 5000 })
  eq(await page.getByText('Searches with no results').count(), 0, 'charts and tables are collapsed by default')
  eq(await page.getByText('Daily confirmed GMV').count(), 0, 'no charts until asked')
  // Sub-tabs wrap rather than scroll.
  const sw = await page.locator('.admin-subtabs').evaluate((e) => e.scrollWidth - e.clientWidth)
  ok(sw <= 1, 'admin sub-tabs do not scroll sideways')
  const names = await page.locator('.admin-subtabs [role="tab"]').allInnerTexts()
  ok(!names.some((n) => /^Stats/.test(n)) && !names.some((n) => /^Returns/.test(n)) && !names.some((n) => /^Moderation/.test(n)), 'overlapping tabs are merged: ' + names.join(' | '))
  if (sh) await page.screenshot({ path: sh + `/admin-overview-${t.project}.png` })
  await page.locator('.admin-more-toggle').click()
  await page.getByText('Daily confirmed GMV').first().waitFor({ timeout: 15000 })
  await page.getByText('Searches with no results').first().waitFor({ timeout: 15000 })
  // Test searches stay out of the demand list.
  const rowsText = await page.locator('#admin-more-stats').innerText()
  ok(!/\bfrsh[a-z0-9]{6,}/i.test(rowsText), 'no e2e-generated queries in the zero-result list')
  if (sh) await page.screenshot({ path: sh + `/admin-more-stats-${t.project}.png`, fullPage: true })
})
