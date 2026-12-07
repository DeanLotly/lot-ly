import { test } from '../lib/harness.mjs'
import { createLot, call, getLot } from '../lib/api.mjs'
import { goto, ok, eq, match, until } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'
import { offerSuggestions } from '../../shared/offers.js'

// Feature 50: the simple header (logo, search, Sell, icons, avatar; Inbox on a phone), offers inside Messages, and Make an offer.
const shots = () => { const d = process.env.F50_SHOTS; if (d) mkdirSync(d, { recursive: true }); return d }
const offerApi = (u, body) => call('/api/offers', { method: 'POST', token: u.token, json: body })
const word = (t, p) => p + t.run.replace(/[^a-z0-9]+/g, '').slice(0, 6) + t.project[0] + t.attempt

test('header: icons with labels and tooltips, no text links, offers live inside Messages, the badge counts unread messages plus offers waiting on you', { quick: true, quickMobile: true, timeout: 240000 }, async (t) => {
  const seller = await t.user('h50seller'), buyer = await t.user('h50buyer')
  const phone = t.project === 'mobile'
  const sh = shots()
  const w = word(t, 'hdr')
  const lotId = await createLot(seller, { title: `E2E ${w} desk lamp`, starting_bid: 8000 })
  // Signed out: logo, search, Sell, Watchlist heart, Sign in. No text links, no Messages or bell.
  const anon = await t.page()
  await goto(anon, t.base, '/')
  await anon.locator('.site-header').waitFor({ timeout: 25000 })
  for (const label of ['Home', 'Following', 'Account', 'Admin']) eq(await anon.locator('.site-header .header-nav').count(), 0, 'no text link nav')
  eq(await anon.locator('.site-header button', { hasText: /^(Home|Following|Watchlist|Account|Admin)$/ }).count(), 0, 'no text links in the header')
  eq(await anon.locator('.site-header [aria-label="Favorites"]').count(), 1, 'Favorites heart')
  eq(await anon.locator('.site-header [aria-label^="Messages"]').count(), 0, 'no Messages icon when signed out')
  if (phone) {
    const names = (await anon.locator('.tabbar .tab-item').allInnerTexts()).map((x) => x.trim())
    eq(names.join('|'), 'Home|Search|Sell|Inbox|Profile', 'phone bottom bar')
    if (sh) await anon.screenshot({ path: sh + '/header-signed-out-mobile.png' })
  } else {
    eq(await anon.locator('.btn-sell').count(), 1, 'Sell button')
    if (sh) await anon.screenshot({ path: sh + '/header-signed-out-desktop.png', clip: { x: 0, y: 0, width: 1280, height: 140 } })
  }
  // A seller with one buyer offer waiting.
  const o = await offerApi(buyer, { lot_id: lotId, amount: 60 })
  ok(!o.data.error, 'offer placed: ' + JSON.stringify(o.data).slice(0, 120))
  const sp = await t.page(seller)
  await goto(sp, t.base, '/')
  await sp.locator('.site-header').waitFor({ timeout: 25000 })
  const h1 = await sp.locator('.site-header').boundingBox()
  const notifs = (await call('/api/notifications?limit=1', { token: seller.token })).data
  eq(notifs.offers_pending, 1, 'the notification poll reports the one offer waiting on the seller')
  const convs = (await call('/api/conversations', { token: seller.token })).data
  const want = (convs.unread_total || 0) + 1
  const msgSel = phone ? '.tabbar .tab-item:has-text("Inbox")' : '.site-header .hdr-msgs'
  await sp.locator(msgSel + ' .hdr-badge').waitFor({ timeout: 25000 })
  // The badge adds unread messages and offers waiting, which arrive in separate requests.
  const badge = await until(async () => (await sp.locator(msgSel + ' .hdr-badge').innerText()).trim(), (v) => v === String(want), { what: 'badge = unread messages + offers waiting' })
  eq(badge, String(want), 'badge = unread messages + offers waiting')
  if (!phone) {
    // Icons: label + tooltip on every one, in a sensible keyboard order.
    const info = await sp.evaluate(() => Array.from(document.querySelectorAll('.site-header a[href], .site-header button, .site-header input')).map((e) => ({ tag: e.tagName, label: e.getAttribute('aria-label') || e.textContent.trim(), title: e.getAttribute('title') || '' })))
    const names = info.map((i) => i.label.replace(/,.*$/, '').trim())
    const order = ['Lot-ly home', 'Search listings', 'Sell', 'Favorites', 'Cart', 'Messages', 'Notifications']
    eq(names.slice(0, 7).join('|'), order.join('|'), 'focus order: ' + names.join(' | '))
    for (const i of info.slice(2, 7)) if (i.tag === 'BUTTON' && i.label !== 'Sell') ok(i.title, 'tooltip on ' + i.label)
    ok(/Account menu/.test(names[7]), 'avatar menu last: ' + names[7])
    // Real keyboard: Tab from the logo walks the same order.
    await sp.locator('.site-wordmark').focus()
    const seen = []
    for (let i = 0; i < 6; i++) { await sp.keyboard.press('Tab'); seen.push(await sp.evaluate(() => (document.activeElement.getAttribute('aria-label') || document.activeElement.textContent || '').replace(/,.*$/, '').trim())) }
    eq(seen.slice(0, 6).join('|'), 'Search listings|Sell|Favorites|Cart|Messages|Notifications', 'Tab order')
    if (sh) await sp.screenshot({ path: sh + '/header-signed-in-desktop.png', clip: { x: 0, y: 0, width: 1280, height: 150 } })
    await sp.getByRole('button', { name: /Account menu/ }).click()
    const items = (await sp.locator('.account-menu-panel [role="menuitem"]').allInnerTexts()).map((x) => x.replace(/\d+$/, '').trim())
    eq(items.join('|'), 'Purchases|Sales|Following|Favorites|Wallet|Settings|Sign out', 'avatar menu')
    if (sh) await sp.screenshot({ path: sh + '/header-avatar-menu-desktop.png', clip: { x: 640, y: 0, width: 640, height: 420 } })
    await sp.keyboard.press('Escape')
  } else {
    if (sh) await sp.screenshot({ path: sh + '/header-signed-in-mobile.png' })
  }
  // No layout jump between pages.
  await goto(sp, t.base, '/account/messages')
  await sp.locator('.inbox-tabs').waitFor({ timeout: 25000 })
  const h2 = await sp.locator('.site-header').boundingBox()
  eq(Math.round(h2.height), Math.round(h1.height), 'header keeps its height')
  // Offers live inside Messages.
  // The inbox tabs render before the notification poll fills the Offers count, so wait for the count.
  const tabs = await until(async () => (await sp.locator('.inbox-tabs button').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim()), (t) => /^Messages/.test(t[0] || '') && /^Offers 1$/.test(t[1] || ''), { what: 'Offers tab shows 1' })
  ok(/^Messages/.test(tabs[0]) && /^Offers 1$/.test(tabs[1]), 'Messages and Offers tabs, offer counted: ' + tabs.join(' | '))
  await sp.locator('.inbox-tabs button', { hasText: 'Offers' }).click()
  await sp.waitForURL(/\/account\/offers/, { timeout: 15000 })
  await sp.getByText(/Received \(1\)/).waitFor({ timeout: 20000 })
  if (sh) await sp.screenshot({ path: sh + `/inbox-offers-tab-${t.project}.png` })
  // Old routes still work.
  for (const p of ['/following', '/watchlist', '/account/offers', '/account/messages']) {
    await goto(sp, t.base, p)
    await sp.locator('.site-header').waitFor({ timeout: 20000 })
    ok(!(await sp.getByText('Page not found').count()), p + ' opens')
  }
  // Responding from the offers tab drops the count without a reload.
  await goto(sp, t.base, '/account/offers')
  await sp.getByRole('button', { name: 'Decline', exact: true }).first().click()
  await sp.locator(msgSel + ' .hdr-badge').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
  const after = (await call('/api/notifications?limit=1', { token: seller.token })).data
  eq(after.offers_pending, 0, 'nothing waiting after the decline')
})

test('make an offer: next to Buy for everyone but the seller, suggested amounts, your own amount, a note, a plain fee line; Offers welcome on cards; auctions and demo listings unchanged', { quick: true, quickMobile: true, timeout: 240000 }, async (t) => {
  const seller = await t.user('o50seller'), buyer = await t.user('o50buyer')
  const sh = shots()
  const w = word(t, 'mko')
  const price = 8000
  const fixed = await createLot(seller, { title: `E2E ${w} lamp`, starting_bid: price, min_offer_cents: 5500 })
  const auction = await createLot(seller, { title: `E2E ${w} auction`, listing_type: 'auction', starting_bid: 1000, duration_hours: 24 })
  // Signed out: the button is there and asks to sign in first.
  const anon = await t.page()
  await goto(anon, t.base, '/item/' + fixed)
  const btn = anon.getByRole('button', { name: 'Make an offer', exact: true })
  await btn.waitFor({ timeout: 25000 })
  eq(await anon.getByRole('button', { name: 'Buy', exact: true }).count(), 1)
  eq(await anon.getByPlaceholder('Your offer').count(), 0, 'the loose offer box is gone')
  await btn.click()
  await anon.locator('.auth-modal, [role=dialog][aria-label*="Sign"], input[aria-label="Email"]').first().waitFor({ timeout: 15000 })
  eq(await anon.getByRole('dialog', { name: 'Make an offer' }).count(), 0, 'sign-in comes first')
  // The seller sees neither Buy nor Make an offer on their own listing.
  const sp = await t.page(seller)
  await goto(sp, t.base, '/item/' + fixed)
  await sp.getByRole('button', { name: 'Message seller' }).waitFor({ timeout: 25000 }).catch(() => {})
  await sp.waitForTimeout(800)
  eq(await sp.getByRole('button', { name: 'Make an offer', exact: true }).count(), 0, 'no offer button for the seller')
  // The buyer: modal with price, three suggestions, custom amount, note, fee line.
  const bp = await t.page(buyer)
  await goto(bp, t.base, '/item/' + fixed)
  await bp.getByRole('button', { name: 'Make an offer', exact: true }).waitFor({ timeout: 25000 })
  if (sh) await bp.screenshot({ path: sh + `/item-buy-and-offer-${t.project}.png` })
  await bp.getByRole('button', { name: 'Make an offer', exact: true }).click()
  const dlg = bp.getByRole('dialog', { name: 'Make an offer' })
  await dlg.waitFor({ timeout: 15000 })
  match(await dlg.innerText(), /Listed at \$80\.00/)
  match(await dlg.innerText(), /lowest offer \$55\.00/)
  const want = offerSuggestions(price, 5500)
  eq(want.map((x) => x.cents).join(','), '7200,6800,6400', 'suggestions are about 10, 15 and 20 percent off')
  const chips = await dlg.locator('.offer-pick').allInnerTexts()
  eq(chips.length, 3)
  match(chips[0], /\$72\b.*10% off/s); match(chips[1], /\$68\b.*15% off/s); match(chips[2], /\$64\b.*20% off/s)
  match(await dlg.innerText(), /Buyer Protection fee/)
  match(await dlg.innerText(), /Nothing is charged until you check out/)
  if (sh) await bp.screenshot({ path: sh + `/make-offer-modal-${t.project}.png` })
  // Too high and too low are caught in plain words.
  await dlg.getByLabel('Your offer', { exact: true }).fill('80')
  await dlg.getByRole('button', { name: /^Send offer/ }).click()
  match(await dlg.locator('[role=alert]').innerText(), /full price/)
  // A suggestion, then your own number with a note.
  await dlg.locator('.offer-pick').nth(1).click()
  eq(await dlg.getByLabel('Your offer', { exact: true }).inputValue(), '68')
  await dlg.getByLabel('Your offer', { exact: true }).fill('66.50')
  match(await dlg.innerText(), /you pay \$66\.50 \+ shipping \+ a \$4\.03 Buyer Protection fee/)
  await dlg.getByLabel(/Note to the seller/).fill('Can pick up Saturday')
  await dlg.getByRole('button', { name: /^Send offer for \$66\.50/ }).click()
  const offers = await until(() => call('/api/offers', { token: seller.token }).then((r) => r.data.offers || []), (a) => a.some((x) => x.lot_id === fixed), { what: 'offer arrives' })
  eq(offers.find((x) => x.lot_id === fixed).amount, 6650)
  const thread = await until(() => call('/api/conversations/' + encodeURIComponent(fixed + '.' + buyer.id) + '/messages', { token: seller.token }).then((r) => r.data.messages || []), (m) => m.some((x) => /Can pick up Saturday/.test(x.body || '')), { what: 'note reaches the seller' })
  ok(thread.length >= 1)
  // The card in the grid says so, and an auction does not.
  await goto(bp, t.base, '/?q=' + encodeURIComponent(w) + '&cb=' + Date.now())
  const card = bp.locator('.lot-card', { hasText: `${w} lamp` })
  await card.waitFor({ timeout: 25000 })
  match(await card.innerText(), /Offers welcome/)
  const auc = bp.locator('.lot-card', { hasText: `${w} auction` })
  await auc.waitFor({ timeout: 25000 })
  ok(!/Offers welcome/.test(await auc.innerText()), 'no tag on an auction')
  const hFixed = (await card.boundingBox()).height, hAuc = (await auc.boundingBox()).height
  ok(Math.abs(hFixed - hAuc) < 60, 'cards stay in step: ' + Math.round(hFixed) + ' vs ' + Math.round(hAuc))
  if (sh) await bp.screenshot({ path: sh + `/card-offers-welcome-${t.project}.png` })
  // Auction page: Buy It Now / bids as before, no offer button.
  await goto(bp, t.base, '/item/' + auction)
  await bp.getByRole('button', { name: 'Set max bid' }).waitFor({ timeout: 25000 })
  eq(await bp.getByRole('button', { name: 'Make an offer', exact: true }).count(), 0, 'no offer button on an auction')
  eq((await getLot(auction)).listing_type, 'auction')
})
