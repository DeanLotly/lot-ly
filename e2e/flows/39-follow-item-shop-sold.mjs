import { test } from '../lib/harness.mjs'
import { createLot, buyNow, call } from '../lib/api.mjs'
import { goto, text, ok, eq, match, until } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Feature 56: Follow a seller from the item page, and a Sold tab on the public shop.
const shotsDir = () => {
  const d = process.env.F56_SHOTS || '/workspace/lot-ly-notes/f56/shots'
  mkdirSync(d, { recursive: true })
  return d
}

test('item page: follow a seller, or sign in if you are signed out', { quick: true, quickMobile: true, timeout: 180000 }, async (t) => {
  const seller = await t.user('f56fseller')
  const buyer = await t.user('f56fbuyer')
  const title = `E2E Follow item vase ${t.run} ${t.project}${t.attempt}`
  const lotId = await createLot(seller, { title, starting_bid: 1800 })
  const sh = shotsDir()
  const phone = t.project === 'mobile'

  const anon = await t.page()
  await goto(anon, t.base, '/item/' + lotId)
  await text(anon, new RegExp(title))
  await anon.getByRole('button', { name: 'Follow', exact: true }).waitFor({ timeout: 20000 })
  await text(anon, /0 followers/)
  await anon.getByRole('button', { name: 'Follow', exact: true }).click()
  await text(anon, /Sign in to buy and sell/, 20000)
  if (sh) await anon.screenshot({ path: sh + `/item-follow-signin-${t.project}.png`, fullPage: true })

  const page = await t.page(buyer)
  await goto(page, t.base, '/item/' + lotId)
  await text(page, new RegExp(title))
  await page.getByRole('button', { name: 'Follow', exact: true }).click()
  await page.getByRole('button', { name: 'Following', exact: true }).waitFor({ timeout: 20000 })
  await text(page, /1 follower/)
  const stored = await until(() => call('/api/follows', { token: buyer.token }).then((r) => r.data), (d) => JSON.stringify(d).includes(seller.id), { what: 'follow stored' })
  ok(stored)
  if (sh) await page.screenshot({ path: sh + `/item-following-${t.project}.png`, fullPage: true })

  await page.getByRole('button', { name: 'Following', exact: true }).click()
  await page.getByRole('button', { name: 'Follow', exact: true }).waitFor({ timeout: 20000 })
  await text(page, /0 followers/)
  await until(() => call('/api/follows', { token: buyer.token }).then((r) => JSON.stringify(r.data)), (s) => !s.includes(seller.id), { what: 'unfollowed' })
  void phone
})

test('shop page: Sold tab lists past sales and is not a checkout path', { quick: true, quickMobile: true, timeout: 180000 }, async (t) => {
  const seller = await t.user('f56sseller')
  const buyer = await t.user('f56sbuyer')
  const soldTitle = `E2E Sold tab clock ${t.run} ${t.project}${t.attempt}`
  const liveTitle = `E2E Live tab bowl ${t.run} ${t.project}${t.attempt}`
  const soldId = await createLot(seller, { title: soldTitle, starting_bid: 3200 })
  await buyNow(buyer, soldId)
  const liveId = await createLot(seller, { title: liveTitle, starting_bid: 1500 })
  void liveId
  const sh = shotsDir()

  const listed = await until(
    () => call('/api/sellers/' + encodeURIComponent(seller.username) + '/sold', { token: buyer.token }).then((r) => r.data),
    (d) => Array.isArray(d.lots) && d.lots.some((l) => l.id === soldId && l.buyable === false && l.sold_price === 3200),
    { what: 'sold endpoint lists the sale' },
  )
  ok(listed.lots.find((l) => l.id === soldId))
  eq(listed.lots.find((l) => l.id === soldId).status, 'sold')
  ok(!listed.lots.some((l) => l.id === liveId), 'active listings stay off the Sold tab')

  const page = await t.page(buyer)
  await goto(page, t.base, '/shop/' + seller.username)
  await text(page, new RegExp(liveTitle))
  await page.locator('.shop-tabs').getByRole('button', { name: /^Sold/ }).click()
  await page.waitForURL(/tab=sold/, { timeout: 20000 })
  await text(page, new RegExp(soldTitle))
  match(await page.locator('.shop-sold').innerText(), /Sold for \$32\.00/)
  ok(!(await page.locator('.shop-sold').innerText()).includes(liveTitle), 'the for-sale item is not on the Sold tab')
  eq(await page.locator('.shop-sold button:has-text("Buy")').count(), 0)
  eq(await page.locator('.shop-sold button:has-text("Make an offer")').count(), 0)
  if (sh) await page.screenshot({ path: sh + `/shop-sold-tab-${t.project}.png`, fullPage: true })

  await page.locator('.shop-sold-item', { hasText: soldTitle }).click()
  await page.waitForURL(new RegExp('/item/'), { timeout: 20000 })
  await text(page, new RegExp(soldTitle))
  await text(page, /Sold /)
  eq(await page.getByRole('button', { name: 'Buy', exact: true }).count(), 0)
  eq(await page.getByRole('button', { name: 'Make an offer' }).count(), 0)
  if (sh) await page.screenshot({ path: sh + `/sold-item-${t.project}.png`, fullPage: true })
})
