import { test } from '../lib/harness.mjs'
import { ADMIN_TOKEN } from '../lib/config.mjs'
import { call } from '../lib/api.mjs'
import { goto, ok, eq } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Feature 46: an Admin link in the top nav (admins only), grouped Account tabs, and an action-first admin Overview.
const shots = () => { const d = process.env.F46_SHOTS; if (d) mkdirSync(d, { recursive: true }); return d }
const box = (page, sel) => page.locator(sel).first().boundingBox()

test('account navigation: avatar menu and a plain sidebar on desktop, a drill-down list with back arrows on a phone, every old URL still works', { quick: true, quickMobile: true }, async (t) => {
  const user = await t.user('navuser')
  const page = await t.page(user)
  const sh = shots()
  const mobile = t.project === 'mobile'
  await goto(page, t.base, '/account')
  await page.locator('.account-shell').waitFor({ timeout: 25000 })
  eq(await page.locator('.nav-admin').count(), 0, 'no Admin link for an ordinary user')
  const waitPath = (re) => page.waitForURL(re, { timeout: 15000 })
  if (!mobile) {
    // The header avatar menu: the few links people use every day.
    const menuBtn = page.getByRole('button', { name: 'Account menu' })
    await menuBtn.click()
    const items = await page.locator('.account-menu-panel [role="menuitem"]').allInnerTexts()
    eq(items.map((x) => x.replace(/\d+$/, '').trim()).join('|'), 'Purchases|Sales|Following|Favorites|Wallet|Settings|Sign out', 'avatar menu entries (no Admin for ordinary users)')
    if (sh) await page.screenshot({ path: sh + '/nav-avatar-menu-desktop.png', clip: { x: 0, y: 0, width: page.viewportSize().width, height: 420 } })
    await page.keyboard.press('Escape')
    eq(await page.locator('.account-menu-panel').count(), 0, 'Escape closes the menu')
    await menuBtn.click(); await page.getByRole('menuitem', { name: 'Purchases' }).click(); await waitPath(/\/account\/orders/)
    // The sidebar: seven plain areas, the open one lists its sections, nothing in capitals.
    const side = page.locator('.account-sidebar')
    eq(await side.locator('.account-side-link').count(), 7, 'seven top-level entries')
    ok(!/^[A-Z ]{4,}$/.test((await side.locator('.account-side-link').allInnerTexts()).join('\n').split('\n').find((x) => /^[A-Z ]{4,}$/.test(x)) || ''), 'no all-caps labels')
    eq((await side.locator('.account-side-sublink').allInnerTexts()).join('|'), 'Orders|Bids|Returns|Claims', 'Purchases lists its sections')
    const pos1 = await side.boundingBox(); const content1 = await page.locator('.account-content').boundingBox()
    if (sh) await page.screenshot({ path: sh + '/nav-sidebar-desktop.png' })
    await side.getByRole('button', { name: 'Selling', exact: true }).click(); await waitPath(/\/account\/sales/)
    await side.locator('.account-side-sublink', { hasText: 'My listings' }).waitFor({ timeout: 15000 })
    eq((await side.locator('.account-side-sublink').allInnerTexts()).join('|'), 'Sales|Dashboard|My listings|Seller settings', 'Selling groups the seller tools')
    const pos2 = await side.boundingBox(); const content2 = await page.locator('.account-content').boundingBox()
    eq(Math.round(pos2.x), Math.round(pos1.x), 'sidebar keeps its column'); eq(Math.round(pos2.y), Math.round(pos1.y), 'sidebar keeps its place')
    eq(Math.round(content2.x), Math.round(content1.x), 'content keeps its column')
    await side.getByRole('button', { name: 'Settings', exact: true }).click(); await waitPath(/\/account\/settings-menu/)
    await page.getByRole('heading', { name: 'Settings' }).waitFor({ timeout: 10000 })
    ok((await page.locator('.account-hub .account-list-row').count()) >= 5, 'Settings page lists its sections')
    if (sh) await page.screenshot({ path: sh + '/nav-settings-desktop.png' })
    // Rarely used pages sit under Settings; the old URL highlights the right area.
    await goto(page, t.base, '/account/addresses')
    await page.locator('.account-side-sublink[aria-current="page"]').first().waitFor({ timeout: 15000 })
    eq((await page.locator('.account-side-sublink[aria-current="page"]').first().innerText()).trim(), 'Addresses', 'deep link /account/addresses lands in Settings > Addresses')
  } else {
    ok((await page.locator('.account-sidebar').count()) === 0, 'no sidebar on a phone')
    const menu = page.locator('.account-list-menu')
    await menu.waitFor({ timeout: 15000 })
    const rows = await menu.locator('.account-list-row').allInnerTexts()
    ok(rows.length === 7 && /Purchases/.test(rows[0]) && /Sign out/.test(rows[rows.length - 1]), 'list menu: ' + rows.map((r) => r.split('\n')[0]).join(' | '))
    if (sh) await page.screenshot({ path: sh + '/nav-list-menu-mobile.png' })
    await menu.getByRole('button', { name: /Purchases/ }).click(); await waitPath(/\/account\/purchases/)
    await page.locator('.account-hub').waitFor({ timeout: 10000 })
    eq(await page.locator('.account-hub .account-list-row').count(), 4, 'Purchases drills into four sections')
    ok((await page.getByRole('button', { name: 'Back to Account' }).count()) === 1, 'back arrow names where it goes')
    if (sh) await page.screenshot({ path: sh + '/nav-drilldown-mobile.png' })
    await page.locator('.account-hub').getByRole('button', { name: /Orders/ }).click(); await waitPath(/\/account\/orders/)
    await page.getByRole('button', { name: 'Back to Purchases' }).click(); await waitPath(/\/account\/purchases/)
    await page.getByRole('button', { name: 'Back to Account' }).click(); await page.waitForURL((u) => u.pathname === '/account', { timeout: 15000 })
    await page.locator('.account-list-menu').waitFor({ timeout: 10000 })
  }
  // Every old address still opens with the shell around it.
  for (const s of ['wallet', 'security', 'claims', 'settings', 'support', 'searches']) {
    await goto(page, t.base, '/account/' + s)
    await page.locator('.account-shell').waitFor({ timeout: 20000 })
    ok(!(await page.getByText('Sign in to see your account').count()), '/account/' + s + ' loads')
  }
})

test('admin: avatar-menu / Profile entry, action-first Overview with a Needs attention list, four headline numbers, the rest behind More stats', { quick: true }, async (t) => {
  if (!ADMIN_TOKEN) { t.note && t.note('no E2E_ADMIN_TOKEN: skipped'); return }
  const sh = shots()
  const page = await t.page({ name: 'e2e-admin', token: ADMIN_TOKEN }, 'admin')
  await goto(page, t.base, '/')
  eq(await page.locator('.nav-admin').count(), 0, 'no Admin text link in the header any more')
  if (t.project === 'mobile') {
    await page.locator('.tabbar .tab-item', { hasText: 'Profile' }).click()
    await page.locator('.account-list-menu').waitFor({ timeout: 20000 })
    if (sh) await page.screenshot({ path: sh + '/admin-entry-mobile.png' })
    await page.locator('.account-list-menu').getByRole('button', { name: /Admin/ }).click()
  } else {
    const menu = page.getByRole('button', { name: 'Account menu' })
    await menu.waitFor({ timeout: 25000 })
    await menu.click()
    ok((await page.getByRole('menuitem', { name: 'Admin' }).count()) === 1, 'Admin is in the avatar menu for admins')
    if (sh) await page.screenshot({ path: sh + '/admin-entry-desktop.png', clip: { x: 700, y: 0, width: 580, height: 420 } })
    await page.getByRole('menuitem', { name: 'Admin' }).click()
  }
  await page.waitForURL(/\/account\/admin/, { timeout: 15000 })
  await page.locator('.admin-attention').waitFor({ timeout: 25000 })
  // Needs attention: either the calm all-clear, or rows that each have a count and lead to a queue.
  await page.waitForFunction(() => !/Checking the queues/.test(document.body.innerText), null, { timeout: 25000 })
  const rows = await page.locator('.admin-attention-item').count()
  const clear = await page.locator('.admin-all-clear').count()
  ok(rows > 0 || clear === 1, 'attention list or All clear')
  const att = await call('/api/admin/attention', { token: ADMIN_TOKEN })
  ok(att.ok, 'attention endpoint: ' + att.status)
  const want = ['claims', 'returns', 'reports', 'moderation', 'tickets', 'flagged_users', 'stuck_orders', 'payments_flagged', 'reply_reports'].filter((k) => (att.data[k] || 0) > 0).length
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
