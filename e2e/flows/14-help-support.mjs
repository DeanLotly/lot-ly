import { test } from '../lib/harness.mjs'
import { call } from '../lib/api.mjs'
import { makePng } from '../lib/png.mjs'
import { goto, text, ok, eq, click, bodyText, waitBody, until } from '../lib/ui.mjs'

test('help center search, article and helpful vote', { quick: true, quickMobile: true }, async (t) => {
  const page = await t.page()
  await goto(page, t.base, '/help', { signedIn: false })
  await text(page, /Help/)
  const box = page.getByPlaceholder(/Fees, claims, bidding/).first()
  await box.fill('claim')
  await waitBody(page, /claim/i)
  const link = page.locator('a[href^="/help/"]').filter({ hasText: /claim/i }).first()
  await link.waitFor({ timeout: 20000 })
  await link.click()
  await page.waitForURL(/\/help\/[a-z0-9-]+/, { timeout: 20000 })
  await page.getByText(/Was this (article )?helpful/i).first().waitFor({ timeout: 20000 })
  await page.getByRole('button', { name: 'Yes', exact: true }).click()
  await waitBody(page, /Thanks/i)
})

test('open a support ticket with a photo and reply to it', {}, async (t) => {
  const user = await t.user('supuser')
  const page = await t.page(user)
  await goto(page, t.base, '/account/support')
  await click(page, 'Contact support')
  await page.getByPlaceholder('Tell us what happened').fill(`E2E support question ${t.run} ${t.project}${t.attempt}: my package tracking looks stuck.`)
  await page.locator('input[type=file]').last().setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: makePng(240, 160, [60, 120, 200]) })
  await click(page, 'Send message')
  await page.getByRole('button', { name: 'View ticket' }).click({ timeout: 30000 })
  await page.getByPlaceholder('Write a reply').waitFor({ timeout: 20000 })
  const tickets = (await call('/api/support/tickets', { token: user.token })).data.tickets || []
  eq(tickets.length, 1)
  await page.getByPlaceholder('Write a reply').fill('Adding more detail from the e2e suite.')
  await click(page, 'Send reply')
  await waitBody(page, /Adding more detail/)
  const d = (await call('/api/support/tickets/' + tickets[0].id, { token: user.token })).data
  ok(JSON.stringify(d).includes('Adding more detail'), 'reply stored')
})
