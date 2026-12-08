// Security sweep: A = seller, B = buyer, C = unrelated member. C (and B where it should fail) try every object of A/B.
import { seedUser, createLot, call, buyNow, ADDRESS } from './lib/api.mjs'
import { readFileSync } from 'node:fs'
const out = []
const expectDenied = async (label, p) => {
  const r = await p
  const leaked = r.ok && r.status < 300
  out.push({ label, status: r.status, ok: !leaked, body: leaked ? JSON.stringify(r.data).slice(0, 160) : '' })
}
const A = await seedUser('sec a', { balanceCents: 0 })
const B = await seedUser('sec b', { balanceCents: 50000, limitsLifted: true })
const C = await seedUser('sec c', { balanceCents: 50000 })
const lot = await createLot(A)
const lot2 = await createLot(A)
// B: favorite, message, offer, address, buy
await call('/api/favorites/' + lot2, { method: 'POST', token: B.token })
const m = await call('/api/messages', { method: 'POST', token: B.token, json: { lot_id: lot2, to_user: A.id, body: 'Is this still available?' } })
const conv = await call('/api/conversations', { token: B.token })
const convId = (conv.data.conversations || conv.data.threads || [])[0]?.id
const addr = await call('/api/addresses', { method: 'POST', token: B.token, json: { ...ADDRESS, label: 'Home' } })
const addrId = addr.data.id || addr.data.address?.id || (addr.data.addresses || [])[0]?.id
const offer = await call('/api/offers', { method: 'POST', token: B.token, json: { lot_id: lot2, amount: 20 } })
const offerId = offer.data.id || offer.data.offer?.id
let orderId = null
try { const o = await buyNow(B, lot); orderId = o.id || o.order?.id || o.order_id || (o.orders || [])[0]?.id } catch (e) { out.push({ label: 'setup buyNow', ok: false, status: 0, body: String(e).slice(0, 120) }) }
if (!orderId) { const os = await call('/api/orders', { token: B.token }); orderId = (os.data.orders || [])[0]?.id }
out.push({ label: `setup ids order=${!!orderId} conv=${!!convId} addr=${!!addrId} offer=${!!offerId} msg=${m.status}`, ok: true, status: 0 })
// Orders
if (orderId) {
  await expectDenied('C reads B/A order', call('/api/orders/' + orderId, { token: C.token }))
  for (const act of ['ship', 'confirm', 'cancel', 'claim', 'return', 'pay', 'mark-delivered', 'address']) await expectDenied('C order action ' + act, call(`/api/orders/${orderId}/${act}`, { method: 'POST', token: C.token, json: { carrier: 'usps', tracking_number: '9400111899223856920000', reason: 'not_received', description: 'x'.repeat(30) } }))
  await expectDenied('B (buyer) ships own purchase', call(`/api/orders/${orderId}/ship`, { method: 'POST', token: B.token, json: { carrier: 'usps', tracking_number: '9400111899223856920000' } }))
  await expectDenied('anon reads order', call('/api/orders/' + orderId, {}))
}
// Messages / conversations
if (convId) {
  await expectDenied('C reads conversation', call(`/api/conversations/${convId}`, { token: C.token }))
  await expectDenied('C reads conversation messages', call(`/api/conversations/${convId}/messages`, { token: C.token }))
  await expectDenied('C posts into conversation', call(`/api/conversations/${convId}/messages`, { method: 'POST', token: C.token, json: { body: 'hi' } }))
  await expectDenied('C archives conversation', call(`/api/conversations/${convId}/archive`, { method: 'POST', token: C.token }))
}
await expectDenied('C reads messages for lot2 with A', call(`/api/messages?lot_id=${lot2}&with=${A.id}&other_id=${A.id}&user_id=${B.id}`, { token: C.token }).then(r => ({ ...r, ok: r.ok && JSON.stringify(r.data).includes('still available') })))
// Offers
if (offerId) {
  await expectDenied('C responds to B offer (accept)', call('/api/offers/respond', { method: 'POST', token: C.token, json: { offer_id: offerId, id: offerId, action: 'accept' } }))
  await expectDenied('B accepts own offer as seller', call('/api/offers/respond', { method: 'POST', token: B.token, json: { offer_id: offerId, id: offerId, action: 'accept' } }))
}
// Listings
await expectDenied('C edits A listing', call('/api/lots/' + lot2, { method: 'PUT', token: C.token, json: { title: 'pwned title here' } }))
await expectDenied('C edits A listing (PATCH)', call('/api/lots/' + lot2, { method: 'PATCH', token: C.token, json: { title: 'pwned title here' } }))
await expectDenied('C deletes A listing', call('/api/lots/' + lot2, { method: 'DELETE', token: C.token }))
await expectDenied('C bulk-edits A listing', call('/api/my-lots/bulk', { method: 'POST', token: C.token, json: { ids: [lot2], lot_ids: [lot2], action: 'end' } }).then(async (r) => { const l = await call('/api/lots/' + lot2, {}); const st = (l.data.lot || l.data).status; return { ...r, ok: st !== 'active', data: { status: st } } }))
await expectDenied('C offer-to-likers on A listing', call(`/api/lots/${lot2}/offer-to-likers`, { method: 'POST', token: C.token, json: { amount_cents: 100 } }))
// Addresses
if (addrId) {
  await expectDenied('C reads B address', call('/api/addresses/' + addrId, { token: C.token }))
  await expectDenied('C edits B address', call('/api/addresses/' + addrId, { method: 'PUT', token: C.token, json: { ...ADDRESS, line1: 'pwned' } }))
  await expectDenied('C deletes B address', call('/api/addresses/' + addrId, { method: 'DELETE', token: C.token }))
  const list = await call('/api/addresses', { token: C.token })
  out.push({ label: 'C address list excludes B', ok: !JSON.stringify(list.data).includes(addrId), status: list.status })
}
// Favorites
const fav = await call('/api/favorites', { token: C.token })
out.push({ label: 'C favorites excludes B favorite', ok: !JSON.stringify(fav.data).includes(lot2), status: fav.status })
await expectDenied('C reads B favorites via param', call('/api/favorites?user_id=' + B.id, { token: C.token }).then(r => ({ ...r, ok: r.ok && JSON.stringify(r.data).includes(lot2) })))
// Claims / returns / payouts / spotlight
await expectDenied('C lists claim of order', call('/api/claims?order_id=' + orderId, { token: C.token }).then(r => ({ ...r, ok: r.ok && JSON.stringify(r.data).includes(orderId || 'zz') })))
await expectDenied('C spotlight on A listing', call('/api/spotlight/use', { method: 'POST', token: C.token, json: { lot_id: lot2 } }))
await expectDenied('C spotlight buy on A listing', call('/api/spotlight/buy', { method: 'POST', token: C.token, json: { lot_id: lot2 } }))
const sp = await call('/api/spotlight?user_id=' + A.id, { token: C.token })
out.push({ label: 'C spotlight shows only own', ok: !JSON.stringify(sp.data).includes(A.id), status: sp.status })
await expectDenied('C payouts of A', call('/api/payouts?user_id=' + A.id, { token: C.token }).then(r => ({ ...r, ok: r.ok && JSON.stringify(r.data).includes(A.id) })))
await expectDenied('C sessions delete of B (guess)', call('/api/sessions/' + B.id, { method: 'DELETE', token: C.token }))
// Admin routes: member and anonymous
for (const p of readFileSync('/tmp/admin_paths.txt', 'utf8').trim().split('\n')) {
  await expectDenied('member GET ' + p, call(p, { token: C.token }))
  await expectDenied('member POST ' + p, call(p, { method: 'POST', token: C.token, json: {} }))
  await expectDenied('anon GET ' + p, call(p, {}))
}
for (const p of ['/api/admin/users/' + A.id + '/trust', '/api/admin/orders/' + orderId, '/api/admin/sales-tax/ok-report', '/api/admin/analytics', '/api/admin/traffic?range=7d', '/api/admin/health']) await expectDenied('member GET ' + p, call(p, { token: C.token }))
const bad = out.filter(o => !o.ok)
console.log(JSON.stringify({ total: out.length, failures: bad }, null, 1))
import('node:fs').then(fs => fs.writeFileSync('/workspace/lot-ly-notes/sec-sweep/idor-' + Date.now() + '.json', JSON.stringify(out, null, 1)))
