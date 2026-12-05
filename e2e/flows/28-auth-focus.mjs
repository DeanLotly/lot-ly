import { test } from '../lib/harness.mjs'
import { goto, ok, eq } from '../lib/ui.mjs'

// Hotfix guard: typing in the sign-up, sign-in and reset forms must never move focus to another field. The dialog's focus
// trap used to re-run on every keystroke and jump back to its first field (Email -> Name on sign up).
const typeKeepingFocus = async (page, label, text) => {
  const field = page.locator(`.auth-modal input[aria-label="${label}"]`)
  await field.fill('') // the dialog keeps values when switching between sign in and sign up
  await field.click()
  for (const ch of text) {
    await page.keyboard.type(ch, { delay: 15 })
    const active = await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('aria-label'))
    eq(active, label, `focus left the ${label} field after typing "${ch}"`)
  }
  eq(await field.inputValue(), text, `${label} kept everything typed`)
}

test('auth forms keep focus while typing (sign up, sign in, reset)', { quick: true, quickMobile: true }, async (t) => {
  const page = await t.page(null, 'anon')
  await goto(page, t.base, '/')
  await page.locator('.btn-signin, button:has-text("Sign in")').first().click({ timeout: 20000 })
  const modal = page.locator('.auth-modal')
  await modal.waitFor({ state: 'visible', timeout: 20000 })

  // Sign in: email then password.
  await typeKeepingFocus(page, 'Email', 'admin@lot-ly.com')
  await typeKeepingFocus(page, 'Password', 'correct horse battery')

  // Sign up: name, email, password.
  await page.getByText('Sign up').click()
  await modal.locator('input[aria-label="Name"]').waitFor({ state: 'visible', timeout: 10000 })
  await typeKeepingFocus(page, 'Name', 'Levi Dean')
  await typeKeepingFocus(page, 'Email', 'admin@lot-ly.com')
  await typeKeepingFocus(page, 'Password', 'correct horse battery')
  ok(await modal.locator('input[aria-label="Name"]').inputValue() === 'Levi Dean', 'name untouched')

  // Reset: the forgot-password email field. Back to sign in first.
  await page.getByText('Sign in', { exact: true }).last().click()
  await page.getByRole('button', { name: 'Forgot password?' }).click()
  await typeKeepingFocus(page, 'Email', 'admin@lot-ly.com')
})
