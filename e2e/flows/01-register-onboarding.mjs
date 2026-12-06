import { test, skip } from '../lib/harness.mjs'
import { call, PASSWORD } from '../lib/api.mjs'
import { goto, click, fill, waitBody, text, ok, eq } from '../lib/ui.mjs'

test('register and onboarding', { quick: true, quickMobile: true }, async (t) => {
  const page = await t.page(null, 'anon')
  const email = `qa-e2e-register-${t.project}${t.attempt}-${t.run}@lot-ly.test`
  await goto(page, t.base, '/')
  await page.locator('.btn-signin, button:has-text("Sign in")').first().click({ timeout: 20000 })
  await page.getByText('Sign up').click()
  await fill(page, 'Name', 'E2E Newcomer')
  await fill(page, 'Email', email)
  await fill(page, 'Password', PASSWORD)
  const reg = page.waitForResponse((r) => r.url().includes('/api/register'), { timeout: 20000 })
  await page.locator('.auth-modal button').first().click()
  const res = await reg
  if (res.status() === 429) { t.allowErrors(/429/); skip('register is IP rate limited (8/hour); rerun later') }
  eq(res.status(), 200)

  // The covering sheet waits until a later visit, so a new shopper can look around first.
  await page.locator('.auth-modal').waitFor({ state: 'hidden', timeout: 20000 })
  eq(await page.locator('.feed-onboard-sheet').count(), 0, 'no tune-your-feed sheet in the signup session')

  // A later session (same account, signup flag cleared) can open the three skippable steps.
  await page.evaluate(() => sessionStorage.removeItem('lotly-signup-session'))
  await page.reload({ waitUntil: 'domcontentloaded' })
  const sheet = page.locator('.feed-onboard-sheet')
  await sheet.waitFor({ state: 'visible', timeout: 20000 })
  await text(page, /Tune your feed · 1 of 3/)
  ok(await page.getByText('Skip for now').isVisible())
  await sheet.getByRole('button', { name: 'Fashion', exact: true }).click()
  await sheet.getByRole('button', { name: 'Vintage', exact: true }).click()
  await click(page, 'Continue')
  await text(page, /2 of 3/)
  await text(page, /Your sizes/)
  const sizeM = sheet.getByRole('button', { name: 'M', exact: true }).first()
  await sizeM.scrollIntoViewIfNeeded()
  await sizeM.click()
  await click(page, 'Continue')
  await text(page, /3 of 3/)
  await sheet.getByRole('button', { name: 'Nike', exact: true }).click()
  await sheet.getByRole('button', { name: /\$25.\$75/ }).click()
  await click(page, 'See my feed')
  await sheet.waitFor({ state: 'hidden', timeout: 20000 })

  const token = await page.evaluate(() => localStorage.getItem('lotly-token'))
  const prefs = (await call('/api/me/feed-prefs', { token })).data.prefs
  ok(prefs.onboarded, 'onboarded stamped')
  ok(prefs.categories.includes('fashion') && prefs.categories.includes('vintage'), 'categories ' + prefs.categories)
  ok(prefs.sizes.includes('M'), 'sizes ' + prefs.sizes)
  ok(prefs.brands.includes('Nike'), 'brands ' + prefs.brands)
  eq(prefs.min_price, 2500); eq(prefs.max_price, 7500)

  // For you is the signed-in default, and the sheet does not come back after a reload.
  await page.locator('.home-feed-tab.is-on').waitFor({ timeout: 20000 })
  eq((await page.locator('.home-feed-tab.is-on').innerText()).trim(), 'For you')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.locator('.home-feed-tabs').waitFor({ timeout: 20000 })
  eq(await page.locator('.feed-onboard-sheet').count(), 0)

  // Editable later in Account -> Preferences.
  await goto(page, t.base, '/account/preferences')
  await waitBody(page, /Save preferences/)
  const vintage = page.getByRole('button', { name: 'Vintage', exact: true })
  eq(await vintage.getAttribute('aria-pressed'), 'true')
  await vintage.click()
  await click(page, 'Save preferences')
  await page.waitForFunction(async (tk) => {
    const r = await fetch('/api/me/feed-prefs', { headers: { Authorization: 'Bearer ' + tk } })
    const d = await r.json(); return !(d.prefs.categories || []).includes('vintage')
  }, token, { timeout: 15000 })
})
