import { test } from '../lib/harness.mjs'
import { call, createLot, buyNow, orderAction, orderOf, getLot, admin, PASSWORD } from '../lib/api.mjs'
import { goto, ok, eq, match, text, until, overflow } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Phase 1 of the iPhone/Android apps: Apple requires self-serve account deletion and a way to block abusive members.
const shots = () => { const d = process.env.F68_SHOTS; if (d) mkdirSync(d, { recursive: true }); return d }
const word = (t, p) => p + t.run.replace(/[^a-z0-9]+/g, '').slice(0, 6) + t.project[0] + t.attempt

test('delete my account: open orders block it, then password + DELETE anonymizes the account and signs out', { quick: true, quickMobile: true, timeout: 240000 }, async (t) => {
  t.allowErrors(/40[139]/)
  const seller = await t.user('del68seller'), buyer = await t.user('del68buyer')
  const sh = shots()
  const soldTitle = `E2E ${word(t, 'dsold')} cane chair`
  const ownTitle = `E2E ${word(t, 'down')} wool throw`
  const soldLot = await createLot(seller, { title: soldTitle })
  const ownLot = await createLot(buyer, { title: ownTitle })
  const oid = await buyNow(buyer, soldLot)

  // 1. With an open purchase the screen says what to finish first and offers no delete button.
  const page = await t.page(buyer)
  await goto(page, t.base, '/account/security')
  await page.getByRole('button', { name: 'Delete my account' }).click()
  await text(page, /You can't delete your account yet/, 25000)
  await text(page, /1 purchase that isn't finished/)
  eq(await page.getByRole('button', { name: 'Permanently delete my account' }).count(), 0)
  const o1 = await overflow(page)
  ok(o1.over <= 0 && !o1.wide.length, 'no sideways scroll ' + JSON.stringify(o1))
  if (sh) await page.locator('#delete-account').screenshot({ path: sh + `/delete-blocked-${t.project}.png` })
  // The API refuses too, even with the right password and the word.
  const refused = await call('/api/me/delete', { method: 'POST', token: buyer.token, json: { confirm: 'DELETE', password: PASSWORD } })
  eq(refused.status, 409)
  match(refused.data.error, /purchase/)
  eq((await call('/api/me', { token: buyer.token })).status, 200, 'still signed in')

  // 2. Finish the order: shipped, delivered, confirmed.
  await orderAction(seller, oid, 'ship', { carrier: 'USPS', tracking_number: '9400111899223197428490' })
  await orderAction(buyer, oid, 'deliver')
  eq((await orderAction(buyer, oid, 'confirm')).status, 200)
  await call('/api/favorites', { method: 'POST', token: buyer.token, json: { lot_id: soldLot } }).catch(() => {})

  // 3. Now the form: wrong password is refused, the button waits for the word DELETE.
  await goto(page, t.base, '/account/security')
  await page.getByRole('button', { name: 'Delete my account' }).click()
  await text(page, /Here's what happens when you delete your account/, 25000)
  await text(page, /Deleted member/)
  const go = page.getByRole('button', { name: 'Permanently delete my account' })
  eq(await go.isDisabled(), true, 'disabled until both fields are filled')
  await page.locator('#del-pw').fill('not-my-password')
  await page.locator('#del-word').fill('delete me')
  eq(await go.isDisabled(), true, 'the word must be DELETE')
  await page.locator('#del-word').fill('DELETE')
  if (sh) await page.locator('#delete-account').screenshot({ path: sh + `/delete-confirm-${t.project}.png` })
  await go.click()
  await text(page, /That password isn't right/, 25000)
  eq((await call('/api/me', { token: buyer.token })).status, 200, 'a wrong password deletes nothing')

  // 4. Right password: signed out, account anonymized, records kept.
  await page.locator('#del-pw').fill(PASSWORD)
  await go.click()
  await page.waitForFunction(() => !localStorage.getItem('lotly-token'), null, { timeout: 25000 })
  eq((await call('/api/me', { token: buyer.token })).status, 401, 'old session is dead')
  const login = await call('/api/login', { method: 'POST', json: { email: buyer.email, password: PASSWORD } })
  eq(login.status, 401, 'the old email and password no longer work')
  const row = (await admin('/api/admin/users?id=' + encodeURIComponent(buyer.id))).data.users[0]
  eq(row.name, 'Deleted member')
  eq(row.username, null)
  ok(!/^E2E/.test(row.name) && row.email !== buyer.email, 'name and email were wiped')
  const own = await getLot(ownLot)
  ok(!own || own.status !== 'active', 'their listing ended: ' + (own && own.status))
  const kept = await orderOf(seller, oid)
  eq(kept.status, 'confirmed', 'the order record stays')
  eq(kept.buyer_name, 'Deleted member', 'the seller sees Deleted member')
  const shop = await call('/api/sellers/' + buyer.id)
  eq(shop.status, 404, 'no public shop page')
  // Deleting twice is refused, politely.
  const again = await call('/api/me/delete', { method: 'POST', token: buyer.token, json: { confirm: 'DELETE', password: PASSWORD } })
  eq(again.status, 401)
})

test('block a member from a message thread and a profile: their messages vanish, they cannot message or offer', { quick: true, quickMobile: true, timeout: 240000 }, async (t) => {
  t.allowErrors(/40[139]/)
  const me = await t.user('blk68me'), abuser = await t.user('blk68abuser')
  const sh = shots()
  const title = `E2E ${word(t, 'blk')} brass lamp`
  const lotId = await createLot(me, { title })
  const said = await call('/api/messages', { method: 'POST', token: abuser.token, json: { to_user: me.id, lot_id: lotId, body: 'Hello from the abuser E2E' } })
  eq(said.status, 200, JSON.stringify(said.data))
  const conv = `${lotId}.${abuser.id}`

  const page = await t.page(me)
  let dialogs = 0
  page.on('dialog', (d) => { dialogs++; d.accept() })
  await goto(page, t.base, '/account/messages/' + encodeURIComponent(conv))
  await text(page, /Hello from the abuser E2E/, 25000)
  await page.getByRole('button', { name: 'Conversation menu' }).click()
  await page.locator('.msg-menu-list').getByRole('button', { name: 'Block' }).click()
  await text(page, /You blocked /, 25000)
  eq(dialogs, 1, 'blocking asks first')
  eq(await page.getByText('Hello from the abuser E2E').count(), 0, 'their message is hidden')
  eq(await page.locator('.msg-composer').count(), 0, 'no composer for a blocked member')
  const o = await overflow(page)
  ok(o.over <= 0 && !o.wide.length, 'no sideways scroll ' + JSON.stringify(o))
  if (sh) { await page.waitForTimeout(3000); await page.screenshot({ path: sh + `/block-thread-${t.project}.png` }) }
  const api = await call('/api/conversations/' + encodeURIComponent(conv) + '/messages', { token: me.token })
  eq(api.data.messages.length, 0)
  eq(api.data.conversation.blocked, true)

  // The blocked member can't message, offer or buy, and isn't told why.
  const msg = await call('/api/messages', { method: 'POST', token: abuser.token, json: { to_user: me.id, lot_id: lotId, body: 'Please reply' } })
  eq(msg.status, 403); ok(!/block/i.test(msg.data.error), msg.data.error)
  const offer = await call('/api/offers', { method: 'POST', token: abuser.token, json: { lot_id: lotId, amount: 1000 } })
  eq(offer.status, 403)
  const buy = await call('/api/purchase', { method: 'POST', token: abuser.token, json: { lot_id: lotId, address: { name: 'E2E', line1: '12 Market St', city: 'Portland', state: 'OR', zip: '97201', country: 'US' } } })
  ok(buy.status === 403 || buy.status === 404, 'cannot buy: ' + buy.status)
  const inbox = await call('/api/conversations', { token: me.token })
  ok(!inbox.data.conversations.some((c) => c.other_id === abuser.id), 'their conversation is not in my inbox')

  // Unblock from the same screen and the thread comes back.
  await page.getByRole('button', { name: 'Unblock' }).first().click()
  await text(page, /Hello from the abuser E2E/, 25000)
  eq((await call('/api/messages', { method: 'POST', token: abuser.token, json: { to_user: me.id, lot_id: lotId, body: 'Thanks' } })).status, 200)

  // The profile has Block too, under More.
  await goto(page, t.base, '/seller/' + encodeURIComponent(abuser.id))
  const more = page.getByLabel('More actions for this shop')
  await more.click({ timeout: 25000 })
  await page.getByRole('button', { name: 'Block', exact: true }).click({ timeout: 25000 })
  await page.getByRole('button', { name: 'Unblock', exact: true }).waitFor({ timeout: 25000 })
  if (sh) { await page.waitForTimeout(3000); await page.screenshot({ path: sh + `/block-profile-${t.project}.png` }) }
  eq(((await call('/api/blocks', { token: me.token })).data.users || []).some((u) => u.id === abuser.id), true)
  await page.getByRole('button', { name: 'Unblock', exact: true }).click()
  await page.getByRole('button', { name: 'Block', exact: true }).waitFor({ timeout: 25000 })
  eq(((await call('/api/blocks', { token: me.token })).data.users || []).length, 0)
})
