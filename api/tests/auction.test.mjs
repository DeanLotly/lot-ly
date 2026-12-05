import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  bidIncrement, minNextBid, maskBidderName, settleAuction, snipeExtension,
  publicizeLot, shapeBidHistory, placeProxyBid,
  SNIPE_WINDOW_SECS, SNIPE_EXTEND_SECS, SNIPE_CAP_SECS,
} from '../src/auction.js'

test('increment table matches the eBay-like steps', () => {
  assert.equal(bidIncrement(0), 5)
  assert.equal(bidIncrement(99), 5)
  assert.equal(bidIncrement(100), 25)
  assert.equal(bidIncrement(499), 25)
  assert.equal(bidIncrement(500), 50)
  assert.equal(bidIncrement(2499), 50)
  assert.equal(bidIncrement(2500), 100)
  assert.equal(bidIncrement(9999), 100)
  assert.equal(bidIncrement(10000), 250)
  assert.equal(bidIncrement(24999), 250)
  assert.equal(bidIncrement(25000), 500)
  assert.equal(bidIncrement(49999), 500)
  assert.equal(bidIncrement(50000), 1000)
  assert.equal(bidIncrement(99999), 1000)
  assert.equal(bidIncrement(100000), 2500)
  assert.equal(bidIncrement(250000), 5000)
  assert.equal(bidIncrement(500000), 10000)
})

test('min next bid is the start until someone has bid', () => {
  assert.equal(minNextBid({ starting_bid: 1000, current_bid: 1000 }), 1000)
  assert.equal(minNextBid({ starting_bid: 1000, current_bid: 1000, bid_count: 1 }), 1050)
  assert.equal(minNextBid({ starting_bid: 1000, current_bid: 1000, leading_bidder_id: 'a' }), 1050)
  assert.equal(minNextBid({ starting_bid: 1000, current_bid: 2500, bid_count: 2 }), 2600)
})

test('masks bidder names like j***n (12)', () => {
  assert.equal(maskBidderName('john', 12), 'j***n (12)')
  assert.equal(maskBidderName('Jo', 0), 'J***o (0)')
  assert.equal(maskBidderName('A', 3), 'A*** (3)')
})

test('single bidder stays at the starting price and keeps their max private', () => {
  const s = settleAuction({
    startingBid: 1000,
    reservePrice: 0,
    maxes: [{ bidderId: 'a', max: 5000, placedAt: 1 }],
  })
  assert.equal(s.currentBid, 1000)
  assert.equal(s.leaderId, 'a')
  assert.equal(s.reserveMet, null)
})

test('proxy bidding raises the current price to the second max plus an increment, ties go to the earliest max', () => {
  const s = settleAuction({
    startingBid: 1000,
    reservePrice: 0,
    maxes: [
      { bidderId: 'a', max: 5000, placedAt: 1 },
      { bidderId: 'b', max: 2000, placedAt: 2 },
    ],
  })
  // increment at $20 is $0.50
  assert.equal(s.currentBid, 2050)
  assert.equal(s.leaderId, 'a')

  const tie = settleAuction({
    startingBid: 1000,
    reservePrice: 0,
    maxes: [
      { bidderId: 'late', max: 4000, placedAt: 20 },
      { bidderId: 'early', max: 4000, placedAt: 10 },
    ],
  })
  assert.equal(tie.leaderId, 'early')
  assert.equal(tie.currentBid, 4000)
})

test('when the new max is lower, the earlier higher max stays in the lead', () => {
  const s = settleAuction({
    startingBid: 1000,
    reservePrice: 0,
    maxes: [
      { bidderId: 'a', max: 8000, placedAt: 1 },
      { bidderId: 'b', max: 3000, placedAt: 2 },
    ],
  })
  assert.equal(s.leaderId, 'a')
  assert.equal(s.currentBid, 3100) // $30 + $1 increment under $100
})

test('a max that meets the reserve jumps the current price to the reserve without exposing it in settle only as a flag', () => {
  const unmet = settleAuction({
    startingBid: 1000,
    reservePrice: 5000,
    maxes: [{ bidderId: 'a', max: 4000, placedAt: 1 }],
  })
  assert.equal(unmet.currentBid, 1000)
  assert.equal(unmet.reserveMet, false)

  const met = settleAuction({
    startingBid: 1000,
    reservePrice: 5000,
    maxes: [{ bidderId: 'a', max: 8000, placedAt: 1 }],
  })
  assert.equal(met.currentBid, 5000)
  assert.equal(met.reserveMet, true)
})

test('anti-snipe extends by two minutes and respects the 30-minute cap', () => {
  const now = 1_000_000
  const end = now + 90
  const first = snipeExtension({ now, endsAt: end, originalEndsAt: end, extensionSeconds: 0 })
  assert.ok(first)
  assert.equal(first.endsAt, now + SNIPE_EXTEND_SECS)
  assert.equal(first.extensionSeconds, (now + SNIPE_EXTEND_SECS) - end)

  const late = snipeExtension({ now, endsAt: now + 180, originalEndsAt: end, extensionSeconds: 0 })
  assert.equal(late, null)

  const capEnd = end + SNIPE_CAP_SECS
  const atCap = snipeExtension({ now: capEnd - 30, endsAt: capEnd, originalEndsAt: end, extensionSeconds: SNIPE_CAP_SECS })
  assert.equal(atCap, null)

  const almostNow = capEnd - 60
  const almostEnd = capEnd - 30
  const almost = snipeExtension({ now: almostNow, endsAt: almostEnd, originalEndsAt: end })
  assert.ok(almost)
  assert.equal(almost.endsAt, capEnd)
  assert.equal(almost.extensionSeconds, SNIPE_CAP_SECS)
})

test('publicizeLot hides the reserve amount and reports only met / not met', () => {
  const raw = {
    id: 'l1', seller_id: 's', listing_type: 'auction', reserve_price: 5000,
    current_bid: 2000, bid_count: 2, leading_bidder_id: 'a', starting_bid: 1000, my_max: 3000,
  }
  const buyer = publicizeLot({ ...raw }, 'a')
  assert.equal(buyer.has_reserve, true)
  assert.equal(buyer.reserve_met, false)
  assert.equal('reserve_price' in buyer, false)
  assert.equal('leading_bidder_id' in buyer, false)
  assert.equal(buyer.my_bid_state, 'winning')
  assert.equal(buyer.my_max, 3000)

  const other = publicizeLot({ ...raw, my_max: 2500 }, 'b')
  assert.equal(other.my_bid_state, 'outbid')
  assert.equal(other.my_max, 2500)
  assert.equal('reserve_price' in other, false)

  const seller = publicizeLot({ ...raw }, 's')
  assert.equal(seller.reserve_price, 5000)
  assert.equal(seller.my_bid_state, null)
})

test('bid history masks names for the public and keeps full names for the seller', () => {
  const rows = [
    { id: '1', bidder_id: 'a', bidder_name: 'john', feedback_count: 12, amount: 1050, created_at: 1, kind: 'user' },
    { id: '2', bidder_id: 'b', bidder_name: 'alex', feedback_count: 4, amount: 2000, created_at: 2, kind: 'proxy' },
  ]
  const publicRows = shapeBidHistory(rows, { viewerId: 'x', sellerId: 's' })
  assert.equal(publicRows[0].display_name, 'j***n (12)')
  assert.equal('bidder_id' in publicRows[0], false)
  const sellerRows = shapeBidHistory(rows, { viewerId: 's', sellerId: 's' })
  assert.equal(sellerRows[0].display_name, 'john')
  assert.equal(sellerRows[0].bidder_id, 'a')
  const own = shapeBidHistory(rows, { viewerId: 'a', sellerId: 's' })
  assert.match(own[0].display_name, /you/)
})

function memoryAuction() {
  const lots = new Map()
  const maxes = []
  const bids = []
  const batchLog = []
  const bindable = (runFn) => {
    const obj = {
      bind(...args) { obj._args = args; return obj },
      async run() { return runFn(obj._args || []) },
      async first() { const r = await runFn(obj._args || []); return r.row || r.results?.[0] || null },
      async all() { const r = await runFn(obj._args || []); return { results: r.results || [] } },
      _args: [],
    }
    return obj
  }
  const env = {
    DB: {
      prepare(sql) {
        const s = sql.replace(/\s+/g, ' ').trim()
        return bindable((args) => {
          if (s.startsWith('SELECT * FROM lots')) {
            return { row: lots.get(args[0]) || null }
          }
          if (s.startsWith('SELECT bidder_id, max_amount')) {
            return { results: maxes.filter((m) => m.lot_id === args[0]).map((m) => ({ bidder_id: m.bidder_id, max_amount: m.max_amount, created_at: m.created_at })) }
          }
          if (s.startsWith('UPDATE auction_maxes')) {
            const [max, now, lotId, bidderId, prev] = args
            const row = maxes.find((m) => m.lot_id === lotId && m.bidder_id === bidderId && m.max_amount === prev)
            if (!row) return { meta: { changes: 0 } }
            row.max_amount = max; row.updated_at = now
            return { meta: { changes: 1 } }
          }
          if (s.startsWith('INSERT INTO auction_maxes')) {
            const [lotId, bidderId, max, created, updated] = args
            if (maxes.some((m) => m.lot_id === lotId && m.bidder_id === bidderId)) {
              const e = new Error('UNIQUE constraint failed')
              throw e
            }
            maxes.push({ lot_id: lotId, bidder_id: bidderId, max_amount: max, created_at: created, updated_at: updated })
            return { meta: { changes: 1 } }
          }
          if (s.startsWith('INSERT INTO bids')) {
            bids.push({ id: args[0], lot_id: args[1], bidder_id: args[2], amount: args[3], created_at: args[4], kind: args[5] })
            return { meta: { changes: 1 } }
          }
          if (s.startsWith('UPDATE lots SET current_bid')) {
            const currentBid = args[0], leader = args[1], ends = args[2], ext = args[3], orig = args[4]
            const id = args[5], now = args[6], expectRev = args[7], expectPrice = args[8], expectEnd = args[9]
            const lot = lots.get(id)
            const rev = Number(lot && lot.auction_rev) || 0
            if (!lot || lot.status !== 'active' || lot.current_bid !== expectPrice || lot.ends_at !== expectEnd || lot.ends_at <= now || rev !== expectRev) {
              return { meta: { changes: 0 } }
            }
            lot.current_bid = currentBid
            lot.leading_bidder_id = leader
            lot.ends_at = ends
            lot.extension_seconds = ext
            lot.original_ends_at = lot.original_ends_at || orig
            lot.auction_rev = rev + 1
            return { meta: { changes: 1 } }
          }
          if (/RAISE\(ABORT/.test(s)) {
            const [id, expectRev, currentBid, leader, ends] = args
            const lot = lots.get(id)
            if (lot && Number(lot.auction_rev) === Number(expectRev) && lot.current_bid === currentBid && lot.leading_bidder_id === leader && lot.ends_at === ends) {
              return { row: 1, meta: { changes: 0 } }
            }
            const e = new Error('bid conflict')
            e.message = 'bid conflict'
            throw e
          }
          throw new Error('unexpected sql ' + s)
        })
      },
      async batch(stmts) {
        const snapLots = new Map([...lots.entries()].map(([k, v]) => [k, { ...v }]))
        const snapMaxes = maxes.map((m) => ({ ...m }))
        const snapBids = bids.map((b) => ({ ...b }))
        const restore = () => {
          lots.clear()
          for (const [k, v] of snapLots) lots.set(k, v)
          maxes.length = 0
          maxes.push(...snapMaxes)
          bids.length = 0
          bids.push(...snapBids)
        }
        try {
          const out = []
          for (const st of stmts) out.push(await st.run())
          batchLog.push(out)
          return out
        } catch (e) {
          restore()
          throw e
        }
      },
    },
  }
  return { env, lots, maxes, bids, batchLog }
}

test('placeProxyBid stores a private max and only publishes the standing price', async () => {
  const { env, lots, maxes, bids } = memoryAuction()
  lots.set('L', {
    id: 'L', seller_id: 's', listing_type: 'auction', status: 'active',
    starting_bid: 1000, current_bid: 1000, ends_at: 2_000_000, original_ends_at: 2_000_000, extension_seconds: 0, auction_rev: 0,
  })
  const first = await placeProxyBid(env, { lot: lots.get('L'), bidderId: 'a', maxAmount: 5000, now: 1_000_000 })
  assert.equal(first.status, 'bid placed')
  assert.equal(first.current_bid, 1000)
  assert.equal(first.your_max, 5000)
  assert.equal(first.leading, true)
  assert.equal(maxes[0].max_amount, 5000)
  assert.equal(bids[0].amount, 1000)
  assert.ok(!bids.some((b) => b.amount === 5000))

  const second = await placeProxyBid(env, { lot: lots.get('L'), bidderId: 'b', maxAmount: 2000, now: 1_000_010 })
  assert.equal(second.current_bid, 2050)
  assert.equal(second.leading, false)
  assert.equal(lots.get('L').leading_bidder_id, 'a')
  assert.equal(lots.get('L').current_bid, 2050)
})

test('two simultaneous bids: only one conditional lot update wins, the other retries', async () => {
  const { env, lots } = memoryAuction()
  const now = 1_000_000
  lots.set('L', {
    id: 'L', seller_id: 's', listing_type: 'auction', status: 'active',
    starting_bid: 1000, current_bid: 1000, ends_at: 2_000_000, original_ends_at: 2_000_000, extension_seconds: 0, auction_rev: 0,
  })
  // Pause after both have read the same snapshot by wrapping batch to serialize a conflict on the first write from B
  let started = 0
  const realBatch = env.DB.batch.bind(env.DB)
  env.DB.batch = async (stmts) => {
    started += 1
    if (started === 2) {
      // Simulate A committing first: run A's in-flight update by executing B against stale current_bid
      // The memory UPDATE already fails if current_bid changed. Just run it.
    }
    return realBatch(stmts)
  }
  const lot = lots.get('L')
  const [a, b] = await Promise.all([
    placeProxyBid(env, { lot: { ...lot }, bidderId: 'a', maxAmount: 8000, now }),
    placeProxyBid(env, { lot: { ...lot }, bidderId: 'b', maxAmount: 3000, now }),
  ])
  assert.equal(a.status, 'bid placed', a.error)
  assert.equal(b.status, 'bid placed', b.error)
  const final = lots.get('L')
  assert.equal(final.leading_bidder_id, 'a')
  assert.equal(final.current_bid, 3100)
})

test('a bid in the last two minutes extends the end time', async () => {
  const { env, lots } = memoryAuction()
  const now = 1_000_000
  const end = now + 90
  lots.set('L', {
    id: 'L', seller_id: 's', listing_type: 'auction', status: 'active',
    starting_bid: 1000, current_bid: 1000, ends_at: end, original_ends_at: end, extension_seconds: 0, auction_rev: 0,
  })
  const r = await placeProxyBid(env, { lot: lots.get('L'), bidderId: 'a', maxAmount: 1500, now })
  assert.equal(r.extended, true)
  assert.equal(r.ends_at, now + SNIPE_EXTEND_SECS)
  assert.equal(lots.get('L').ends_at, now + SNIPE_EXTEND_SECS)
  assert.ok(lots.get('L').ends_at - end <= SNIPE_CAP_SECS)
})
