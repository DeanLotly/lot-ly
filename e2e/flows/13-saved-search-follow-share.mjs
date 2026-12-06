import { test } from '../lib/harness.mjs'
import { createLot, call } from '../lib/api.mjs'
import { goto, text, ok, eq, click, waitBody, until } from '../lib/ui.mjs'

test('save a search, reopen it from Saved searches, delete it', {}, async (t) => {
  const seller = await t.user('ssseller'), buyer = await t.user('ssbuyer')
  const word = 'zqs' + t.run.replace(/[^a-z0-9]/g, '').slice(0, 6) + t.project[0] + t.attempt
  await createLot(seller, { title: `${word} saved lamp`, starting_bid: 3000 })
  const page = await t.page(buyer)
  await goto(page, t.base, `/search?q=${word}`)
  await waitBody(page, /1 item\b/)
  await page.getByRole('button', { name: 'Save search', exact: true }).click()
  await page.getByRole('button', { name: 'Saved', exact: true }).waitFor({ timeout: 15000 })
  const list = await until(() => call('/api/saved-searches', { token: buyer.token }).then((r) => r.data.searches || []), (s) => s.length === 1, { what: 'saved search stored' })
  ok(list[0].name.toLowerCase().includes(word), 'auto name includes the query: ' + list[0].name)

  const savedName = list[0].name
  await goto(page, t.base, '/account/searches')
  await waitBody(page, new RegExp(savedName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  await page.getByText(savedName).first().click()
  await page.waitForURL(/\/search\?.*q=/, { timeout: 20000 })
  await waitBody(page, /saved lamp/)

  await goto(page, t.base, '/account/searches')
  page.on('dialog', (d) => d.accept())
  await page.getByRole('button', { name: /Delete/ }).first().click()
  await until(() => call('/api/saved-searches', { token: buyer.token }).then((r) => r.data.searches || []), (s) => s.length === 0, { what: 'saved search deleted' })
})

test('follow a shop from its page and unfollow from Following', {}, async (t) => {
  const seller = await t.user('folseller'), buyer = await t.user('folbuyer')
  await createLot(seller, { title: `E2E Follow lamp ${t.run} ${t.project}${t.attempt}` })
  const page = await t.page(buyer)
  await goto(page, t.base, '/shop/' + seller.username)
  await page.getByRole('button', { name: 'Follow', exact: true }).click()
  await page.getByRole('button', { name: 'Following', exact: true }).waitFor({ timeout: 20000 })
  const f = await until(() => call('/api/follows', { token: buyer.token }).then((r) => r.data), (d) => JSON.stringify(d).includes(seller.id), { what: 'follow stored' })
  ok(f)
  await goto(page, t.base, '/account/following')
  await waitBody(page, /E2E folseller/)
  await page.getByRole('button', { name: 'Unfollow' }).first().click()
  await until(() => call('/api/follows', { token: buyer.token }).then((r) => JSON.stringify(r.data)), (s) => !s.includes(seller.id), { what: 'unfollowed' })
})

test('share falls back to copying the link when the Web Share API is missing or fails', { quick: true }, async (t) => {
  const seller = await t.user('shseller')
  const lotId = await createLot(seller, { title: `E2E Share lamp ${t.run} ${t.project}${t.attempt}` })
  const page = await t.page()
  // 1) No navigator.share at all.
  await page.addInitScript(() => { try { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }) } catch {} })
  await goto(page, t.base, '/item/' + lotId)
  await text(page, /E2E Share lamp/)
  await page.getByRole('button', { name: 'Share', exact: true }).last().click()
  await page.getByRole('button', { name: 'Link copied' }).waitFor({ timeout: 10000 })
  const clip = await page.evaluate(() => navigator.clipboard.readText())
  ok(clip.includes('/item/' + lotId.split('-')[0]) || clip.includes(lotId), 'clipboard holds the item link: ' + clip)
  // 2) share() rejects with a real error: still falls back.
  await page.evaluate(() => navigator.clipboard.writeText('x'))
  await page.evaluate(() => { Object.defineProperty(navigator, 'share', { value: () => Promise.reject(new Error('boom')), configurable: true }) })
  await page.waitForTimeout(2200)
  await page.getByRole('button', { name: 'Share', exact: true }).last().click()
  await page.getByRole('button', { name: 'Link copied' }).waitFor({ timeout: 10000 })
  ok((await page.evaluate(() => navigator.clipboard.readText())).includes('/item/'))
  // 3) User cancelling the native sheet (AbortError) must not show a false "copied".
  await page.evaluate(() => { Object.defineProperty(navigator, 'share', { value: () => Promise.reject(Object.assign(new Error('x'), { name: 'AbortError' })), configurable: true }) })
  await page.waitForTimeout(2200)
  await page.getByRole('button', { name: 'Share', exact: true }).last().click()
  await page.waitForTimeout(500)
  eq(await page.getByRole('button', { name: 'Link copied' }).count(), 0)
})
