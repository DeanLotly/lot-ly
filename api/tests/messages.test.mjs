import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  IMAGE_KEY_RE, normalizeImageKey, moneyText, offerThreadBody, orderThreadBody,
  stateLotKey, postThreadMessage, postThreadEvent, setThreadArchived, unarchiveThread,
} from '../src/thread.js'

const memory = () => {
  const messages = []
  const state = new Map()
  const keyOf = (u, o, l) => `${u}|${o}|${l}`
  const env = {
    DB: {
      prepare(sql) {
        const s = sql.replace(/\s+/g, ' ').trim()
        const bind = (...args) => ({
          async run() {
            if (s.startsWith('INSERT INTO messages')) {
              if (messages.some((m) => m.id === args[0])) {
                const e = new Error('UNIQUE constraint failed: messages.id')
                throw e
              }
              messages.push({
                id: args[0], lot_id: args[1], from_user: args[2], to_user: args[3],
                body: args[4], created_at: args[5], kind: args[6], image_key: args[7], offer_id: args[8],
              })
              return { meta: { changes: 1 } }
            }
            if (s.startsWith('INSERT INTO conversation_state')) {
              const [userId, otherId, lotId, archivedAt] = args
              const k = keyOf(userId, otherId, lotId)
              const unarchive = /archived_at = NULL/.test(s) || archivedAt == null
              state.set(k, { user_id: userId, other_id: otherId, lot_id: lotId, archived_at: unarchive ? null : archivedAt })
              return { meta: { changes: 1 } }
            }
            if (s.startsWith('UPDATE conversation_state SET archived_at = NULL')) {
              const k = keyOf(args[0], args[1], args[2])
              const row = state.get(k)
              if (row) row.archived_at = null
              return { meta: { changes: row ? 1 : 0 } }
            }
            return { meta: { changes: 0 } }
          },
        })
        return { bind }
      },
    },
  }
  return { env, messages, state, keyOf }
}

test('normalizeImageKey accepts upload-style keys and rejects paths', () => {
  const ok = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jpg'
  assert.equal(normalizeImageKey(ok), ok)
  assert.equal(normalizeImageKey('  ' + ok.toUpperCase() + '  '), ok.toUpperCase().trim())
  assert.equal(normalizeImageKey('../etc/passwd.jpg'), null)
  assert.equal(normalizeImageKey('foo/bar.jpg'), null)
  assert.equal(normalizeImageKey('not-an-image.pdf'), null)
  assert.equal(normalizeImageKey(''), null)
  assert.ok(IMAGE_KEY_RE.test(ok))
})

test('offer and order thread copy covers the feature contract', () => {
  assert.match(offerThreadBody('sent', { amount: 1400, title: 'Yoga mat' }), /\$14\.00/)
  assert.match(offerThreadBody('countered', { amount: 1800, title: 'Yoga mat', previousAmount: 1400 }), /\$18\.00/)
  assert.match(offerThreadBody('accepted', { amount: 1400, title: 'Yoga mat' }), /accepted/)
  assert.equal(orderThreadBody('paid').includes('paid'), true)
  assert.match(orderThreadBody('shipped', { carrier: 'USPS', tracking_number: '9400' }), /9400/)
  assert.match(orderThreadBody('return_requested'), /return/i)
  assert.equal(stateLotKey(null), '')
  assert.equal(stateLotKey('lot-1'), 'lot-1')
  assert.equal(moneyText(70), '$0.70')
})

test('postThreadEvent is idempotent on a repeated id', async () => {
  const { env, messages } = memory()
  const rec = { id: 'msg_ord_paid_o1', lotId: 'lot', fromUser: 's', toUser: 'b', body: 'Order paid.', now: 100, kind: 'system' }
  assert.equal(await postThreadEvent(env, rec), true)
  assert.equal(await postThreadEvent(env, rec), false)
  assert.equal(messages.length, 1)
  assert.equal(messages[0].kind, 'system')
})

test('chat photo messages store an image_key and allow an empty caption', async () => {
  const { env, messages } = memory()
  const key = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.png'
  await postThreadMessage(env, { id: 'm1', lotId: 'lot', fromUser: 'a', toUser: 'b', body: '', now: 1, imageKey: key })
  assert.equal(messages[0].image_key, key)
  assert.equal(messages[0].body, '')
})

test('archive and unarchive persist per user on a thread', async () => {
  const { env, state, keyOf } = memory()
  await setThreadArchived(env, { userId: 'a', otherId: 'b', lotId: 'lot', archived: true, now: 50 })
  const k = keyOf('a', 'b', 'lot')
  assert.equal(state.get(k).archived_at, 50)
  await unarchiveThread(env, { userId: 'a', otherId: 'b', lotId: 'lot' })
  assert.equal(state.get(k).archived_at, null)
})

test('offer thread copy names a bundle when several items are in play', () => {
  assert.equal(
    offerThreadBody('sent', { amount: 4000, title: 'Green coat', itemCount: 3 }),
    'Offered $40.00 on Green coat + 2 more.'
  )
  assert.equal(
    offerThreadBody('accepted', { amount: 4000, itemCount: 2 }),
    "Offer of $40.00 on a bundle of 2 items was accepted. It's reserved for the buyer for 24 hours to buy."
  )
  assert.match(offerThreadBody('bought', { amount: 4000, title: 'Green coat' }), /bought Green coat at \$40\.00/)
  assert.match(offerThreadBody('expired', { amount: 4000, title: 'Green coat' }), /wasn't bought within 24 hours/)
  assert.match(offerThreadBody('accepted_now', { amount: 4000, title: 'Green coat' }), /Checkout is next/)
  assert.equal(
    offerThreadBody('sent', { amount: 1200, title: 'Green coat' }),
    'Offered $12.00 on Green coat.'
  )
})

test('order thread copy mentions a bundle on placement', () => {
  const text = orderThreadBody('placed', { status: 'awaiting_checkout', item_count: 3 })
  assert.match(text, /bundle of 3 items/)
  assert.match(text, /Complete checkout/)
})
