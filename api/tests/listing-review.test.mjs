import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { makeD1 } from './helpers/d1-shim.mjs'
import { reviewNewListing, applyReviewAction, isRepeatOffender, logGuardBlock, afterListingReport, listReviewQueue } from '../src/listing-review.js'

const NOW = 1_800_000_000
const mem = () => {
  const raw = new DatabaseSync(':memory:')
  raw.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT, username TEXT, email TEXT, created_at INTEGER, suspended_at INTEGER, suspend_reason TEXT, suspended_by TEXT, is_admin INTEGER DEFAULT 0, is_demo INTEGER DEFAULT 0, seller_limits_lifted INTEGER DEFAULT 0);
    CREATE TABLE lots (id TEXT PRIMARY KEY, seller_id TEXT, title TEXT, description TEXT, brand TEXT, category TEXT, status TEXT, listing_type TEXT, starting_bid INTEGER, current_bid INTEGER, buy_now_cents INTEGER, reserve_price INTEGER, image_keys TEXT, ends_at INTEGER, created_at INTEGER);
    CREATE TABLE orders (id TEXT PRIMARY KEY, seller_id TEXT, buyer_id TEXT, status TEXT);
    CREATE TABLE claims (id TEXT PRIMARY KEY, order_id TEXT, status TEXT);
    CREATE TABLE reports (id TEXT PRIMARY KEY, reporter_id TEXT, subject_type TEXT, subject_id TEXT, reason TEXT, note TEXT, status TEXT, admin_note TEXT, reviewed_by TEXT, reviewed_at INTEGER, created_at INTEGER);
    CREATE TABLE messages (id TEXT PRIMARY KEY, from_user TEXT, to_user TEXT, lot_id TEXT, body TEXT, kind TEXT, created_at INTEGER);
    CREATE TABLE notifications (id TEXT PRIMARY KEY, user_id TEXT, type TEXT, title TEXT, body TEXT, link TEXT, entity_type TEXT, entity_id TEXT, event_key TEXT UNIQUE, created_at INTEGER, read_at INTEGER);
  `)
  raw.exec(readFileSync(new URL('../migrations/0031_trust_safety.sql', import.meta.url), 'utf8'))
  raw.exec(readFileSync(new URL('../migrations/0067_listing_review.sql', import.meta.url), 'utf8').replace(/ALTER TABLE lots ADD COLUMN/g, 'ALTER TABLE lots ADD COLUMN'))
  return { raw, env: { DB: makeD1(raw) } }
}
let n = 0
const seller = (raw, id, extra = {}) => raw.prepare('INSERT INTO users (id, name, created_at) VALUES (?, ?, ?)').run(id, id, extra.created ?? NOW - 86400)
const lot = (raw, sellerId, title, cents, extra = {}) => {
  const id = 'l' + ++n
  raw.prepare("INSERT INTO lots (id, seller_id, title, description, brand, category, status, listing_type, starting_bid, current_bid, ends_at, created_at) VALUES (?, ?, ?, ?, ?, 'general', ?, 'fixed', ?, ?, ?, ?)")
    .run(id, sellerId, title, extra.description || 'Good shape', extra.brand || '', extra.status || 'active', cents, cents, NOW + 90 * 86400, NOW - n)
  return raw.prepare('SELECT * FROM lots WHERE id = ?').get(id)
}
const flags = (raw) => raw.prepare('SELECT * FROM moderation_flags').all()

test('a cheap designer listing is flagged for review and stays live', async () => {
  const { raw, env } = mem(); seller(raw, 's1')
  const l = lot(raw, 's1', 'Louis Vuitton Neverfull MM', 4500)
  await reviewNewListing(env, NOW, l, null, 's1')
  const f = flags(raw)
  assert.equal(f.length, 1); assert.equal(f[0].signal, 'counterfeit_risk'); assert.match(f[0].note, /Louis Vuitton/)
  assert.equal(raw.prepare('SELECT status FROM lots WHERE id = ?').get(l.id).status, 'active')
})

test('an honest listing is not flagged, and drafts are skipped', async () => {
  const { raw, env } = mem(); seller(raw, 's1')
  await reviewNewListing(env, NOW, lot(raw, 's1', 'Vintage oak desk lamp', 4500), null, 's1')
  await reviewNewListing(env, NOW, lot(raw, 's1', 'Louis Vuitton Neverfull', 4500, { status: 'draft' }), null, 's1')
  await reviewNewListing(env, NOW, lot(raw, 's1', 'Gucci belt', 40000), null, 's1')
  assert.equal(flags(raw).length, 0)
})

test('a new seller with three designer listings is flagged on the third', async () => {
  const { raw, env } = mem(); seller(raw, 's1')
  for (const t of ['Gucci belt', 'Prada nylon bag']) { const l = lot(raw, 's1', t, 90000); await reviewNewListing(env, NOW, l, null, 's1') }
  assert.equal(flags(raw).length, 0)
  const third = lot(raw, 's1', 'Fendi baguette', 90000)
  await reviewNewListing(env, NOW, third, null, 's1')
  const f = flags(raw); assert.equal(f.length, 1); assert.match(f[0].note, /3 designer-brand listings/)
})

test('repeat offenders are held automatically; approve puts the listing back with its time intact', async () => {
  const { raw, env } = mem(); seller(raw, 's1')
  for (let i = 0; i < 2; i++) raw.prepare("UPDATE lots SET review_state = 'removed', review_at = ? WHERE id = ?").run(NOW - 86400, lot(raw, 's1', 'Old thing ' + i, 1000).id)
  assert.equal(await isRepeatOffender(env, 's1', NOW), true)
  const l = lot(raw, 's1', 'Handmade scarf', 2500)
  await reviewNewListing(env, NOW, l, null, 's1')
  assert.equal(l.status, 'hidden'); assert.equal(l.review_state, 'held')
  const row = raw.prepare('SELECT * FROM lots WHERE id = ?').get(l.id)
  assert.equal(row.status, 'hidden'); assert.equal(row.review_prev_status, 'active')
  const note = raw.prepare("SELECT * FROM notifications WHERE user_id = 's1' AND type = 'safety_warning'").get()
  assert.match(note.title, /reviewed/)
  const flag = flags(raw)[0]
  const res = await applyReviewAction(env, NOW + 3600, { flagId: flag.id, action: 'approve', adminId: 'admin' })
  assert.equal(res.ok, true)
  const back = raw.prepare('SELECT * FROM lots WHERE id = ?').get(l.id)
  assert.equal(back.status, 'active'); assert.equal(back.review_state, null); assert.equal(back.ends_at, l.ends_at + 3600)
  assert.equal(raw.prepare('SELECT status FROM moderation_flags WHERE id = ?').get(flag.id).status, 'approved')
})

test('three blocked publishes in a week make a repeat offender', async () => {
  const { raw, env } = mem(); seller(raw, 's1')
  for (let i = 0; i < 2; i++) await logGuardBlock(env, NOW - i * 100, 's1', { category: 'weapons', rule: 'firearms' })
  assert.equal(await isRepeatOffender(env, 's1', NOW), false)
  await logGuardBlock(env, NOW, 's1', { category: 'weapons', rule: 'firearms' })
  assert.equal(await isRepeatOffender(env, 's1', NOW), true)
  assert.equal(await isRepeatOffender(env, 's1', NOW + 8 * 86400), false)
})

test('remove needs a reason, hides the listing, closes the flag and tells the seller why', async () => {
  const { raw, env } = mem(); seller(raw, 's1')
  const l = lot(raw, 's1', 'Chanel flap bag', 5000)
  await reviewNewListing(env, NOW, l, null, 's1')
  const flag = flags(raw)[0]
  assert.equal((await applyReviewAction(env, NOW, { flagId: flag.id, action: 'remove', adminId: 'a', reason: '' })).status, 400)
  const res = await applyReviewAction(env, NOW, { flagId: flag.id, action: 'remove', adminId: 'a', reason: 'This looks like a replica.' })
  assert.equal(res.ok, true)
  const row = raw.prepare('SELECT * FROM lots WHERE id = ?').get(l.id)
  assert.equal(row.status, 'hidden'); assert.equal(row.review_state, 'removed'); assert.equal(row.review_reason, 'This looks like a replica.')
  const note = raw.prepare("SELECT * FROM notifications WHERE user_id = 's1' AND title LIKE 'We removed%'").get()
  assert.match(note.body, /replica/); assert.equal(note.link, '/help/account-safety/prohibited-items')
  assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM moderation_audit').get().n, 1)
})

test('ban suspends the seller and takes every live listing down', async () => {
  const { raw, env } = mem(); seller(raw, 's1')
  const a = lot(raw, 's1', 'Rolex Submariner', 90000); const b = lot(raw, 's1', 'Yeezy 350', 2000); lot(raw, 's1', 'Sold thing', 100, { status: 'sold' })
  await reviewNewListing(env, NOW, b, null, 's1'); await reviewNewListing(env, NOW, a, null, 's1')
  const flag = flags(raw)[0]
  const res = await applyReviewAction(env, NOW, { flagId: flag.id, action: 'ban', adminId: 'a', reason: 'Selling counterfeits' })
  assert.equal(res.listings_removed, 2)
  assert.ok(raw.prepare("SELECT suspended_at FROM users WHERE id = 's1'").get().suspended_at)
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM lots WHERE seller_id = 's1' AND status = 'hidden'").get().n, 2)
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM lots WHERE seller_id = 's1' AND status = 'sold'").get().n, 1)
  assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM moderation_flags WHERE status = 'open'").get().n, 0)
  raw.prepare("INSERT INTO users (id, name, is_admin, created_at) VALUES ('adm', 'adm', 1, 1)").run()
  const l2 = lot(raw, 'adm', 'Prada bag', 1000); await reviewNewListing(env, NOW, l2, null, 'adm')
  const f2 = flags(raw).find((f) => f.subject_id === l2.id)
  assert.equal((await applyReviewAction(env, NOW, { flagId: f2.id, action: 'ban', adminId: 'a', reason: 'no' + 'pe' })).status, 403)
})

test('three different reporters hold a listing; reports of a repeat offender hold at once', async () => {
  const { raw, env } = mem(); seller(raw, 's1')
  const l = lot(raw, 's1', 'Mystery box', 2000)
  for (const r of ['r1', 'r2']) { raw.prepare("INSERT INTO reports (id, reporter_id, subject_type, subject_id, reason, status, created_at) VALUES (?, ?, 'listing', ?, 'scam', 'open', ?)").run('rep' + r, r, l.id, NOW) }
  assert.equal(await afterListingReport(env, NOW, l.id), false)
  raw.prepare("INSERT INTO reports (id, reporter_id, subject_type, subject_id, reason, status, created_at) VALUES ('rep3', 'r3', 'listing', ?, 'scam', 'open', ?)").run(l.id, NOW)
  assert.equal(await afterListingReport(env, NOW, l.id), true)
  assert.equal(raw.prepare('SELECT status FROM lots WHERE id = ?').get(l.id).status, 'hidden')
})

test('the queue lists flagged and reported listings with the reason and seller context', async () => {
  const { raw, env } = mem(); seller(raw, 's1', { created: NOW - 3 * 86400 })
  const l = lot(raw, 's1', 'Gucci Marmont', 3000)
  await reviewNewListing(env, NOW, l, null, 's1')
  raw.prepare("INSERT INTO moderation_flags (id, kind, status, subject_type, subject_id, user_id, signal, note, source, created_at) VALUES ('rf', 'report', 'open', 'lot', ?, 's1', 'report', 'scam: looks fake', 'report', ?)").run(l.id, NOW)
  const items = await listReviewQueue(env, { status: 'open', now: NOW })
  assert.equal(items.length, 2)
  const auto = items.find((i) => i.source === 'auto'); const rep = items.find((i) => i.source === 'report')
  assert.match(auto.reasons[0], /Gucci/); assert.equal(rep.reasons[0], 'scam: looks fake')
  assert.equal(auto.seller.age_days, 3); assert.equal(auto.listing.title, 'Gucci Marmont')
})
