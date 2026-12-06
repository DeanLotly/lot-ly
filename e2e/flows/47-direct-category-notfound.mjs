import { test } from '../lib/harness.mjs'
import { goto, ok, eq, waitBody, bodyText } from '../lib/ui.mjs'

// A category opened directly must start in the results view (no flash of the home hero), and an unknown address
// must say so instead of silently showing the home page.
test('direct category link skips the home layout; unknown page says so', { quick: true, quickMobile: true }, async (t) => {
  const page = await t.page()
  await page.addInitScript(() => {
    window.__sawHome = false
    const check = () => { if (document.body && /Start shopping/.test(document.body.innerText || '')) window.__sawHome = true }
    new MutationObserver(check).observe(document, { childList: true, subtree: true, characterData: true })
  })
  await goto(page, t.base, '/c/fashion', { signedIn: false })
  await waitBody(page, /Matching items/)
  await page.waitForTimeout(800)
  eq(await page.evaluate(() => window.__sawHome), false, 'home hero was never drawn on a direct category link')
  ok(/Fashion/.test(await page.evaluate(() => document.title)), 'title names the category')

  await goto(page, t.base, '/definitely-not-a-page', { signedIn: false })
  await waitBody(page, /We couldn.t find that page/)
  eq(await page.evaluate(() => document.querySelector('meta[name="robots"]').getAttribute('content')), 'noindex, follow')
  await page.getByRole('button', { name: 'Back to the market' }).click()
  await waitBody(page, /Start shopping/)
  ok(!/We couldn.t find that page/.test(await bodyText(page)), 'back on the home page')
})
