import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { makeD1 } from './helpers/d1-shim.mjs'
import {
  parseRange, startOfUtcDay, dayKey, normalizeQuery, toCsv, parseDay,
  logEvent, computeOverview, rollupDay,
  EVENT_VIEW, EVENT_CHECKOUT, EVENT_SEARCH_ZERO,
} from '../src/analytics.js'

const here = dirname(fileURLToPath(import.meta.url))

const SCHEMA = `
CREATE TABLE users (
  id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT, username TEXT,
  is_admin INTEGER NOT NULL DEFAULT 0, is_demo INTEGER NOT NULL DEFAULT 0, created_at INTEGER
);
CREATE TABLE lots (
  id TEXT PRIMARY KEY, seller_id TEXT NOT NULL, title TEXT, category TEXT,
  listing_type TEXT DEFAULT 'fixed', status TEXT, views INTEGER DEFAULT 0,
  created_at INTEGER, ends_at INTEGER, closed_reason TEXT, starting_bid INTEGER, current_bid INTEGER
);
CREATE TABLE orders (
  id TEXT PRIMARY KEY, lot_id TEXT NOT NULL, buyer_id TEXT NOT NULL, seller_id TEXT NOT NULL,
  amount INTEGER NOT NULL, fee INTEGER NOT NULL, total INTEGER, source TEXT, status TEXT,
  created_at INTEGER, confirmed_at INTEGER, item_count INTEGER NOT NULL DEFAULT 1, refunded_at INTEGER
);
CREATE TABLE offers (
  id TEXT PRIMARY KEY, lot_id TEXT NOT NULL, buyer_id TEXT NOT NULL, amount INTEGER,
  status TEXT, created_at INTEGER, chain_id TEXT, round INTEGER NOT NULL DEFAULT 1, from_role TEXT DEFAULT 'buyer'
);
CREATE TABLE favorites (user_id TEXT NOT NULL, lot_id TEXT NOT NULL, created_at INTEGER, PRIMARY KEY (user_id, lot_id));
CREATE TABLE claims (id TEXT PRIMARY KEY, order_id TEXT, buyer_id TEXT, seller_id TEXT, status TEXT, created_at INTEGER);
CREATE TABLE returns (id TEXT PRIMARY KEY, order_id TEXT, buyer_id TEXT, seller_id TEXT, status TEXT, requested_at INTEGER);
CREATE TABLE support_tickets (id TEXT PRIMARY KEY, user_id TEXT, status TEXT, created_at INTEGER, updated_at INTEGER);
CREATE TABLE moderation_flags (id TEXT PRIMARY KEY, status TEXT, created_at INTEGER);
CREATE TABLE app_cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER NOT NULL);
`
const MIGRATION = readFileSync(join(here, '../migrations/0033_owner_analytics.sql'), 'utf8')

const NOW = Date.UTC(2026, 11, 5, 12, 0, 0) / 1000
const day = (y, m, d, h = 12) => Date.UTC(y, m - 1, d, h, 0, 0) / 1000
const fee = (amt) => Math.round(amt * 0.05) + 70

function fresh() {
  const raw = new DatabaseSync(':memory:')
  raw.exec(SCHEMA)
  raw.exec(MIGRATION)
  const DB = makeD1(raw)
  return { raw, env: { DB } }
}

function seed(raw) {
  const ins = (sql, ...a) => raw.prepare(sql).run(...a)
  ins("INSERT INTO users (id,email,name,username,is_demo,created_at) VALUES (?,?,?,?,?,?)",
    'S', 'priya@example.com', 'Priya', 'priya', 0, day(2026, 10, 1))
  ins("INSERT INTO users (id,email,name,username,is_demo,created_at) VALUES (?,?,?,?,?,?)",
    'B', 'buyer@example.com', 'Bea', 'bea', 0, day(2026, 12, 2))
  ins("INSERT INTO users (id,email,name,username,is_demo,created_at) VALUES (?,?,?,?,?,?)",
    'D', 'mira@lot-ly.com', 'Mira', 'mira', 1, day(2026, 12, 3))
  ins("INSERT INTO users (id,email,name,username,is_demo,created_at) VALUES (?,?,?,?,?,?)",
    'Q', 'qa-bot@lot-ly.test', 'QA Bot', 'qabot', 0, day(2026, 12, 3))
  ins("INSERT INTO users (id,email,name,username,is_demo,created_at) VALUES (?,?,?,?,?,?)",
    'B2', 'buyer2@example.com', 'Ben', 'ben', 0, day(2026, 9, 1))

  const lot = (id, seller, title, cat, type, status, views, created, ends) =>
    ins("INSERT INTO lots (id,seller_id,title,category,listing_type,status,views,created_at,ends_at) VALUES (?,?,?,?,?,?,?,?,?)",
      id, seller, title, cat, type, status, views, created, ends)
  lot('L1', 'S', 'Wool coat', 'clothing', 'fixed', 'active', 99, day(2026, 12, 1), null)
  lot('L2', 'S', 'Oak table', 'home', 'fixed', 'sold', 20, day(2026, 10, 15), null)
  lot('A1', 'S', 'Vintage lamp', 'home', 'auction', 'sold', 5, day(2026, 11, 20), day(2026, 12, 3))
  lot('A2', 'S', 'Old radio', 'electronics', 'auction', 'ended', 2, day(2026, 11, 20), day(2026, 12, 4))
  lot('A3', 'S', 'Open auction', 'home', 'auction', 'active', 1, day(2026, 12, 2), day(2026, 12, 20))
  lot('seed-yoga-mat', 'D', 'Yoga mat', 'sports', 'fixed', 'active', 500, day(2026, 12, 1), null)
  lot('LQ', 'Q', 'QA listing', 'clothing', 'fixed', 'active', 10, day(2026, 12, 1), null)
  lot('LD', 'D', 'Demo vase', 'home', 'fixed', 'sold', 8, day(2026, 12, 1), null)

  const order = (id, lotId, buyer, seller, amount, status, created, confirmed, items) =>
    ins("INSERT INTO orders (id,lot_id,buyer_id,seller_id,amount,fee,total,source,status,created_at,confirmed_at,item_count) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
      id, lotId, buyer, seller, amount, fee(amount), amount + fee(amount), 'purchase', status, created, confirmed, items)
  order('O1', 'L1', 'B', 'S', 10000, 'confirmed', day(2026, 12, 3), day(2026, 12, 4), 1)
  order('O2', 'L2', 'B2', 'S', 20000, 'confirmed', day(2026, 12, 3), day(2026, 12, 3), 3)
  order('O3', 'A3', 'B', 'S', 5000, 'pending', day(2026, 12, 4), null, 1)
  order('O4', 'LD', 'B', 'D', 8000, 'confirmed', day(2026, 12, 3), day(2026, 12, 3), 1)
  order('O5', 'LQ', 'B', 'Q', 4000, 'confirmed', day(2026, 12, 3), day(2026, 12, 3), 1)
  order('O0', 'L2', 'B2', 'S', 6000, 'confirmed', day(2026, 11, 25), day(2026, 11, 25), 1)

  const offer = (id, lotId, buyer, amount, status, created, chain, round = 1, role = 'buyer') =>
    ins("INSERT INTO offers (id,lot_id,buyer_id,amount,status,created_at,chain_id,round,from_role) VALUES (?,?,?,?,?,?,?,?,?)",
      id, lotId, buyer, amount, status, created, chain, round, role)
  offer('F1', 'L1', 'B', 9000, 'accepted', day(2026, 12, 3), 'C1')
  offer('F2', 'L1', 'B2', 8000, 'declined', day(2026, 12, 3), 'C2')
  offer('F3', 'L2', 'B', 18000, 'accepted', day(2026, 12, 4), 'C3')
  offer('F4', 'A3', 'B2', 4000, 'pending', day(2026, 12, 4), 'C4')
  offer('F3c', 'L2', 'B', 19000, 'pending', day(2026, 12, 4), 'C3', 2, 'seller')
  offer('FD', 'LD', 'B', 7000, 'accepted', day(2026, 12, 3), 'CD')

  ins("INSERT INTO favorites (user_id,lot_id,created_at) VALUES (?,?,?)", 'B', 'L1', day(2026, 12, 3))
  ins("INSERT INTO favorites (user_id,lot_id,created_at) VALUES (?,?,?)", 'B2', 'L1', day(2026, 12, 3))
  ins("INSERT INTO favorites (user_id,lot_id,created_at) VALUES (?,?,?)", 'B', 'L2', day(2026, 12, 4))
  ins("INSERT INTO favorites (user_id,lot_id,created_at) VALUES (?,?,?)", 'B', 'seed-yoga-mat', day(2026, 12, 3))

  ins("INSERT INTO claims (id,order_id,buyer_id,seller_id,status,created_at) VALUES (?,?,?,?,?,?)",
    'CL1', 'O1', 'B', 'S', 'open', day(2026, 12, 4))
  ins("INSERT INTO claims (id,order_id,buyer_id,seller_id,status,created_at) VALUES (?,?,?,?,?,?)",
    'CLD', 'O4', 'B', 'D', 'open', day(2026, 12, 4))
  ins("INSERT INTO returns (id,order_id,buyer_id,seller_id,status,requested_at) VALUES (?,?,?,?,?,?)",
    'R1', 'O2', 'B2', 'S', 'requested', day(2026, 12, 4))

  ins("INSERT INTO support_tickets (id,user_id,status,created_at,updated_at) VALUES (?,?,?,?,?)",
    'T1', 'B', 'open', day(2026, 12, 4), day(2026, 12, 4))
  ins("INSERT INTO support_tickets (id,user_id,status,created_at,updated_at) VALUES (?,?,?,?,?)",
    'T2', 'B2', 'awaiting_staff', day(2026, 12, 4), day(2026, 12, 4))
  ins("INSERT INTO support_tickets (id,user_id,status,created_at,updated_at) VALUES (?,?,?,?,?)",
    'T3', 'B', 'resolved', day(2026, 12, 4), day(2026, 12, 4))
  ins("INSERT INTO support_tickets (id,user_id,status,created_at,updated_at) VALUES (?,?,?,?,?)",
    'TQ', 'Q', 'open', day(2026, 12, 4), day(2026, 12, 4))

  ins("INSERT INTO moderation_flags (id,status,created_at) VALUES (?,?,?)", 'M1', 'open', day(2026, 12, 4))
  ins("INSERT INTO moderation_flags (id,status,created_at) VALUES (?,?,?)", 'M2', 'open', day(2026, 12, 4))
  ins("INSERT INTO moderation_flags (id,status,created_at) VALUES (?,?,?)", 'M3', 'closed', day(2026, 12, 4))
}

async function seedEvents(env) {
  const at = (y, m, d) => day(y, m, d)
  for (let i = 0; i < 10; i++) await logEvent(env, { name: EVENT_VIEW, lotId: 'L1', at: at(2026, 12, 3) })
  await logEvent(env, { name: EVENT_VIEW, lotId: 'seed-yoga-mat', at: at(2026, 12, 3) })
  await logEvent(env, { name: EVENT_VIEW, lotId: 'LQ', at: at(2026, 12, 3) })
  for (const id of ['O1', 'O2', 'O3']) await logEvent(env, { name: EVENT_CHECKOUT, lotId: id === 'O2' ? 'L2' : (id === 'O3' ? 'A3' : 'L1'), at: at(2026, 12, 3) })
  for (let i = 0; i < 3; i++) await logEvent(env, { name: EVENT_SEARCH_ZERO, query: 'Purple Widget', at: at(2026, 12, 4) })
  await logEvent(env, { name: EVENT_SEARCH_ZERO, query: 'zzzz-nope', at: at(2026, 12, 4) })
}

// Hand-computed for the 7-day window 2026-11-29 through 2026-12-05 (UTC), demo/qa/seed excluded:
// Confirmed GMV = O1 10000 + O2 20000 = 30000 (O4 demo and O5 qa dropped; O0 is previous period)
// Fee revenue = fee(10000)+fee(20000) = 570 + 1070 = 1640
// Orders (placed, by created_at) = O1, O2, O3 = 3; booked GMV = 35000; AOV = round(35000/3) = 11667
// Previous orders = O0 only, booked GMV 6000, AOV 6000; previous confirmed GMV = 6000, fee = fee(6000)=370
// New users in range = B only (D demo, Q qa dropped) = 1
// Active listings now = L1, A3 (L2 sold, A1/A2 ended, seed/qa/demo dropped) = 2
// New listings in range (not draft/deleted) = L1 (Dec 1), A3 (Dec 2) = 2
// Offers made (round 1 buyer, real lots) = F1-F4 = 4; accepted chains C1,C3 = 2; 50%
// Auctions ended in range = A1 sold + A2 ended = 2, sell-through = 1/2 = 0.5
// Bundle share = O2 20000 / booked 35000
// Claim rate = 1 / 3; return rate = 1 / 3
// Open tickets = T1,T2 = 2 (T3 resolved, TQ qa)
// Moderation queue = M1,M2 = 2
// Funnel: 10 views (L1 only), 3 favorites, 4 offers, 3 checkouts, 3 orders, 2 confirmed
// Categories by confirmed GMV: home 20000 (O2), clothing 10000 (O1)
// Zero searches: purple widget 3, zzzz-nope 1

const EXPECTED = {
  gmv_confirmed: 30000,
  fee_revenue: fee(10000) + fee(20000),
  orders: 3,
  aov: Math.round((10000 + 20000 + 5000) / 3),
  new_users: 1,
  active_listings: 2,
  new_listings: 2,
  offers_made: 4,
  offers_accepted_pct: 0.5,
  auction_sell_through: 0.5,
  bundle_share: 20000 / 35000,
  claim_rate: 1 / 3,
  return_rate: 1 / 3,
  open_tickets: 2,
  moderation_queue: 2,
  prev_gmv: 6000,
  prev_fee: fee(6000),
  prev_orders: 1,
  views: 10,
  favorites: 3,
  checkouts: 3,
  confirmed: 2,
}

test('parseRange covers 7/30/90 and custom, and previous period is the same length', () => {
  const week = parseRange({ range: '7' }, NOW)
  assert.equal(week.days, 7)
  assert.equal(week.from, Date.UTC(2026, 10, 29) / 1000)
  assert.equal(week.to, Date.UTC(2026, 11, 6) / 1000)
  assert.equal(week.prev_to, week.from)
  assert.equal(week.prev_from, week.from - 7 * 86400)
  assert.equal(parseRange({ range: '30' }, NOW).days, 30)
  assert.equal(parseRange({ range: '90' }, NOW).days, 90)
  const custom = parseRange({ range: 'custom', from: '2026-11-01', to: '2026-11-15' }, NOW)
  assert.equal(custom.days, 15)
  assert.equal(custom.from, parseDay('2026-11-01'))
  assert.equal(custom.to, parseDay('2026-11-15') + 86400)
  assert.ok(parseRange({ range: 'custom', from: '2026-11-15', to: '2026-11-01' }, NOW).error)
  assert.equal(dayKey(NOW), '2026-12-05')
  assert.equal(startOfUtcDay(NOW), Date.UTC(2026, 11, 5) / 1000)
})

test('normalizeQuery and toCsv', () => {
  assert.equal(normalizeQuery('  Purple   Widget  '), 'purple widget')
  const csv = toCsv([{ category: 'home, decor', gmv: 20000, orders: 1 }], [
    { key: 'category', label: 'Category' }, { key: 'gmv', label: 'GMV (cents)' }, { key: 'orders', label: 'Orders' },
  ])
  assert.equal(csv, 'Category,GMV (cents),Orders\n"home, decor",20000,1\n')
})

test('overview KPIs match hand-computed fixture values and exclude demo, seed and qa-*', async () => {
  const { raw, env } = fresh()
  seed(raw)
  await seedEvents(env)
  const bounds = parseRange({ range: '7' }, NOW)
  const data = await computeOverview(env, { ...bounds, includeDemo: false })
  const k = data.kpis
  assert.equal(k.gmv_confirmed.value, EXPECTED.gmv_confirmed)
  assert.equal(k.gmv_confirmed.prev, EXPECTED.prev_gmv)
  assert.equal(k.gmv_confirmed.delta, EXPECTED.gmv_confirmed - EXPECTED.prev_gmv)
  assert.equal(k.fee_revenue.value, EXPECTED.fee_revenue)
  assert.equal(k.fee_revenue.prev, EXPECTED.prev_fee)
  assert.equal(k.orders.value, EXPECTED.orders)
  assert.equal(k.orders.prev, EXPECTED.prev_orders)
  assert.equal(k.aov.value, EXPECTED.aov)
  assert.equal(k.new_users.value, EXPECTED.new_users)
  assert.equal(k.active_listings.value, EXPECTED.active_listings)
  assert.equal(k.new_listings.value, EXPECTED.new_listings)
  assert.equal(k.offers_made.value, EXPECTED.offers_made)
  assert.equal(k.offers_accepted_pct.value, EXPECTED.offers_accepted_pct)
  assert.equal(k.auction_sell_through.value, EXPECTED.auction_sell_through)
  assert.equal(k.bundle_share.value, EXPECTED.bundle_share)
  assert.equal(k.claim_rate.value, EXPECTED.claim_rate)
  assert.equal(k.return_rate.value, EXPECTED.return_rate)
  assert.equal(k.open_tickets.value, EXPECTED.open_tickets)
  assert.equal(k.moderation_queue.value, EXPECTED.moderation_queue)

  const funnel = Object.fromEntries(data.funnel.map((s) => [s.key, s.value]))
  assert.equal(funnel.views, EXPECTED.views)
  assert.equal(funnel.favorites, EXPECTED.favorites)
  assert.equal(funnel.offers, EXPECTED.offers_made)
  assert.equal(funnel.checkout, EXPECTED.checkouts)
  assert.equal(funnel.orders, EXPECTED.orders)
  assert.equal(funnel.confirmed, EXPECTED.confirmed)

  assert.deepEqual(data.tables.categories.map((r) => [r.category, r.gmv, r.orders]), [
    ['home', 20000, 1],
    ['clothing', 10000, 1],
  ])
  assert.equal(data.tables.sellers.length, 1)
  assert.equal(data.tables.sellers[0].name, 'Priya')
  assert.equal(data.tables.sellers[0].gmv, 30000)
  assert.equal(data.tables.listings[0].id, 'L1')
  assert.equal(data.tables.listings[0].views, 10)
  assert.ok(!data.tables.listings.some((r) => r.id === 'seed-yoga-mat' || r.id === 'LQ'))
  assert.deepEqual(data.tables.zero_searches, [
    { query: 'purple widget', count: 3 },
    { query: 'zzzz-nope', count: 1 },
  ])

  const dec3 = data.daily.find((d) => d.day === '2026-12-03')
  const dec4 = data.daily.find((d) => d.day === '2026-12-04')
  assert.equal(dec3.gmv, 20000) // O2 confirmed Dec 3
  assert.equal(dec4.gmv, 10000) // O1 confirmed Dec 4
  assert.equal(dec3.orders, 2)  // O1, O2 created Dec 3
  assert.equal(dec4.orders, 1)  // O3 created Dec 4
  assert.equal(data.daily.find((d) => d.day === '2026-12-02').signups, 1)
  assert.equal(data.daily.find((d) => d.day === '2026-12-01').listings, 1) // L1 only
})

test('include_demo adds demo sellers and seed listings, but still drops qa-* accounts', async () => {
  const { raw, env } = fresh()
  seed(raw)
  await seedEvents(env)
  const bounds = parseRange({ range: '7' }, NOW)
  const data = await computeOverview(env, { ...bounds, includeDemo: true })
  // Demo order O4 (8000) and demo signup D are included; QA order O5 and QA user Q are not.
  assert.equal(data.kpis.gmv_confirmed.value, 30000 + 8000)
  assert.equal(data.kpis.orders.value, 3 + 1) // O4
  assert.equal(data.kpis.new_users.value, 1 + 1) // B + D
  assert.ok(data.tables.listings.some((r) => r.id === 'seed-yoga-mat'))
  assert.ok(!data.tables.listings.some((r) => r.id === 'LQ'))
  assert.ok(data.tables.sellers.some((s) => s.seller_id === 'D'))
  assert.ok(!data.tables.sellers.some((s) => s.seller_id === 'Q'))
})

test('rollupDay stores the same GMV and snapshot counts the overview uses', async () => {
  const { raw, env } = fresh()
  seed(raw)
  await seedEvents(env)
  const row = await rollupDay(env, day(2026, 12, 3), false)
  assert.equal(row.gmv_confirmed, 20000) // O2 confirmed on Dec 3
  assert.equal(row.orders, 2)            // O1 and O2 created on Dec 3
  assert.equal(row.active_listings, 2)
  assert.equal(row.open_tickets, 2)
  assert.equal(row.moderation_queue, 2)
})
