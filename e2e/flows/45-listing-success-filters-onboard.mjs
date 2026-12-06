import { test } from '../lib/harness.mjs'
import { createLot, call, getLot } from '../lib/api.mjs'
import { goto, text, ok, eq, waitBody } from '../lib/ui.mjs'
import { makePng } from '../lib/png.mjs'
import { mkdirSync } from 'node:fs'

const shotsDir = () => {
  const d = process.env.F64_SHOTS || '/workspace/lot-ly-notes/f64/shots'
  mkdirSync(d, { recursive: true })
  return d
}

test('Fashion filters are calmer, and drafts or edits skip the listed screen', { quick: true, quickMobile: true, timeout: 180000 }, async (t) => {
  const seller = await t.user('f64seller')
  const word = 'f64' + t.run.replace(/[^a-z0-9]/g, '').slice(0, 6) + t.project[0] + t.attempt
  await createLot(seller, { title: `${word} navy coat`, category: 'fashion', size: 'M', starting_bid: 4000 })
  const sh = shotsDir()
  const page = await t.page(seller)

  await goto(page, t.base, '/c/fashion')
  await page.getByRole('button', { name: 'Filters', exact: true }).click()
  const dlg = page.getByRole('dialog', { name: 'Filters' })
  await dlg.waitFor({ state: 'visible', timeout: 20000 })

  // Size starts open in Fashion, with common sizes first.
  eq(await dlg.locator('#filter-sec-size').count(), 1, 'Size section is open')
  ok(await dlg.getByRole('button', { name: 'M', exact: true }).isVisible(), 'common size M')
  ok(await dlg.getByRole('button', { name: 'Show all sizes' }).isVisible(), 'Show all sizes')
  eq(await dlg.getByRole('button', { name: 'US 0', exact: true }).count(), 0, 'numeric sizes stay hidden')

  await dlg.getByRole('button', { name: 'Show all sizes' }).click()
  await dlg.getByRole('button', { name: 'US 0', exact: true }).waitFor({ state: 'visible', timeout: 5000 })
  ok(await dlg.getByRole('button', { name: 'Show fewer sizes' }).isVisible(), 'can collapse sizes')

  // Other sections start collapsed and can open. Applied counts show after a pick.
  eq(await dlg.locator('#filter-sec-condition').count(), 0, 'Condition starts closed')
  await dlg.getByRole('button', { name: 'Condition' }).click()
  await dlg.getByRole('button', { name: 'Very good' }).click()
  ok(await dlg.locator('.filter-section-count').first().isVisible(), 'applied count on a section')
  ok(await dlg.getByRole('button', { name: /Show (\\d+ )?results?/ }).isVisible(), 'sticky results button')
  if (sh) await page.screenshot({ path: sh + `/filters-fashion-${t.project}.png` })

  await dlg.getByRole('button', { name: /Show (\\d+ )?results?/ }).click()
  await dlg.waitFor({ state: 'hidden', timeout: 10000 })

  // Category chips are at least 44px tall on a phone, without wrapping the bar.
  const chip = page.locator('.cat-chip').first()
  if (await chip.count()) {
    const box = await chip.boundingBox()
    ok(box && box.height >= (t.project === 'mobile' ? 44 : 24), 'category chip height ' + (box && box.height))
  }
  if (sh) await page.screenshot({ path: sh + `/fashion-chips-${t.project}.png`, clip: { x: 0, y: 0, width: page.viewportSize().width, height: 180 } })

  // Saving a draft does not show the live-item success screen.
  await page.locator('.btn-sell, .tabbar .tab-item:has-text("Sell")').first().click({ timeout: 20000 })
  await page.getByLabel('Category').selectOption('fashion')
  await page.getByPlaceholder('Title').fill(`${word} draft jacket`)
  await page.getByRole('button', { name: 'Fixed price' }).click()
  await page.getByPlaceholder(/Starting bid|Price/).first().fill('18')
  await page.locator('input[type=file]').first().setInputFiles([
    { name: 'front.png', mimeType: 'image/png', buffer: makePng(240, 240, [40, 40, 80]) },
  ])
  await page.getByRole('button', { name: 'Save draft' }).click()
  await page.waitForFunction(() => !document.querySelector('input[placeholder="Title"]'), null, { timeout: 30000 })
  eq(await page.getByRole('dialog', { name: 'Your item is live' }).count(), 0, 'draft skips success view')
  await text(page, /Draft saved|draft jacket/)

  // Publishing that draft does show it.
  const mine = (await call('/api/my-lots', { token: seller.token })).data
  const draft = (mine.lots || mine).find((l) => l.title === `${word} draft jacket`)
  ok(draft, 'draft is in my listings')
  eq(draft.status, 'draft')
  if (!/\/account\/listings/.test(page.url())) await goto(page, t.base, '/account/listings')
  await page.getByRole('button', { name: /Drafts/ }).click()
  await page.getByText(`${word} draft jacket`).waitFor({ timeout: 20000 })
  await page.getByRole('button', { name: 'Publish', exact: true }).first().click()
  const success = page.getByRole('dialog', { name: 'Your item is live' })
  await success.waitFor({ state: 'visible', timeout: 30000 })
  await success.getByText(`${word} draft jacket`).waitFor({ timeout: 8000 })
  if (sh) await page.screenshot({ path: sh + `/listed-success-${t.project}.png` })
  await success.getByRole('button', { name: 'Go to my listings' }).click()
  await success.waitFor({ state: 'hidden', timeout: 15000 })
  const live = await getLot(draft.id, seller.token)
  eq(live.status, 'active')

  // Saving an edit to a live listing does not reopen the success screen.
  const liveId = await createLot(seller, { title: `${word} live shirt`, category: 'fashion', size: 'S', starting_bid: 2200 })
  await goto(page, t.base, '/item/' + liveId)
  await page.getByRole('button', { name: 'Edit listing', exact: true }).click({ timeout: 20000 })
  const titleBox = page.getByPlaceholder('Title')
  await titleBox.fill(`${word} live shirt edited`)
  await page.getByRole('button', { name: 'Save changes' }).click()
  await page.waitForFunction(() => !document.querySelector('input[placeholder="Title"]'), null, { timeout: 30000 })
  eq(await page.getByRole('dialog', { name: 'Your item is live' }).count(), 0, 'edits skip success view')
  const edited = await getLot(liveId, seller.token)
  eq(edited.title, `${word} live shirt edited`)
})
