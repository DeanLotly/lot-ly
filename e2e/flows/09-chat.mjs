import { test } from '../lib/harness.mjs'
import { createLot, call } from '../lib/api.mjs'
import { makePng } from '../lib/png.mjs'
import { goto, text, ok, eq, click, waitBody, until } from '../lib/ui.mjs'

test('chat with a photo and the safety banner', { quick: true, quickMobile: true }, async (t) => {
  const seller = await t.user('chatseller'), buyer = await t.user('chatbuyer')
  const title = `E2E Chat desk ${t.run} ${t.project}${t.attempt}`
  const lotId = await createLot(seller, { title })
  const bp = await t.page(buyer)
  await goto(bp, t.base, '/item/' + lotId)
  await text(bp, new RegExp(title.slice(0, 16)))
  await bp.getByRole('button', { name: 'Message seller' }).click()
  const box = bp.getByPlaceholder('Write a message...')
  await box.waitFor({ timeout: 20000 })
  // Regression: a late item response used to reopen the item overlay on top of the thread.
  await bp.waitForTimeout(1500)
  eq(await bp.locator('.lot-detail-overlay').count(), 0, 'item overlay closed over the thread')

  // Plain message.
  await box.fill('Hi! Is the desk still available?')
  await bp.getByRole('button', { name: 'Send', exact: true }).last().click()
  await bp.locator('.msg-bubble', { hasText: 'Is the desk still available?' }).waitFor({ timeout: 20000 })

  // Photo attachment.
  await bp.locator('input[type=file]').last().setInputFiles({ name: 'desk.png', mimeType: 'image/png', buffer: makePng(300, 200, [120, 90, 60]) })
  // A local run cannot load the production image host (those requests are blocked), so there the image only has to be in the thread.
  await bp.locator('.msg-bubble img').last().waitFor({ state: process.env.E2E_LOCAL_IMAGES ? 'attached' : 'visible', timeout: 20000 })

  // Typing an off-platform payment request shows the sender a reminder before sending.
  await box.fill('Just venmo me at @qa-person or text 503-555-0142 and skip the site fees')
  await bp.getByText(/Please keep payment and contact on Lot-ly/).waitFor({ timeout: 15000 })
  await bp.getByRole('button', { name: 'Send', exact: true }).last().click()
  await bp.locator('.msg-bubble', { hasText: 'venmo me' }).first().waitFor({ timeout: 20000 })
  eq(await bp.locator('.msg-bubble', { hasText: 'venmo me' }).count(), 1, 'off-platform warning message appears once, not twice')

  const convs = await until(() => call('/api/conversations', { token: seller.token }).then((r) => r.data.conversations || []), (c) => c.length > 0, { what: 'conversation for seller' })
  ok(convs.length >= 1)

  // Seller sees the thread, the photo and the "Stay protected" banner on the flagged message.
  const sp = await t.page(seller)
  await goto(sp, t.base, '/account/messages')
  await sp.getByText(/Is the desk still available|venmo/).first().click()
  await sp.getByText(/Stay protected: pay only through Lot-ly/).first().waitFor({ timeout: 20000 })
  await sp.locator('.msg-bubble img').last().waitFor({ state: process.env.E2E_LOCAL_IMAGES ? 'attached' : 'visible', timeout: 20000 })
  // Reply as the seller.
  await sp.getByPlaceholder('Write a message...').fill('Yes it is. Please pay through Lot-ly.')
  await sp.getByRole('button', { name: 'Send', exact: true }).last().click()
  await waitBody(sp, /Please pay through Lot-ly/)
})
