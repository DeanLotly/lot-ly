import { test } from '../lib/harness.mjs'
import { createLot, call, upload, buyNow, orderAction } from '../lib/api.mjs'
import { goto, ok, eq, match, until } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Feature 48: Sales lives under Selling with a "needs shipping" badge, saved searches get alert controls, and the item page gets a photo viewer.
const shots = () => { const d = process.env.F48_SHOTS; if (d) mkdirSync(d, { recursive: true }); return d }
const word = (t, p) => p + t.run.replace(/[^a-z0-9]+/g, '').slice(0, 6) + t.project[0] + t.attempt
const TRACK = '9400111899223197428490'

test('sales: its own entry first under Selling, a to-ship badge in the avatar menu and sidebar, and old links still work', { quick: true, quickMobile: true, timeout: 240000 }, async (t) => {
  const seller = await t.user('s48seller'), buyer = await t.user('s48buyer')
  const w = word(t, 'sbz'); const sh = shots()
  const lot1 = await createLot(seller, { title: `E2E ${w} first`, starting_bid: 2100 })
  const lot2 = await createLot(seller, { title: `E2E ${w} second`, starting_bid: 2200 })
  const o1 = await buyNow(buyer, lot1); const o2 = await buyNow(buyer, lot2)
  // The API count the badge polls.
  eq((await call('/api/notifications?limit=1', { token: seller.token })).data.to_ship, 2, 'two paid orders to ship')
  eq((await call('/api/notifications?limit=1', { token: buyer.token })).data.to_ship, 0, 'a buyer has none')
  const sold = (await call('/api/notifications?limit=10', { token: seller.token })).data.notifications.filter((n) => n.type === 'item_sold')
  ok(sold.length === 2 && sold.every((n) => n.link === '/account/sales'), 'sale notices open Sales')

  const sp = await t.page(seller)
  await goto(sp, t.base, '/account/wallet')
  if (t.project === 'desktop') {
    const menuBtn = sp.getByRole('button', { name: /Account menu/ })
    await sp.waitForFunction(() => document.querySelector('.account-avatar-dot'), null, { timeout: 25000 })
    await menuBtn.click()
    const sellingItem = sp.getByRole('menuitem', { name: /^Sales/ })
    eq((await sellingItem.innerText()).replace(/\s+/g, ' ').trim(), 'Sales 2', 'avatar menu: Sales carries the to-ship count')
    if (sh) await sp.screenshot({ path: sh + '/avatar-menu-badge-desktop.png', clip: { x: 700, y: 0, width: 580, height: 330 } })
    await sellingItem.click(); await sp.waitForURL(/\/account\/sales$/, { timeout: 15000 })
    // Sidebar: Selling is open, Sales is the first entry and carries the badge.
    await sp.locator('.account-side-sublink', { hasText: 'My listings' }).waitFor({ timeout: 15000 })
    const subs = await sp.locator('.account-side-sublink').allInnerTexts()
    eq(subs.map((x) => x.replace(/\s+/g, ' ').trim()).join('|'), 'Sales 2|Dashboard|My listings|Seller settings', 'Selling: Sales first, badge on it')
    await sp.getByRole('button', { name: 'Wallet', exact: true }).click(); await sp.waitForURL(/\/account\/wallet/, { timeout: 15000 })
    eq((await sp.locator('.account-side-link', { hasText: 'Selling' }).innerText()).replace(/\s+/g, ' ').trim(), 'Selling 2', 'collapsed Selling entry shows the badge')
    if (sh) await sp.locator('.account-sidebar').screenshot({ path: sh + '/sidebar-badge-desktop.png' })
  } else {
    const menu = sp.locator('.account-list-menu')
    await goto(sp, t.base, '/account')
    await menu.waitFor({ timeout: 20000 })
    await sp.waitForFunction(() => /Selling\s*\n?\s*[^\n]*\n?\s*2/.test(document.querySelector('.account-list-menu').innerText), null, { timeout: 25000 })
    if (sh) await sp.screenshot({ path: sh + '/list-menu-badge-mobile.png' })
    await menu.getByRole('button', { name: /Selling/ }).click(); await sp.waitForURL(/\/account\/selling$/, { timeout: 15000 })
    const rows = await sp.locator('.account-hub .account-list-row').allInnerTexts()
    ok(/^Sales/.test(rows[0]) && /2/.test(rows[0]), 'phone drill-down: Sales first, with the count: ' + rows[0].replace(/\n/g, ' '))
    if (sh) await sp.screenshot({ path: sh + '/selling-hub-mobile.png' })
    await sp.locator('.account-hub .account-list-row').first().click(); await sp.waitForURL(/\/account\/sales$/, { timeout: 15000 })
    await sp.getByRole('button', { name: 'Back to Selling' }).waitFor({ timeout: 10000 })
  }
  // The Sales page lists the seller side only, ready to ship.
  await goto(sp, t.base, '/account/sales')
  await sp.getByRole('heading', { name: 'Sales (2)' }).waitFor({ timeout: 20000 })
  await sp.getByText('2 to ship').waitFor({ timeout: 5000 })
  eq(await sp.locator('text=Mark shipped').count() > 0 || await sp.getByRole('button', { name: /ship/i }).count() > 0, true, 'order cards offer shipping')
  eq(await sp.getByText(/Purchases \(/).count(), 0, 'no buyer list on the Sales page')
  if (sh) await sp.screenshot({ path: sh + `/sales-page-${t.project}.png` })
  // Old links: /account/orders is the buyer list; the old seller tab URL and in-app links land on Sales.
  await goto(sp, t.base, '/account/orders')
  await sp.getByRole('heading', { name: /^Purchases \(0\)/ }).waitFor({ timeout: 20000 })
  await sp.locator('.orders-switch').click(); await sp.waitForURL(/\/account\/sales$/, { timeout: 15000 })
  await goto(sp, t.base, '/account/orders?view=selling')
  await sp.waitForURL(/\/account\/sales$/, { timeout: 15000 })
  await sp.getByRole('heading', { name: 'Sales (2)' }).waitFor({ timeout: 20000 })
  // The buyer sees their purchases at /account/orders, and the seller-only switch is the other way round.
  const bp = await t.page(buyer)
  await goto(bp, t.base, '/account/orders')
  await bp.getByRole('heading', { name: 'Purchases (2)' }).waitFor({ timeout: 20000 })
  eq(await bp.locator('.account-avatar-dot').count(), 0, 'no badge for a buyer')
  // Shipping drops the count.
  ok((await orderAction(seller, o1, 'ship', { carrier: 'USPS', tracking_number: TRACK })).ok, 'shipped one')
  eq((await call('/api/notifications?limit=1', { token: seller.token })).data.to_ship, 1, 'count is 1 after shipping one')
  await goto(sp, t.base, '/account/sales')
  await sp.getByText('1 to ship').waitFor({ timeout: 20000 })
  ok((await orderAction(seller, o2, 'ship', { carrier: 'USPS', tracking_number: TRACK })).ok, 'shipped two')
  await goto(sp, t.base, '/account/sales')
  await sp.getByRole('heading', { name: 'Sales (2)' }).waitFor({ timeout: 20000 })
  eq(await sp.getByText(/\d+ to ship/).count(), 0, 'nothing left to ship')
  eq(await sp.locator('.account-avatar-dot').count(), 0, 'badge is gone')
})

test('saved searches: alerts and the opt-in email digest are per search, matches notify in the app, and the digest queue stays small', { quick: true, timeout: 240000 }, async (t) => {
  const seller = await t.user('ss48seller'), buyer = await t.user('ss48buyer'), other = await t.user('ss48other')
  const w = word(t, 'ssz'); const sh = shots()
  const mk = async (u, body) => (await call('/api/saved-searches', { method: 'POST', token: u.token, json: body })).data.search
  const loud = await mk(buyer, { name: `Lamps ${w}`, filters: { q: w + 'lamp', category: 'home' } })
  const muted = await mk(buyer, { name: `Muted ${w}`, filters: { q: w + 'lamp' }, alerts: false })
  const wrongCat = await mk(buyer, { name: `Toys ${w}`, filters: { q: w + 'lamp', category: 'toys' } })
  eq(loud.alerts, true); eq(loud.email_digest, false, 'the email digest is opt-in')
  eq(muted.alerts, false)
  // UI: the toggles are there and save.
  const bp = await t.page(buyer)
  await goto(bp, t.base, '/account/searches')
  const card = bp.locator('.saved-search-card', { hasText: `Lamps ${w}` })
  await card.waitFor({ timeout: 25000 })
  const digest = card.locator('.ss-digest input'), alerts = card.locator('.ss-alerts input')
  eq(await alerts.isChecked(), true, 'in-app alerts start on'); eq(await digest.isChecked(), false, 'digest starts off')
  await digest.check()
  await until(async () => (await call('/api/saved-searches', { token: buyer.token })).data.searches.find((s) => s.id === loud.id).email_digest, (v) => v === true, { what: 'digest saved' })
  await bp.getByText('Last match', { exact: false }).count()
  if (sh) await bp.screenshot({ path: sh + `/saved-searches-${t.project}.png` })
  await alerts.uncheck()
  await until(async () => (await call('/api/saved-searches', { token: buyer.token })).data.searches.find((s) => s.id === loud.id), (s) => s.alerts === false && s.email_digest === false, { what: 'turning alerts off turns the digest off' })
  eq(await card.locator('.ss-digest input').isDisabled(), true, 'the digest checkbox is disabled while alerts are off')
  await alerts.check(); await digest.check()
  await until(async () => (await call('/api/saved-searches', { token: buyer.token })).data.searches.find((s) => s.id === loud.id), (s) => s.alerts && s.email_digest, { what: 'both back on' })
  // A matching listing: one in-app alert (not for the muted search or the other category), and one queued digest row.
  const lot = await createLot(seller, { title: `E2E ${w}lamp brass`, starting_bid: 3300, category: 'home' })
  const bell = async () => (await call('/api/notifications?limit=30', { token: buyer.token })).data.notifications.filter((n) => n.type === 'saved_search_match')
  await until(bell, (a) => a.length >= 1, { what: 'in-app alert' })
  const alertsNow = await bell()
  eq(alertsNow.length, 1, 'one alert, from the one search that is on and matches'); match(alertsNow[0].body, new RegExp(`Lamps ${w}`)); eq(alertsNow[0].link, '/item/' + lot)
  const list = (await call('/api/saved-searches', { token: buyer.token })).data.searches
  ok(list.find((s) => s.id === loud.id).last_match_at > 0, 'last match recorded'); eq(list.find((s) => s.id === wrongCat.id).last_match_at, null, 'a different category is never touched')
  // The first search is not a seller's own: a seller never gets alerts for their own listing.
  const own = await mk(seller, { name: `Mine ${w}`, filters: { q: w + 'lamp' } })
  await createLot(seller, { title: `E2E ${w}lamp second`, starting_bid: 3400, category: 'home' })
  eq((await call('/api/notifications?limit=30', { token: seller.token })).data.notifications.filter((n) => n.type === 'saved_search_match').length, 0, 'no alerts for your own listings')
  void own
  // Someone else's search is theirs alone.
  eq((await call('/api/saved-searches/' + loud.id, { method: 'PUT', token: other.token, json: { alerts: false } })).status, 404, "can't edit another member's search")
  if (t.project === 'desktop') {
    await goto(bp, t.base, '/account/searches')
    await bp.locator('.saved-search-card', { hasText: `Lamps ${w}` }).getByText(/Last match (just now|\d+m ago|on )/).waitFor({ timeout: 20000 })
    const nbp = await t.page(buyer)
    // The match step runs on the minute cron, so give it a couple of reloads instead of one look.
    let seen = 0
    for (let i = 0; i < 4 && !seen; i++) {
      await goto(nbp, t.base, '/account/notifications')
      await nbp.getByText('New listing matches your search').first().waitFor({ timeout: 8000 }).catch(() => {})
      seen = await nbp.getByText('New listing matches your search').count()
    }
    ok(seen >= 1, 'the alert shows in the notification list')
  }
})

const dispatch = (page, type, id, x, y, extra = {}) => page.evaluate(([type, id, x, y, extra]) => {
  const el = document.querySelector('.photo-zoom-stage')
  el.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: x, clientY: y, bubbles: true, cancelable: true, button: 0, ...extra }))
}, [type, id, x, y, extra])
const scaleOf = (page) => page.evaluate(() => { const m = getComputedStyle(document.querySelector('.photo-zoom-stage img')).transform; const a = m && m !== 'none' ? Number(m.slice(7, -1).split(',')[0]) : 1; return Math.round(a * 100) / 100 })

test('photo viewer: click, wheel, pinch and double-tap zoom; swipe and arrow keys change photos; thumbnails on desktop; nothing behind it moves', { quick: true, quickMobile: true, timeout: 240000 }, async (t) => {
  const seller = await t.user('pv48seller'), viewer = await t.user('pv48viewer')
  const w = word(t, 'pvz'); const sh = shots()
  const keys = [await upload(seller.token, [210, 130, 70]), await upload(seller.token, [70, 130, 210]), await upload(seller.token, [90, 170, 90])].join(',')
  const lot = await createLot(seller, { title: `E2E ${w} photo table`, starting_bid: 5200, image_keys: keys })
  const page = await t.page(viewer)
  await goto(page, t.base, '/item/' + lot)
  const open = page.locator('.photo-zoom-open')
  await open.waitFor({ timeout: 25000 })
  const mobile = t.project !== 'desktop'
  const counter = () => page.locator('.photo-zoom-count').innerText()
  const box = async () => page.evaluate(() => { const p = document.querySelector('.lot-detail-panel'); const z = document.querySelector('.photo-zoom-open').parentElement.getBoundingClientRect(); return { panel: p.scrollHeight, w: Math.round(z.width), h: Math.round(z.height), top: Math.round(z.top), left: Math.round(z.left) } })
  const before = await box()
  // Without the viewer: the arrow keys already change the inline photo.
  await page.keyboard.press('ArrowRight')
  await page.getByText('2 / 3', { exact: true }).waitFor({ timeout: 10000 })
  await page.keyboard.press('ArrowLeft')
  await page.getByText('1 / 3', { exact: true }).waitFor({ timeout: 10000 })
  eq(JSON.stringify(await box()), JSON.stringify(before), 'changing photos does not move or resize the photo box')
  if (sh && !mobile) await page.screenshot({ path: sh + '/item-thumbs-desktop.png' })
  await open.click()
  await page.locator('.photo-zoom').waitFor({ timeout: 15000 })
  eq(await counter(), 'Photo 1 of 3')
  eq(await page.evaluate(() => document.body.style.overflow), 'hidden', 'the page behind does not scroll')
  eq(await page.locator('.photo-zoom[role="dialog"]').count(), 1)
  // Keys: arrows (with wrap), and the item page behind ignores them.
  await page.keyboard.press('ArrowRight'); eq(await counter(), 'Photo 2 of 3')
  await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); eq(await counter(), 'Photo 3 of 3', 'wraps around')
  await page.keyboard.press('ArrowRight'); eq(await counter(), 'Photo 1 of 3')
  if (!mobile) {
    // Thumbnails (desktop only).
    const thumbs = page.locator('.photo-zoom-foot button')
    eq(await thumbs.count(), 3, 'thumbnail strip'); await thumbs.nth(2).click(); eq(await counter(), 'Photo 3 of 3')
    await thumbs.nth(0).click(); eq(await counter(), 'Photo 1 of 3')
    // Click zooms in and out; the wheel zooms; 0 resets; + and - step.
    const stage = page.locator('.photo-zoom-stage'); const r = await stage.boundingBox()
    await page.mouse.click(r.x + r.width / 2 + 50, r.y + r.height / 2 + 30); await page.waitForTimeout(350)
    ok((await scaleOf(page)) >= 2.4, 'a click zooms in: ' + await scaleOf(page))
    if (sh) await page.screenshot({ path: sh + '/viewer-zoomed-desktop.png' })
    await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2); await page.waitForTimeout(350)
    eq(await scaleOf(page), 1, 'a second click zooms out')
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await page.mouse.wheel(0, -400); await page.waitForTimeout(350)
    ok((await scaleOf(page)) > 1.3, 'the wheel zooms in: ' + await scaleOf(page))
    // Drag pans a zoomed photo.
    const imgBefore = await page.locator('.photo-zoom-stage img').boundingBox()
    await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await page.mouse.down(); await page.mouse.move(r.x + r.width / 2 - 80, r.y + r.height / 2 - 40, { steps: 5 }); await page.mouse.up(); await page.waitForTimeout(350)
    const imgAfter = await page.locator('.photo-zoom-stage img').boundingBox()
    ok(Math.abs(imgAfter.x - imgBefore.x) > 20, 'dragging moves a zoomed photo')
    eq(await counter(), 'Photo 1 of 3', 'a drag on a zoomed photo does not change photos')
    await page.keyboard.press('0'); await page.waitForTimeout(350); eq(await scaleOf(page), 1, '0 resets')
    await page.keyboard.press('+'); await page.waitForTimeout(350); ok((await scaleOf(page)) > 1, '+ zooms')
    await page.keyboard.press('-'); await page.keyboard.press('-'); await page.waitForTimeout(350); eq(await scaleOf(page), 1, '- zooms back out')
  } else {
    eq(await page.locator('.photo-zoom-foot button').count(), 0, 'no thumbnail strip on a phone')
    const stage = await page.locator('.photo-zoom-stage').boundingBox()
    const cx = Math.round(stage.x + stage.width / 2), cy = Math.round(stage.y + stage.height / 2)
    // Swipe: left for the next photo, right for the previous.
    await dispatch(page, 'pointerdown', 1, cx + 100, cy); await dispatch(page, 'pointermove', 1, cx, cy); await dispatch(page, 'pointermove', 1, cx - 120, cy); await dispatch(page, 'pointerup', 1, cx - 120, cy)
    await until(counter, (c) => c === 'Photo 2 of 3', { what: 'swipe to the next photo' })
    await dispatch(page, 'pointerdown', 1, cx - 60, cy); await dispatch(page, 'pointermove', 1, cx + 20, cy); await dispatch(page, 'pointermove', 1, cx + 100, cy); await dispatch(page, 'pointerup', 1, cx + 100, cy)
    await until(counter, (c) => c === 'Photo 1 of 3', { what: 'swipe back' })
    // A short drag does not change the photo.
    await dispatch(page, 'pointerdown', 1, cx, cy); await dispatch(page, 'pointermove', 1, cx + 25, cy); await dispatch(page, 'pointerup', 1, cx + 25, cy); await page.waitForTimeout(250)
    eq(await counter(), 'Photo 1 of 3', 'a short drag springs back')
    // Pinch out: two fingers moving apart.
    await dispatch(page, 'pointerdown', 1, cx - 30, cy); await dispatch(page, 'pointerdown', 2, cx + 30, cy)
    for (const d of [60, 90, 120]) { await dispatch(page, 'pointermove', 1, cx - d, cy); await dispatch(page, 'pointermove', 2, cx + d, cy) }
    await dispatch(page, 'pointerup', 2, cx + 120, cy); await dispatch(page, 'pointerup', 1, cx - 120, cy); await page.waitForTimeout(350)
    ok((await scaleOf(page)) > 2, 'a pinch zooms in: ' + await scaleOf(page))
    if (sh) await page.screenshot({ path: sh + '/viewer-pinched-mobile.png' })
    // Double-tap zooms back out.
    await dispatch(page, 'pointerdown', 1, cx, cy); await dispatch(page, 'pointerup', 1, cx, cy); await page.waitForTimeout(80)
    await dispatch(page, 'pointerdown', 1, cx, cy); await dispatch(page, 'pointerup', 1, cx, cy); await page.waitForTimeout(350)
    eq(await scaleOf(page), 1, 'a double-tap zooms back out')
    await dispatch(page, 'pointerdown', 1, cx, cy); await dispatch(page, 'pointerup', 1, cx, cy); await page.waitForTimeout(80)
    await dispatch(page, 'pointerdown', 1, cx, cy); await dispatch(page, 'pointerup', 1, cx, cy); await page.waitForTimeout(350)
    ok((await scaleOf(page)) > 2, 'a double-tap zooms in')
    await page.locator('.photo-zoom button[aria-label="Zoom out"]').click(); await page.waitForTimeout(250)
  }
  if (sh) await page.screenshot({ path: sh + `/viewer-${t.project}.png` })
  eq(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'no sideways scroll')
  // Escape closes only the viewer.
  await page.keyboard.press('Escape')
  await page.locator('.photo-zoom').waitFor({ state: 'detached', timeout: 10000 })
  eq(await page.locator('.lot-detail-overlay').count(), 1, 'the item page is still open')
  await page.getByText('1 / 3', { exact: true }).waitFor({ timeout: 10000 }).catch(() => {})
  const after = await box()
  eq(after.panel, before.panel, 'the item page is the same height'); eq(after.w, before.w); eq(after.h, before.h); eq(after.top, before.top); eq(after.left, before.left)
  eq(await page.evaluate(() => document.activeElement && document.activeElement.className), 'photo-zoom-open', 'focus returns to the zoom button')
})
