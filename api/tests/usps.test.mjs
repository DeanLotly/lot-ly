import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  USPS_PROD_BASE, USPS_TEM_BASE, USPS_OAUTH_PATH, USPS_TRACK_V3_PATH,
  uspsEnabled, uspsApiBase, oauthTokenUrl, trackingDetailUrl,
  mapUspsCategory, normalizeTrackingResponse, getAccessToken, fetchTrackingDetail,
  pollUspsShipments, TOKEN_CACHE_KEY,
} from '../src/usps.js'
import { labelsEnabled, createLabelProvider, LABELS_NOT_ENABLED } from '../src/labels.js'
import { parsePackageFields, PACKAGE_PRESETS, isUspsCarrier } from '../src/shipping.js'

const here = dirname(fileURLToPath(import.meta.url))
const loadFixture = (name) => JSON.parse(readFileSync(join(here, 'fixtures/usps', name), 'utf8'))

const enabledEnv = {
  USPS_ENABLED: 'true',
  USPS_CLIENT_ID: 'test-client',
  USPS_CLIENT_SECRET: 'test-secret',
}

function jsonResponse(status, body, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k) => headers[k.toLowerCase()] || headers[k] || null },
    json: async () => body,
  }
}

function memoryDb({ orders = [], cache = new Map() } = {}) {
  const events = []
  const list = orders.map((o) => ({ ...o }))
  const runSql = (sql, args) => {
    const s = sql.replace(/\s+/g, ' ').trim()
    if (s.startsWith('SELECT value, expires_at FROM app_cache')) {
      const row = cache.get(args[0])
      return row || null
    }
    if (s.startsWith('INSERT INTO app_cache')) {
      cache.set(args[0], { value: args[1], expires_at: args[2] })
      return { changes: 1 }
    }
    if (s.startsWith('DELETE FROM app_cache')) {
      cache.delete(args[0])
      return { changes: 1 }
    }
    if (s.includes('FROM orders') && s.includes('tracking_number')) {
      const now = args[0]
      const oldestDelivered = args[1]
      const limit = args[2]
      return list.filter((o) =>
        o.tracking_number &&
        String(o.carrier || '').toLowerCase() === 'usps' &&
        ['pending', 'shipped', 'delivered'].includes(o.status) &&
        !o.confirmed_at &&
        (o.usps_next_poll_at == null || o.usps_next_poll_at <= now) &&
        (o.delivered_at == null || o.delivered_at >= oldestDelivered)
      ).slice(0, limit).map((o) => ({ ...o }))
    }
    if (s.startsWith('UPDATE orders SET')) {
      const id = args[args.length - 1]
      const order = list.find((o) => o.id === id)
      if (!order) return { changes: 0 }
      const sets = s.replace(/^UPDATE orders SET /i, '').replace(/ WHERE id = \?$/, '').split(', ')
      let bi = 0
      for (const part of sets) {
        const m = part.match(/^(\w+) = (.*)$/)
        if (!m) continue
        const [, col, expr] = m
        if (expr === 'NULL') order[col] = null
        else if (expr.includes('COALESCE')) {
          if (order[col] == null) order[col] = args[bi]
          bi++
        } else if (expr.startsWith("'") && expr.endsWith("'")) {
          order[col] = expr.slice(1, -1)
        } else if (expr === '?') {
          order[col] = args[bi++]
        } else if (/^-?\d+(\.\d+)?$/.test(expr)) {
          order[col] = Number(expr)
        } else {
          order[col] = args[bi++]
        }
      }
      return { changes: 1 }
    }
    if (s.startsWith('INSERT OR IGNORE INTO shipment_events')) {
      const unique = args[12]
      if (events.some((e) => e.order_id === args[1] && e.unique_key === unique)) return { changes: 0 }
      events.push({
        id: args[0], order_id: args[1], tracking_number: args[2], event_code: args[3],
        event_type: args[4], event_at: args[5], city: args[6], state: args[7], zip: args[8],
        unique_key: unique,
      })
      return { changes: 1 }
    }
    return null
  }
  return {
    data: { list, cache, events },
    prepare(sql) {
      return {
        _sql: sql,
        _args: [],
        bind(...args) { this._args = args; return this },
        async first() {
          const r = runSql(this._sql, this._args)
          if (Array.isArray(r)) return r[0] || null
          return r && r.changes == null ? r : r
        },
        async all() {
          const r = runSql(this._sql, this._args)
          return { results: Array.isArray(r) ? r : [] }
        },
        async run() {
          const r = runSql(this._sql, this._args)
          return { meta: { changes: (r && r.changes) || 1 } }
        },
      }
    },
  }
}

test('official OAuth and tracking v3 endpoints are the documented URLs', () => {
  assert.equal(oauthTokenUrl(USPS_PROD_BASE), 'https://apis.usps.com/oauth2/v3/token')
  assert.equal(
    trackingDetailUrl(USPS_PROD_BASE, '9400111899223196426611'),
    'https://apis.usps.com/tracking/v3/tracking/9400111899223196426611?expand=DETAIL'
  )
  assert.equal(USPS_OAUTH_PATH, '/oauth2/v3/token')
  assert.equal(USPS_TRACK_V3_PATH, '/tracking/v3/tracking')
  assert.equal(uspsApiBase({ USPS_API_BASE: USPS_TEM_BASE }), 'https://apis-tem.usps.com')
})

test('uspsEnabled is off without the flag or secrets (graceful degradation)', () => {
  assert.equal(uspsEnabled(undefined), false)
  assert.equal(uspsEnabled({}), false)
  assert.equal(uspsEnabled({ USPS_ENABLED: 'true' }), false)
  assert.equal(uspsEnabled({ USPS_ENABLED: 'false', USPS_CLIENT_ID: 'x', USPS_CLIENT_SECRET: 'y' }), false)
  assert.equal(uspsEnabled({ USPS_ENABLED: 'true', USPS_CLIENT_ID: 'x' }), false)
  assert.equal(uspsEnabled(enabledEnv), true)
})

test('poll and token helpers no-op when USPS is not switched on', async () => {
  const env = { USPS_ENABLED: 'false', DB: memoryDb() }
  assert.equal(await getAccessToken(env), null)
  const out = await pollUspsShipments(env, 1_700_000_000, { fetchImpl: async () => { throw new Error('USPS should not be called') } })
  assert.equal(out.skipped, true)
  assert.equal(out.reason, 'disabled')
})

test('mapUspsCategory follows the status contract', () => {
  assert.deepEqual(mapUspsCategory('Accepted', 'USPS in possession of item').kind, 'accepted')
  assert.equal(mapUspsCategory('Accepted', 'USPS in possession of item').orderStatus, 'shipped')
  assert.equal(mapUspsCategory('In Transit', 'Arrived at USPS Regional Facility').orderStatus, 'shipped')
  assert.equal(mapUspsCategory('Out for Delivery', 'Out for Delivery').orderStatus, 'delivered')
  assert.equal(mapUspsCategory('Delivered', 'Delivered').orderStatus, 'delivered')
  assert.equal(mapUspsCategory('Alert', 'Exception, notice left').flag, 'exception')
  assert.equal(mapUspsCategory('Returned to Sender', 'Return to Sender').flag, 'return_to_sender')
})

test('fixtures in the documented Tracking v3 DETAIL shape normalize to the right statuses', () => {
  const cases = [
    ['tracking-accepted.json', 'accepted', 'shipped', null],
    ['tracking-in-transit.json', 'in_transit', 'shipped', null],
    ['tracking-out-for-delivery.json', 'out_for_delivery', 'delivered', null],
    ['tracking-delivered.json', 'delivered', 'delivered', null],
    ['tracking-exception.json', 'exception', null, 'exception'],
    ['tracking-return-to-sender.json', 'return_to_sender', null, 'return_to_sender'],
  ]
  for (const [file, kind, status, flag] of cases) {
    const n = normalizeTrackingResponse(loadFixture(file))
    assert.equal(n.mapped.kind, kind, file)
    assert.equal(n.mapped.orderStatus, status, file)
    assert.equal(n.mapped.flag, flag, file)
    assert.ok(n.events.length >= 1, file)
    assert.ok(n.trackingNumber, file)
  }
})

test('getAccessToken uses the official client-credentials body and caches until expiry', async () => {
  const token = loadFixture('oauth-token.json')
  const cache = new Map()
  const env = { ...enabledEnv, DB: memoryDb({ cache }) }
  const now = 1_700_000_000
  let calls = 0
  const fetchImpl = async (url, opts) => {
    calls++
    assert.equal(url, 'https://apis.usps.com/oauth2/v3/token')
    assert.equal(opts.method, 'POST')
    const body = JSON.parse(opts.body)
    assert.deepEqual(body, {
      client_id: 'test-client',
      client_secret: 'test-secret',
      grant_type: 'client_credentials',
    })
    return jsonResponse(200, token)
  }
  const a = await getAccessToken(env, { fetchImpl, now })
  const b = await getAccessToken(env, { fetchImpl, now: now + 60 })
  assert.equal(a, 'test-usps-token')
  assert.equal(b, 'test-usps-token')
  assert.equal(calls, 1)
  const cached = JSON.parse(cache.get(TOKEN_CACHE_KEY).value)
  assert.equal(cached.expires_at, now + 3600)
})

test('pollUspsShipments maps acceptance to shipped, delivery to delivered, and flags exceptions', async () => {
  // Official fixtures share one sample tracking number; give each poll its own.
  const accepted = { ...loadFixture('tracking-accepted.json'), trackingNumber: '9400111899223196426611' }
  const delivered = { ...loadFixture('tracking-delivered.json'), trackingNumber: '9400111899223196426622' }
  const exception = { ...loadFixture('tracking-exception.json'), trackingNumber: '9400111899223196426633' }
  const token = loadFixture('oauth-token.json')
  const now = 1_700_000_000
  const orders = [
    { id: 'o-acc', buyer_id: 'b1', seller_id: 's1', status: 'pending', carrier: 'USPS', tracking_number: accepted.trackingNumber, usps_next_poll_at: null },
    { id: 'o-del', buyer_id: 'b2', seller_id: 's2', status: 'shipped', carrier: 'USPS', tracking_number: delivered.trackingNumber, usps_next_poll_at: null },
    { id: 'o-ex', buyer_id: 'b3', seller_id: 's3', status: 'shipped', carrier: 'USPS', tracking_number: exception.trackingNumber, usps_next_poll_at: null },
  ]
  const db = memoryDb({ orders })
  const env = { ...enabledEnv, DB: db }
  const hooks = { delivered: 0, flagged: 0, onDelivered: async () => { hooks.delivered++ }, onFlagged: async () => { hooks.flagged++ } }
  const fetchImpl = async (url) => {
    const u = String(url)
    if (u.includes('/oauth2/v3/token')) return jsonResponse(200, token)
    if (u.includes(accepted.trackingNumber)) return jsonResponse(200, accepted)
    if (u.includes(delivered.trackingNumber)) return jsonResponse(200, delivered)
    if (u.includes(exception.trackingNumber)) return jsonResponse(200, exception)
    return jsonResponse(404, { error: 'unknown tracking number' })
  }
  const out = await pollUspsShipments(env, now, { fetchImpl, hooks })
  assert.equal(out.skipped, false)
  assert.equal(out.polled, 3)
  assert.equal(out.delivered, 1)
  assert.equal(out.flagged, 1)
  assert.equal(hooks.delivered, 1)
  assert.equal(hooks.flagged, 1)
  const acc = db.data.list.find((o) => o.id === 'o-acc')
  const del = db.data.list.find((o) => o.id === 'o-del')
  const ex = db.data.list.find((o) => o.id === 'o-ex')
  assert.equal(acc.status, 'shipped')
  assert.ok(acc.usps_accepted_at)
  assert.equal(del.status, 'delivered')
  assert.ok(del.delivered_at)
  assert.equal(ex.usps_flag_reason, 'exception')
  assert.ok(ex.usps_flagged_at)
  assert.ok(db.data.events.length >= 3)
})

test('pollUspsShipments backs off on HTTP 429 and does not throw', async () => {
  const token = loadFixture('oauth-token.json')
  const now = 1_700_000_000
  const db = memoryDb({ orders: [{ id: 'o1', status: 'shipped', carrier: 'USPS', tracking_number: '9400111899223196426611', usps_next_poll_at: null, usps_backoff_sec: 60 }] })
  const env = { ...enabledEnv, DB: db }
  const fetchImpl = async (url) => {
    if (String(url).includes('/oauth2/v3/token')) return jsonResponse(200, token)
    return jsonResponse(429, { error: 'rate limited' }, { 'retry-after': '120' })
  }
  const out = await pollUspsShipments(env, now, { fetchImpl })
  assert.equal(out.polled, 1)
  const row = db.data.list[0]
  assert.equal(row.usps_next_poll_at, now + 120)
})

test('labels adapter is stubbed and hidden until USPS_LABELS_ENABLED and business creds are set', async () => {
  assert.equal(labelsEnabled({}), false)
  assert.equal(labelsEnabled({ ...enabledEnv, USPS_LABELS_ENABLED: 'true' }), false)
  const off = createLabelProvider({})
  const created = await off.createLabel({})
  assert.equal(created.disabled, true)
  assert.equal(created.error, LABELS_NOT_ENABLED.error)
  const rates = await off.getRates()
  assert.equal(rates.disabled, true)
  assert.deepEqual(rates.rates, [])
  const voided = await off.voidLabel('9400')
  assert.equal(voided.disabled, true)
  const ready = {
    ...enabledEnv,
    USPS_LABELS_ENABLED: 'true',
    USPS_CRID: '123',
    USPS_MID: '456',
    USPS_EPS_ACCOUNT: '789',
  }
  assert.equal(labelsEnabled(ready), true)
  const adapter = createLabelProvider(ready)
  assert.equal(adapter.paymentAuthorizationUrl(), 'https://apis.usps.com/payments/v3/payment-authorization')
  assert.equal(adapter.createLabelUrl(), 'https://apis.usps.com/labels/v3/label')
  assert.equal(adapter.voidLabelUrl('9400111899223196426611'), 'https://apis.usps.com/labels/v3/label/9400111899223196426611')
  assert.equal(adapter.ratesUrl(), 'https://apis.usps.com/prices/v3/total-rates/search')
  const roles = adapter.paymentAuthorizationBody().roles
  assert.equal(roles[0].roleName, 'PAYER')
  assert.equal(roles[0].CRID, '123')
  assert.equal(roles[0].MID, '456')
  assert.equal(roles[0].accountType, 'EPS')
  assert.equal(roles[0].accountNumber, '789')
})

test('package presets fill optional listing dimensions, and explicit fields win', () => {
  assert.equal(isUspsCarrier('USPS'), true)
  assert.equal(isUspsCarrier('ups'), false)
  const medium = parsePackageFields({ package_preset: 'medium' })
  assert.equal(medium.package_preset, 'medium')
  assert.equal(medium.package_length_in, PACKAGE_PRESETS.medium.length_in)
  assert.equal(medium.package_weight_oz, 48)
  const custom = parsePackageFields({ package_preset: 'small', package_length_in: 9, package_weight_oz: 20 })
  assert.equal(custom.package_length_in, 9)
  assert.equal(custom.package_weight_oz, 20)
  assert.equal(custom.package_width_in, PACKAGE_PRESETS.small.width_in)
  const empty = parsePackageFields({})
  assert.equal(empty.package_preset, null)
  assert.equal(empty.package_length_in, null)
})
