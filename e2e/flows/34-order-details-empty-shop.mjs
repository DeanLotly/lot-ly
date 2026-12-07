import { test } from '../lib/harness.mjs'
import { createLot, buyNow, orderAction } from '../lib/api.mjs'
import { goto, ok, eq, match, text, until, overflow } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Feature 50 (part 2): the buyer's Order details page, friendly empty states, a first-run welcome, and the tidier public shop page.
const shots = () => { const d = process.env.F50_SHOTS; if (d) mkdirSync(d, { recursive: true }); return d }
const noScroll = (o, what) => ok(o.over <= 0 && !o.wide.length, what + ' ' + JSON.stringify(o))
const word = (t, p) => p + t.run.replace(/[^a-z0-9]+/g, '').slice(0, 6) + t.project[0] + t.attempt

test('order details: timeline and one clear next step from paid to delivered, reachable from the list and by link', { quick: true, quickMobile: true, timeout: 240000 }, async (t) => {
  const seller = await t.user('od50seller'), buyer = await t.user('od50buyer')
  const sh = shots(), phone = t.project === 'mobile'
  const title = `E2E ${word(t, 'odl')} brass clock`
  const lotId = await createLot(seller, { title })
  const oid = await buyNow(buyer, lotId)
  const page = await t.page(buyer)
  await goto(page, t.base, '/account/orders')
  await text(page, new RegExp(title))
  await page.locator('.od-open').first().click()
  await page.waitForURL(new RegExp('/account/orders/' + oid), { timeout: 20000 })
  await page.locator('.od-timeline').waitFor({ timeout: 20000 })
  eq(await page.locator('.od-timeline > li').count(), 4, 'four steps: paid, shipped, delivered, confirmed')
  await text(page, /Waiting for the seller to ship/)
  match(await page.locator('.od-timeline').innerText(), /Paid[\s\S]*Shipped[\s\S]*Delivered[\s\S]*Confirmed/)
  noScroll(await overflow(page), 'no sideways scroll on the order details page')
  if (sh) await page.screenshot({ path: sh + `/order-details-waiting-${t.project}.png`, fullPage: true })
  // Shipped: the next step is to follow the package.
  await orderAction(seller, oid, 'ship', { carrier: 'USPS', tracking_number: '9400111899223197428490' })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await text(page, /On its way/)
  await page.getByRole('link', { name: /Track/ }).first().waitFor({ timeout: 20000 }).catch(async () => { await page.getByRole('button', { name: /Track/ }).first().waitFor({ timeout: 5000 }) })
  match(await page.locator('.od-timeline').innerText(), /9400111899223197428490/)
  // Delivered: confirm or open a claim, and the review/claim controls live on the same page.
  await orderAction(buyer, oid, 'deliver')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await text(page, /Did your item arrive OK\?/)
  await page.getByRole('button', { name: "Everything's OK" }).waitFor({ timeout: 20000 })
  if (sh) await page.screenshot({ path: sh + `/order-details-delivered-${t.project}.png`, fullPage: true })
  // Straight to the link in a fresh page works too, and a stranger gets a polite refusal instead of the order.
  t.allowErrors(/status of 40[34].*\/api\/orders\/[0-9a-f-]+/)
  const other = await t.user('od50other')
  const op = await t.page(other)
  await goto(op, t.base, '/account/orders/' + oid)
  await until(() => op.locator('body').innerText(), (b) => !b.includes(title), { what: 'someone else does not see this order' })
  await page.getByRole('button', { name: "Everything's OK" }).click()
  await page.getByRole('button', { name: "Yes, everything's OK" }).click()
  await text(page, /All done/, 25000)
  eq(await page.locator('.od-timeline li .od-dot').filter({ hasText: '✓' }).count(), 4, 'every step done')
  if (sh) await page.screenshot({ path: sh + `/order-details-done-${t.project}.png`, fullPage: true })
  void phone
})

test('new member: welcome steps on the overview and friendly empty pages that point somewhere', { quick: true, quickMobile: true, timeout: 120000 }, async (t) => {
  const me = await t.user('empty50', { name: 'Nell Newcomer' })
  const sh = shots(), phone = t.project === 'mobile'
  const page = await t.page(me)
  await goto(page, t.base, phone ? '/account' : '/account/overview')
  await text(page, /Welcome, Nell/)
  await text(page, /Find something you like/)
  await text(page, /Add a shipping address/)
  await text(page, /Sell something you don.t use/)
  if (sh) await page.screenshot({ path: sh + `/first-run-welcome-${t.project}.png`, fullPage: true })
  const cases = [
    ['/account/orders', /No purchases yet/],
    ['/account/sales', /Nothing sold yet/],
    ['/account/favorites', /No favorites yet/],
    ['/account/offers', /No offers yet/],
    ['/account/messages', /No messages yet/],
    ['/account/listings', /Your shop is empty/],
    ['/account/following', /not following any shops/],
  ]
  for (const [path, re] of cases) {
    await goto(page, t.base, path)
    await text(page, re, 25000)
    noScroll(await overflow(page), 'no sideways scroll on ' + path)
    if (sh && ['/account/orders', '/account/messages', '/account/listings'].includes(path)) await page.screenshot({ path: sh + `/empty-${path.split('/').pop()}-${t.project}.png` })
  }
  // The empty Purchases page's main button goes to browse.
  await goto(page, t.base, '/account/orders')
  await text(page, /No purchases yet/)
  await page.locator('.account-empty .empty-cta').first().click()
  await page.waitForURL((u) => u.pathname === '/' || u.pathname.startsWith('/search'), { timeout: 20000 })
  // The bids page's browse link opens the auctions list.
  await goto(page, t.base, '/account/bids')
  await text(page, /No /)
  const link = page.locator('.account-empty button, .account-empty a').first()
  await link.click()
  await page.waitForURL((u) => u.pathname === '/' || u.pathname.startsWith('/search'), { timeout: 20000 })
})

test('shop page: tidy header with rating, sold, followers and listed, a More menu, follow, and the reviews tab', { quick: true, quickMobile: true, timeout: 180000 }, async (t) => {
  const seller = await t.user('shop50seller', { name: 'Shop Fifty' }), buyer = await t.user('shop50buyer')
  const sh = shots(), phone = t.project === 'mobile'
  const title = `E2E ${word(t, 'shp')} oak stool`
  await createLot(seller, { title })
  const page = await t.page(buyer)
  await goto(page, t.base, '/shop/' + seller.username)
  await page.locator('.shop-stats').waitFor({ timeout: 25000 })
  await text(page, new RegExp(title))
  const stats = (await page.locator('.shop-stat').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim())
  eq(stats.length, 4, 'four stats: ' + stats.join(' | '))
  match(stats.join('|'), /No reviews/)
  match(stats.join('|'), /sold/)
  match(stats.join('|'), /follower/)
  match(stats.join('|'), /1\s*listed|listed/)
  noScroll(await overflow(page), 'no sideways scroll on the shop page')
  // Follow is the main button and Message sits beside it; Share, Block and Report are tucked into More.
  await page.getByRole('button', { name: 'Message', exact: true }).waitFor({ timeout: 20000 })
  eq(await page.locator('.shop-more-menu').first().isVisible(), false, 'More menu starts closed')
  await page.locator('.shop-more summary').click()
  for (const n of ['Share', 'Block', 'Report']) await page.locator('.shop-more-menu').getByRole('button', { name: n, exact: true }).waitFor({ timeout: 10000 })
  if (sh) await page.screenshot({ path: sh + `/shop-page-more-menu-${t.project}.png` })
  await page.locator('.shop-more summary').click()
  await page.getByRole('button', { name: 'Follow', exact: true }).click()
  await page.getByRole('button', { name: 'Following', exact: true }).waitFor({ timeout: 20000 })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('.shop-stats').waitFor({ timeout: 25000 })
  match((await page.locator('.shop-stats').innerText()).replace(/\s+/g, ' '), /follower\s*1/)
  if (sh) await page.screenshot({ path: sh + `/shop-page-${t.project}.png`, fullPage: !phone })
  await page.getByRole('button', { name: /^Reviews/ }).click()
  await text(page, /No reviews yet/)
  ok(await page.locator('.shop-review-empty').count() === 1, 'reviews empty state')
})
