// Live check of the INFORM Act pieces and DMCA flow with seeded QA members (qa-e2e-*). No email is sent.
// Seller-side high-volume state is set directly in D1 for QA ids (real sales would take 200 orders), then removed again.
import { execFileSync } from 'node:child_process'
import { seedUser, createLot, call, admin } from './lib/api.mjs'
import { API } from './lib/config.mjs'
const res = []
const ok = (label, cond, extra = '') => res.push({ label, pass: !!cond, extra: String(extra).slice(0, 140) })
const d1 = (sql) => execFileSync('npx', ['wrangler', 'd1', 'execute', 'lot-ly-db', '--remote', '--command', sql], { cwd: new URL('../api/', import.meta.url).pathname, env: process.env, stdio: 'pipe' }).toString()
const S = await seedUser('inform-seller'), B = await seedUser('inform-buyer'), B2 = await seedUser('inform-buyer2')
const L1 = await createLot(S), L2 = await createLot(S)
const noticeIds = []
try {
  let r = await call('/api/inform/me', { token: S.token }); ok('normal seller is not high-volume', r.status === 200 && r.data.high_volume === false)
  r = await call('/api/lots/' + L1); ok('listing has no inform block for a normal seller', r.status === 200 && !r.data.lot.inform)
  r = await call('/api/inform/me'); ok('inform/me needs sign-in', r.status === 401)
  r = await admin('/api/admin/inform'); ok('admin high-volume list', r.status === 200 && r.data.enforced === false && Array.isArray(r.data.items) && r.data.telephone_line === 'missing', JSON.stringify(r.data).slice(0, 100))
  r = await call('/api/admin/inform', { token: B.token }); ok('admin list refused for members', r.status === 403)
  // Report this seller
  r = await call('/api/inform/report-seller', { method: 'POST', token: B.token, json: { lot_id: L1, note: 'Looks like a fake brand' } }); ok('report from a listing', r.status === 201, r.status)
  r = await call('/api/inform/report-seller', { method: 'POST', token: B.token, json: { lot_id: L1, note: 'again please' } }); ok('duplicate report refused', r.status === 409)
  r = await call('/api/inform/report-seller', { method: 'POST', token: B2.token, json: { seller_id: S.id, note: 'Suspicious messages' } }); ok('report from a profile', r.status === 201, r.status)
  r = await call('/api/inform/report-seller', { method: 'POST', token: S.token, json: { seller_id: S.id, note: 'myself' } }); ok('cannot report yourself', r.status === 400)
  r = await call('/api/inform/report-seller', { method: 'POST', json: { seller_id: S.id, note: 'anon' } }); ok('report needs sign-in', r.status === 401)
  r = await admin('/api/admin/review'); const q = (r.data.items || []).filter((i) => i.listing && (i.listing.id === L1 || i.listing.id === L2) && i.signal === 'suspicious_seller')
  ok('reports land in Listing review queue', q.length >= 1, JSON.stringify((r.data.items || []).length))
  for (const it of q) await admin('/api/admin/review/' + it.flag_id + '/approve', { method: 'POST', json: { reason: 'qa' } })
  // High-volume presentation (state written for the QA seller only)
  const now = Math.floor(Date.now() / 1000)
  d1(`INSERT INTO inform_sellers (user_id, qualified_at, first_seen_at, hv_sales, hv_cents, disclosure_required, disc_name, disc_city, disc_state, disc_country, disc_no_business_address, disc_no_business_phone, disc_provided_at, created_at, updated_at) VALUES ('${S.id}', ${now}, ${now}, 210, 2100000, 1, 'Sam QA Seller', 'Tulsa', 'OK', 'US', 1, 1, ${now}, ${now}, ${now})`)
  r = await call('/api/lots/' + L1 + '?fresh=1'); const inf = r.data.lot && r.data.lot.inform
  ok('high-volume listing shows report options', inf && inf.high_volume && inf.report.electronic === true && inf.report.phone === null, JSON.stringify(inf).slice(0, 120))
  ok('$20,000 seller: home address hidden, country and state only', inf && inf.disclosure && inf.disclosure.address.state === 'OK' && !inf.disclosure.address.line1 && inf.disclosure.notes.length >= 1)
  r = await call('/api/inform/me', { token: S.token }); ok('seller sees pending status while Stripe is off', r.data.high_volume && r.data.status === 'pending' && r.data.bank === 'pending_stripe' && r.data.enforced === false, JSON.stringify(r.data).slice(0, 140))
  r = await call('/api/inform/info', { method: 'POST', token: S.token, json: { name: 'Sam', phone: '1' } }); ok('contact form validates', r.status === 400)
  r = await call('/api/inform/info', { method: 'POST', token: S.token, json: { name: 'Sam Seller', phone: '(918) 555-0123' } }); ok('contact saved', r.status === 200 && r.data.contact.phone === '(918) 555-0123' && r.data.bank === 'pending_stripe')
  r = await call('/api/inform/disclosure', { method: 'POST', token: S.token, json: { name: 'Sam QA', city: 'Tulsa', state: 'OK', no_business_address: true, no_business_phone: true } }); ok('disclosure saved', r.status === 200 && r.data.disclosure && r.data.disclosure.no_business_address)
  r = await call('/api/inform/disclosure', { method: 'POST', token: B.token, json: { name: 'Pat', city: 'Tulsa', state: 'OK' } }); ok('disclosure refused for a normal member', r.status === 404)
  // Suspension blocks new listings only (written directly; enforcement itself is unit tested)
  d1(`UPDATE inform_sellers SET suspended_at = ${now}, suspend_reason = 'qa' WHERE user_id = '${S.id}'`)
  r = await call('/api/lots', { method: 'POST', token: S.token, json: { title: 'blocked', description: 'x', category: 'home', condition: 'good', listing_type: 'fixed', starting_bid: 2500 } }); ok('paused seller cannot start new listings', r.status === 403 && r.data.inform_suspended === true, r.status)
  r = await call('/api/inform/me', { token: S.token }); ok('seller view says paused', r.data.status === 'suspended')
  r = await admin('/api/admin/inform/' + S.id + '/restore', { method: 'POST', json: {} }); ok('admin can restore selling', r.status === 200)
  d1(`DELETE FROM inform_sellers WHERE user_id = '${S.id}'; DELETE FROM inform_events WHERE user_id = '${S.id}'`)
  // DMCA
  const good = { claimant_name: 'Pat QA Rights', claimant_address: '5 Elm St, Tulsa OK 74101', claimant_email: 'pat@example.com', work: 'My photograph of a red bicycle (QA test notice)', material: 'https://lot-ly.com/item/' + L1, good_faith: true, accurate_authorized: true, signature: 'Pat QA Rights' }
  r = await call('/api/dmca/notice', { method: 'POST', json: { ...good, signature: '' } }); ok('incomplete notice refused', r.status === 400)
  const raw = await fetch(API + '/api/dmca/notice', { method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36', Origin: 'https://lot-ly.com' }, body: JSON.stringify(good) })
  const rawBody = await raw.json().catch(() => ({})); ok('public form without a bot check is refused (Turnstile)', raw.status === 400 && rawBody.turnstile === true || raw.status === 429, raw.status + ' ' + JSON.stringify(rawBody).slice(0, 80))
  r = await call('/api/dmca/notice', { method: 'POST', json: good }); ok('public notice stored (QA key skips Turnstile)', r.status === 201 && r.data.listings_found === 1, r.status + JSON.stringify(r.data).slice(0, 100))
  r = await call('/api/admin/dmca', { token: B.token }); ok('queue refused for members', r.status === 403)
  r = await admin('/api/admin/dmca'); const n = (r.data.notices || []).find((x) => x.items.some((i) => i.lot_id === L1)); if (n) noticeIds.push(n.id)
  ok('admin queue shows it with agent pending', !!n && n.source === 'public' && r.data.agent.status === 'pending registration', n && n.status)
  const item = n.items[0]
  r = await call('/api/lots/' + L1 + '?fresh=1'); ok('listing live before removal', r.data.lot && r.data.lot.status === 'active')
  r = await admin('/api/admin/dmca/items/' + item.id + '/remove', { method: 'POST', json: { note: 'qa' } }); ok('admin removes listing, strike 1', r.status === 200 && r.data.strikes === 1 && r.data.action === 'warn', JSON.stringify(r.data))
  r = await call('/api/lots/' + L1 + '?fresh=1', { token: B.token }); ok('removed listing is hidden from buyers', r.data.removed === true || (r.data.lot && r.data.lot.status !== 'active'), JSON.stringify(r.data).slice(0, 80))
  r = await call('/api/dmca/mine', { token: S.token }); ok('seller sees the notice and one strike', r.data.strikes === 1 && r.data.items.length === 1 && r.data.items[0].status === 'removed')
  r = await call('/api/notifications', { token: S.token }); const list = r.data.notifications || r.data.items || []; ok('seller was told in-app', JSON.stringify(list).includes('copyright'), list.length)
  r = await call('/api/dmca/counter', { method: 'POST', token: B.token, json: { item_id: item.id } }); ok('only the seller can counter', r.status === 404)
  r = await call('/api/dmca/counter', { method: 'POST', token: S.token, json: { item_id: item.id, name: 'Sam', address: '1 Main', phone: '9185550123', mistake: false, consent: true, signature: 'Sam' } }); ok('counter-notice needs the perjury statement', r.status === 400)
  r = await call('/api/dmca/counter', { method: 'POST', token: S.token, json: { item_id: item.id, name: 'Sam Seller', address: '1 Main St, Tulsa OK', phone: '9185550123', mistake: true, consent: true, signature: 'Sam Seller' } }); ok('counter-notice stored with 10-14 business day window', r.status === 201 && r.data.restore_by > r.data.restore_after, JSON.stringify(r.data))
  r = await call('/api/dmca/counter', { method: 'POST', token: S.token, json: { item_id: item.id, name: 'Sam Seller', address: '1 Main St, Tulsa OK', phone: '9185550123', mistake: true, consent: true, signature: 'Sam Seller' } }); ok('second counter-notice refused', r.status === 409)
  r = await admin('/api/admin/dmca?status=counter'); const cn = (r.data.notices || []).flatMap((x) => x.items).find((i) => i.id === item.id && i.counter)
  ok('admin sees the counter-notice', !!cn, '')
  r = await admin('/api/admin/dmca/counters/' + cn.counter.id + '/forward', { method: 'POST', json: {} }); ok('admin marks it forwarded', r.status === 200)
  r = await admin('/api/admin/dmca/counters/' + cn.counter.id + '/restore', { method: 'POST', json: {} }); ok('too early to restore (10 business days)', r.status === 409, r.status)
  r = await admin('/api/admin/dmca/notices/' + n.id + '/withdraw', { method: 'POST', json: { note: 'qa withdrawn' } }); ok('withdrawn notice puts the listing back', r.status === 200)
  r = await call('/api/lots/' + L1 + '?fresh=1'); ok('listing back and strike removed', r.data.lot && r.data.lot.status === 'active')
  r = await call('/api/dmca/mine', { token: S.token }); ok('strike reversed', r.data.strikes === 0, r.data.strikes)
} finally {
  try { for (const id of noticeIds) d1(`DELETE FROM dmca_counters WHERE notice_id = '${id}'; DELETE FROM dmca_strikes WHERE notice_id = '${id}'; DELETE FROM dmca_items WHERE notice_id = '${id}'; DELETE FROM dmca_notices WHERE id = '${id}'`) } catch (e) { console.log('cleanup note', String(e).slice(0, 80)) }
  try { d1(`DELETE FROM inform_sellers WHERE user_id = '${S.id}'; DELETE FROM inform_events WHERE user_id = '${S.id}'`) } catch {}
}
for (const x of res) console.log((x.pass ? 'PASS' : 'FAIL') + '  ' + x.label + (x.pass ? '' : '  -> ' + x.extra))
const bad = res.filter((x) => !x.pass).length
console.log(`${res.length - bad}/${res.length} passed`)
process.exit(bad ? 1 : 0)
