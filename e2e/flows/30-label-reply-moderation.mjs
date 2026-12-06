import { test } from '../lib/harness.mjs'
import { ADMIN_TOKEN } from '../lib/config.mjs'
import { createLot, call, admin, buyNow, orderAction } from '../lib/api.mjs'
import { goto, ok, eq, match, until } from '../lib/ui.mjs'
import { mkdirSync } from 'node:fs'

// Feature 47: a label preview and packing slip for sellers, and moderation of seller replies (report, queue, remove, restore).
const shots = () => { const d = process.env.F47_SHOTS; if (d) mkdirSync(d, { recursive: true }); return d }
const word = (t, p) => p + t.run.replace(/[^a-z0-9]+/g, '').slice(0, 6) + t.project[0] + t.attempt
let bust = 0
const TRACK = '9400111899223197428490'

test('label preview: the seller sees from, to, weight and a packing slip before buying postage; nobody else can', { quick: true, quickMobile: true, timeout: 240000 }, async (t) => {
  const seller = await t.user('lpseller'), buyer = await t.user('lpbuyer'), other = await t.user('lpother')
  const w = word(t, 'lblz'); const sh = shots()
  const lot = await createLot(seller, { title: `E2E ${w} label lamp`, starting_bid: 2400, shipping_type: 'flat', shipping_cents: 600, package_weight_oz: 40, package_length_in: 12, package_width_in: 10, package_height_in: 8, package_preset: 'medium' })
  const oid = await buyNow(buyer, lot)
  // Rules at the API.
  eq((await call(`/api/orders/${oid}/label-preview`, { token: buyer.token })).status, 403, 'the buyer has no label preview')
  eq((await call(`/api/orders/${oid}/label-preview`, { token: other.token })).status, 403, 'a stranger has none either')
  const p0 = (await call(`/api/orders/${oid}/label-preview`, { token: seller.token })).data.preview
  ok(p0.missing.includes('ship_from'), 'no return address yet is flagged'); eq(p0.package.weight_text, '2 lb 8 oz'); eq(p0.package.dims_text, '12 × 10 × 8 in')
  ok(/E2E Buyer/.test(p0.to.lines.join('|')), 'ship-to is the buyer address')

  // The seller opens it from the order card.
  const sp = await t.page(seller)
  await goto(sp, t.base, '/account/sales')
  await sp.getByRole('heading', { name: /^Sales \(/ }).waitFor({ timeout: 20000 })
  const open = sp.locator('.label-preview-open').first()
  await open.waitFor({ timeout: 25000 })
  await open.click()
  const label = sp.locator('.lp-label')
  await label.waitFor({ timeout: 15000 })
  match(await label.innerText(), /PREVIEW ONLY/); match(await label.innerText(), /E2E Buyer/); match(await label.innerText(), /2 lb 8 oz/); match(await label.innerText(), /Return address not set/)
  await sp.locator('.lp-notes').waitFor({ timeout: 5000 })
  match(await sp.locator('.lp-slip').innerText(), new RegExp(w))
  if (sh) await sp.screenshot({ path: sh + `/label-preview-${t.project}.png` })
  eq(await sp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true, 'no sideways scroll with the preview open')
  await sp.keyboard.press('Escape')
  eq(await sp.locator('.lp-label').count(), 0, 'Escape closes the preview')

  // With a return address saved the warning goes and the address prints.
  ok((await call('/api/seller-settings', { method: 'PUT', token: seller.token, json: { ship_from: { name: 'E2E Shop', line1: '9 Oak Ave', city: 'Austin', state: 'TX', zip: '78701' } } })).ok, 'ship-from saved')
  await open.click()
  await sp.locator('.lp-label').waitFor({ timeout: 15000 })
  const text = await sp.locator('.lp-label').innerText()
  match(text, /9 Oak Ave/); match(text, /Austin, TX 78701/)
  eq(await sp.locator('.lp-notes').count(), 0, 'no warnings when the label is complete')
  await sp.keyboard.press('Escape')

  // Once shipped it still previews (reprints), and a delivered-and-confirmed order does not.
  ok((await orderAction(seller, oid, 'ship', { carrier: 'USPS', tracking_number: TRACK })).ok, 'shipped')
  eq((await call(`/api/orders/${oid}/label-preview`, { token: seller.token })).status, 200, 'still available after shipping')
  ok((await orderAction(buyer, oid, 'deliver')).ok); ok((await orderAction(buyer, oid, 'confirm')).ok)
  eq((await call(`/api/orders/${oid}/label-preview`, { token: seller.token })).status, 409, 'closed once complete')
})

test('reply moderation: members report a reply, admins keep, remove (seller is told) and restore it', { quick: true, timeout: 300000 }, async (t) => {
  const seller = await t.user('rmseller'), buyer = await t.user('rmbuyer'), buyer2 = await t.user('rmbuyer2')
  t.allowErrors(/status of 4\d\d.*\/api\/(reports|reviews\/[^/]+\/(reply|remove-reply|restore-reply))/)
  const w = word(t, 'rmz'); const sh = shots()
  const lot1 = await createLot(seller, { title: `E2E ${w} first`, starting_bid: 900 })
  const lot2 = await createLot(seller, { title: `E2E ${w} second`, starting_bid: 900 })
  const finish = async (b, lotId) => { const oid = await buyNow(b, lotId); await orderAction(seller, oid, 'ship', { carrier: 'USPS', tracking_number: TRACK }); await orderAction(b, oid, 'deliver'); ok((await orderAction(b, oid, 'confirm')).ok, 'confirmed'); return oid }
  const o1 = await finish(buyer, lot1), o2 = await finish(buyer2, lot2)
  const rv1 = (await call('/api/reviews', { method: 'POST', token: buyer.token, json: { order_id: o1, rating: 2, body: 'Slow to arrive. E2E' } })).data.review
  const rv2 = (await call('/api/reviews', { method: 'POST', token: buyer2.token, json: { order_id: o2, rating: 5, body: 'Lovely. E2E' } })).data.review
  ok(rv1 && rv2, 'reviews')
  ok((await call(`/api/reviews/${rv1.id}/reply`, { method: 'POST', token: seller.token, json: { reply: 'Sorry you felt that way, shipping was on time.' } })).ok, 'reply 1')
  ok((await call(`/api/reviews/${rv2.id}/reply`, { method: 'POST', token: seller.token, json: { reply: 'Thank you!' } })).ok, 'reply 2')

  // API rules for reports.
  eq((await call('/api/reports', { method: 'POST', json: { subject_type: 'review_reply', subject_id: rv1.id, reason: 'spam' } })).status, 401, 'sign in to report')
  eq((await call('/api/reports', { method: 'POST', token: seller.token, json: { subject_type: 'review_reply', subject_id: rv1.id, reason: 'spam' } })).status, 400, 'not your own reply')
  eq((await call('/api/reports', { method: 'POST', token: buyer2.token, json: { subject_type: 'review_reply', subject_id: rv1.id, reason: 'nonsense' } })).status, 400, 'reason is checked')

  // A member reports it in the UI.
  const bp = await t.page(buyer2)
  await goto(bp, t.base, `/shop/${seller.username}?tab=reviews`)
  const blk = () => bp.locator('div').filter({ hasText: 'Slow to arrive. E2E' }).filter({ has: bp.locator('.review-reply') }).last()
  await blk().locator('.reply-report').waitFor({ timeout: 25000 })
  await blk().locator('.reply-report').click()
  await blk().getByLabel('Reason').selectOption('harassment')
  await blk().getByLabel('Add a note (optional)').fill('Dismissive to the buyer, e2e')
  await blk().locator('.reply-report-send').click()
  await blk().locator('.reply-reported').waitFor({ timeout: 15000 })
  eq((await call('/api/reports', { method: 'POST', token: buyer2.token, json: { subject_type: 'review_reply', subject_id: rv1.id, reason: 'spam' } })).status, 409, 'a second report by the same person is a polite 409')

  // The admin sees it on Needs attention and in the queue; reports stay out of the general list.
  const q = await admin('/api/admin/review-replies?filter=reported')
  ok(q.data.replies.some((x) => x.id === rv1.id && x.open_reports === 1), 'reported queue has it')
  ok(!q.data.replies.some((x) => x.id === rv2.id), 'the unreported reply is not in it')
  ok(!(await admin('/api/admin/reports?status=open')).data.reports.some((r) => r.subject_type === 'review_reply'), 'general reports list leaves reply reports out')
  eq((await call('/api/admin/review-replies', { token: buyer.token })).status, 403, 'queue is admin only')
  const ap = await t.page({ token: ADMIN_TOKEN, name: 'e2e admin' })
  await goto(ap, t.base, '/account/admin')
  const item = ap.locator('.admin-attention-item[data-queue="reply_reports"]')
  await item.waitFor({ timeout: 25000 })
  await item.click()
  const card = ap.locator(`.reply-queue-card[data-review="${rv1.id}"]`)
  await card.waitFor({ timeout: 25000 })
  match(await card.innerText(), /Dismissive to the buyer, e2e/)
  if (sh) await ap.screenshot({ path: sh + `/reply-queue-${t.project}.png` })
  // Remove with a note: the seller is told, the public no longer sees it, the reports close.
  await card.locator('.reply-remove').click()
  await card.getByLabel('Note to the seller').fill('Keep it about the order, e2e')
  await card.locator('.reply-remove-confirm').click()
  await ap.locator(`.reply-queue-card[data-review="${rv1.id}"]`).waitFor({ state: 'detached', timeout: 25000 })
  const pub = (await call('/api/reviews?user_id=' + seller.id + '&fresh=1&_=' + (++bust))).data.reviews.find((x) => x.id === rv1.id)
  eq(pub.reply, null); eq(pub.reply_removed, true)
  const note = await until(() => call('/api/notifications?fresh=1&_=' + (++bust), { token: seller.token }).then((r) => r.data.notifications || []), (l) => l.some((n) => /reply you wrote was removed/.test(n.title || '')), { what: 'seller told' })
  ok(note.some((n) => /Keep it about the order, e2e/.test(n.body || '')), 'the moderator note reaches the seller')
  eq((await admin('/api/admin/review-replies?filter=reported')).data.replies.some((x) => x.id === rv1.id), false, 'queue is clear')
  // Removed tab: restore puts it back.
  await ap.getByRole('button', { name: 'Removed', exact: true }).click()
  const rcard = ap.locator(`.reply-queue-card[data-review="${rv1.id}"]`)
  await rcard.waitFor({ timeout: 25000 })
  match(await rcard.innerText(), /Sorry you felt that way/)
  await rcard.locator('.reply-restore').click()
  await ap.locator(`.reply-queue-card[data-review="${rv1.id}"]`).waitFor({ state: 'detached', timeout: 25000 })
  const back = (await call('/api/reviews?user_id=' + seller.id + '&fresh=1&_=' + (++bust))).data.reviews.find((x) => x.id === rv1.id)
  eq(back.reply, 'Sorry you felt that way, shipping was on time.', 'restored text is public again'); eq(back.reply_removed, false)
  // Keep: a fresh report on the other reply, dismissed from the queue, reply stays.
  ok((await call('/api/reports', { method: 'POST', token: buyer.token, json: { subject_type: 'review_reply', subject_id: rv2.id, reason: 'other' } })).ok, 'report on reply 2')
  await ap.getByRole('button', { name: 'Reported', exact: true }).click()
  const kcard = ap.locator(`.reply-queue-card[data-review="${rv2.id}"]`)
  await kcard.waitFor({ timeout: 25000 })
  await kcard.locator('.reply-keep').click()
  await ap.locator(`.reply-queue-card[data-review="${rv2.id}"]`).waitFor({ state: 'detached', timeout: 25000 })
  eq((await fresh2(seller.id)).find((x) => x.id === rv2.id).reply, 'Thank you!', 'kept reply stays public')
  async function fresh2(id) { return (await call('/api/reviews?user_id=' + id + '&fresh=1&_=' + (++bust))).data.reviews }
})
