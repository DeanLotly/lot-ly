import { test } from '../lib/harness.mjs'
import { call } from '../lib/api.mjs'
import { ok, eq } from '../lib/ui.mjs'
import { BASE } from '../lib/config.mjs'

// Phase 2 of the iPhone/Android apps: phone push registration, the Universal Link / App Link files, and the app origins.
const tok = (t, c) => (c.repeat(10) + t.run.replace(/[^a-z0-9]+/g, '') + t.project[0] + t.attempt).padEnd(48, 'z')

test('push token: register, move to another member, remove; bad input refused; signed-out refused', { quick: true, timeout: 90000 }, async (t) => {
  t.allowErrors(/40[01]/)
  const a = await t.user('push69a'), b = await t.user('push69b')
  const token = tok(t, 'k')
  eq((await call('/api/me/push-token', { method: 'POST', json: { platform: 'ios', token } })).status, 401, 'signed out')
  eq((await call('/api/me/push-token', { method: 'POST', token: a.token, json: { platform: 'windows', token } })).status, 400, 'bad platform')
  eq((await call('/api/me/push-token', { method: 'POST', token: a.token, json: { platform: 'ios', token: 'nope' } })).status, 400, 'bad token')
  eq((await call('/api/me/push-token', { method: 'POST', token: a.token, json: { platform: 'ios', token } })).status, 200)
  eq((await call('/api/me/push-token', { method: 'POST', token: a.token, json: { platform: 'ios', token } })).status, 200, 'same phone twice is fine')
  eq((await call('/api/me/push-token', { method: 'POST', token: b.token, json: { platform: 'ios', token } })).status, 200, 'phone changed hands')
  // a can no longer remove it (it is b's now); b can
  await call('/api/me/push-token/remove', { method: 'POST', token: a.token, json: { token } })
  eq((await call('/api/me/push-token/remove', { method: 'POST', token: b.token, json: { token } })).status, 200)
  eq((await call('/api/me/push-token/remove', { method: 'POST', token: b.token, json: {} })).status, 400)
  const cfg = (await call('/api/config')).data
  ok(cfg.push && typeof cfg.push.ios === 'boolean' && typeof cfg.push.android === 'boolean', 'config tells the app whether push is on: ' + JSON.stringify(cfg.push))
})

test('app links files are served as JSON; the app origins pass CORS and the WAF', { quick: true, timeout: 60000 }, async () => {
  const aasa = await fetch(BASE + '/.well-known/apple-app-site-association')
  eq(aasa.status, 200)
  ok(/application\/json/.test(aasa.headers.get('content-type')), 'aasa content type')
  const j = await aasa.json()
  ok(/\.com\.lotly\.app$/.test(j.applinks.details[0].appIDs[0]), 'aasa app id')
  const al = await (await fetch(BASE + '/.well-known/assetlinks.json')).json()
  eq(al[0].target.package_name, 'com.lotly.app')
  for (const origin of ['capacitor://localhost', 'https://localhost']) {
    const r = await fetch(BASE + '/api/config', { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'GET' } })
    eq(r.headers.get('access-control-allow-origin'), origin, 'CORS for ' + origin)
    const w = await fetch(BASE + '/api/login', { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'nobody@lot-ly.test', password: 'wrong-password-123' }) })
    ok(w.status !== 403, 'WAF lets ' + origin + ' write (got ' + w.status + ')')
  }
  const evil = await fetch(BASE + '/api/login', { method: 'POST', headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, body: '{}' })
  eq(evil.status, 403, 'unknown origin still blocked')
})
