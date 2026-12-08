import { test } from '../lib/harness.mjs'
import { call } from '../lib/api.mjs'
import { goto, ok, eq, match } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'
const shots = () => { const d = process.env.F72_SHOTS; if (d) mkdirSync(d, { recursive: true }); return d }

// Import from another site: pasted links become DRAFTS. Allowlist, own-photos checkbox, friendly fallback, nothing auto-publishes.
// Poshmark pages are public and readable from Cloudflare, so one real page is used when it answers; if it doesn't, that part is skipped.
const POSH1 = 'https://poshmark.com/listing/Buttonfront-midi-dress-with-ruffle-hem-in-soft-rayon-657ced535d686b6c99f04f57'
const POSH2 = 'https://poshmark.com/listing/Reformation-Balia-Linen-Dress-in-White-664eb85c842dd4cc731601df'
const imp = (u, body) => call('/api/listings/import', { method: 'POST', token: u.token, json: body })

test('listing import: checkbox, allowlist, friendly fallback, drafts only, publish needs the blanks filled', { quick: true, quickMobile: true, timeout: 240000 }, async (t) => {
  const seller = await t.user('importer')

  // API guards
  eq((await imp(seller, { urls: [POSH1] })).status, 400, 'no checkbox')
  eq((await imp({ token: '' }, { urls: [POSH1], own: true })).status, 401, 'signed out')
  const bad = await imp(seller, { urls: ['https://169.254.169.254/latest', 'http://poshmark.com/listing/x', 'https://evil.example/x', 'https://poshmark.com/closet/bob'], own: true })
  eq(bad.status, 200)
  eq(bad.data.results.map((r) => r.code).join(','), 'bad_url,not_https,site_not_supported,not_a_listing')
  eq((await imp(seller, { urls: Array.from({ length: 11 }, (_, i) => 'https://poshmark.com/listing/x-' + i), own: true })).status, 400, 'more than 10 links')

  // UI: dialog, checkbox, refusal, fallback to the blank form
  const page = await t.page(seller)
  await goto(page, t.base, '/')
  await page.locator('.btn-sell, .tabbar .tab-item:has-text("Sell")').first().click({ timeout: 20000 })
  await page.getByRole('button', { name: /Import from another site/ }).click()
  const dlg = page.getByRole('dialog', { name: 'Import from another site' })
  await dlg.waitFor({ state: 'visible', timeout: 10000 })
  const sh = shots()
  if (sh) await page.screenshot({ path: `${sh}/import-dialog-${t.project}.png` })
  const go = dlg.getByRole('button', { name: /^Import listing$/ })
  eq(await go.isDisabled(), true, 'disabled until a link and the checkbox')
  await dlg.getByLabel(/^Link/).fill('https://evil.example/listing/1')
  eq(await go.isDisabled(), true, 'still disabled without the checkbox')
  await dlg.getByLabel('This is my own listing and I own these photos').check()
  eq(await dlg.getByLabel(/^Link/).evaluate((el) => parseFloat(getComputedStyle(el).fontSize)) >= 16, true, '16px input')
  await go.click()
  await dlg.getByText(/We can import from Poshmark/).waitFor({ timeout: 20000 })
  await dlg.getByRole('button', { name: /fill it in myself/i }).click()
  await dlg.waitFor({ state: 'hidden', timeout: 5000 })
  ok(await page.getByPlaceholder('Title').isVisible(), 'the normal form is still there')

  // A real page, when Poshmark answers
  const probe = await imp(seller, { urls: [POSH1], own: true })
  const r0 = probe.data.results && probe.data.results[0]
  if (!r0 || !r0.ok) { t.note && t.note('Poshmark did not answer; skipped the live import part'); return }
  eq(r0.lot.status, 'draft')
  eq(r0.lot.listing_type, 'fixed')
  ok(r0.needs.includes('condition'), 'condition left for the seller')
  // Publishing with a blank condition is refused by the server.
  const pub = await call('/api/lots/' + r0.lot.id, { method: 'PUT', token: seller.token, json: { publish: true } })
  eq(pub.status, 400); eq(pub.data.code, 'import_incomplete')
  const pub2 = await call('/api/lots/' + r0.lot.id + '/publish', { method: 'POST', token: seller.token, json: {} })
  ok(pub2.status === 400 || pub2.status === 404, 'publish action refused: ' + pub2.status)
  const mine = (await call('/api/my-lots', { token: seller.token })).data
  eq((mine.lots || mine).find((l) => l.id === r0.lot.id).status, 'draft', 'still a draft')
  // Same link again: same draft.
  const again = await imp(seller, { urls: [POSH1], own: true })
  eq(again.data.results[0].duplicate, true)
  eq(again.data.results[0].lot.id, r0.lot.id)
  // Public never sees the draft or where it came from.
  eq((await call('/api/lots/' + r0.lot.id)).status, 404)

  // UI: bulk paste of two links, then review one draft in the editor.
  await page.getByRole('button', { name: /Import from another site/ }).click()
  await dlg.waitFor({ state: 'visible', timeout: 10000 })
  await dlg.getByLabel(/^Link/).fill(POSH2 + '\n' + 'https://www.etsy.com/shop/Nope')
  await dlg.getByLabel('This is my own listing and I own these photos').check()
  await dlg.getByRole('button', { name: /^Import 2 listings$/ }).click()
  await dlg.getByText(/Paste the link to one Etsy listing/).waitFor({ timeout: 90000 })
  if (sh) await page.screenshot({ path: `${sh}/import-results-${t.project}.png` })
  const review = dlg.getByRole('button', { name: 'Review draft' })
  await review.waitFor({ timeout: 5000 })
  await review.click()
  await page.getByText(/Imported from Poshmark/).waitFor({ timeout: 10000 })
  if (sh) await page.screenshot({ path: `${sh}/import-draft-${t.project}.png` })
  eq(await page.getByLabel('Title').inputValue(), 'Reformation Balia Linen Dress in White')
  eq(await page.getByLabel('Category').inputValue(), 'fashion')
  // Close without publishing; nothing is live.
  await page.keyboard.press('Escape')
  const after = (await call('/api/my-lots', { token: seller.token })).data
  eq((after.lots || after).filter((l) => l.status === 'active').length, 0, 'nothing auto-published')
})
