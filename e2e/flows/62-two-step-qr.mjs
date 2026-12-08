import { test } from '../lib/harness.mjs'
import { call, PASSWORD } from '../lib/api.mjs'
import { goto, ok, eq, match, text, overflow } from '../lib/ui.mjs'

// Two-step setup shows a scannable QR code, with the typed key and the app link still there as fallbacks.
test('two-step setup: QR code drawn on the page, typed key and app link still shown', { quick: false, timeout: 120000 }, async (t) => {
  const u = await t.user('qr74')
  const page = await t.page(u)
  const urls = []
  page.on('request', r => urls.push(r.url()))
  await goto(page, t.base, '/account/security')
  await page.getByRole('button', { name: 'Turn on two-step sign-in' }).click({ timeout: 25000 })
  await page.getByLabel('Confirm your password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Continue' }).click()
  const qr = page.getByTestId('qr-code')
  await qr.waitFor({ timeout: 25000 })
  const box = await qr.boundingBox()
  ok(box && box.width >= 150 && Math.abs(box.width - box.height) < 2, 'square and big enough to scan ' + JSON.stringify(box))
  const dark = await qr.locator('path').getAttribute('d')
  ok(dark && dark.length > 500, 'has drawn squares')
  const secret = (await page.getByTestId('totp-secret').innerText()).replace(/\s+/g, '')
  match(secret, /^[A-Z2-7]{16,}$/)
  eq(await page.getByRole('link', { name: 'open it in your app' }).getAttribute('href').then(h => h.startsWith('otpauth://totp/')), true)
  // nothing leaves the device: no request carries the secret, and no QR service is called
  ok(!urls.some(u => u.includes(secret) || /qr/i.test(new URL(u).hostname)), 'no request leaks the key or calls a QR site')
  const o = await overflow(page)
  ok(o.over <= 0 && !o.wide.length, 'no sideways scroll ' + JSON.stringify(o))
  await page.getByRole('button', { name: 'Cancel' }).click()
})
