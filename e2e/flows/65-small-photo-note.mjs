import { test } from '../lib/harness.mjs'
import { makePng } from '../lib/png.mjs'
import { goto, ok, eq, text } from '../lib/ui.mjs'

// A gentle note when a new photo is under 500 x 500 (Google Shopping asks for that size from Jan 31, 2027). Nothing is blocked.
test('listing form: small photos get a calm note, big ones do not', { timeout: 120000 }, async (t) => {
  const seller = await t.user('smallph74')
  const page = await t.page(seller)
  await goto(page, t.base, '/')
  await page.locator('.btn-sell, .tabbar .tab-item:has-text("Sell")').first().click({ timeout: 20000 })
  const input = page.locator('input[type=file]').first()
  const note = page.getByTestId('small-photo-note')
  await input.setInputFiles([{ name: 'big.png', mimeType: 'image/png', buffer: makePng(800, 600, [20, 20, 20]) }])
  await page.getByAltText('Photo 1').waitFor({ timeout: 20000 })
  await page.waitForTimeout(600)
  eq(await note.count(), 0, 'no note for a big photo')
  await input.setInputFiles([{ name: 'small.png', mimeType: 'image/png', buffer: makePng(320, 240, [90, 90, 160]) }])
  await note.waitFor({ timeout: 20000 })
  await text(page, /This photo is small \(under 500 × 500 pixels\)/)
  await text(page, /January 31, 2027/)
  await input.setInputFiles([{ name: 'tiny.png', mimeType: 'image/png', buffer: makePng(100, 100, [160, 90, 90]) }])
  await text(page, /2 of these photos are small/, 20000)
  // The note never blocks anything: the photo strip and the form are still there.
  eq(await page.getByAltText('Photo 3').count(), 1)
  const box = await note.boundingBox()
  ok(box && box.width > 150, 'note is visible ' + JSON.stringify(box))
  // Removing the small ones clears it.
  await page.getByRole('button', { name: 'Remove photo' }).nth(2).click()
  await page.getByRole('button', { name: 'Remove photo' }).nth(1).click()
  await note.waitFor({ state: 'detached', timeout: 10000 })
})
