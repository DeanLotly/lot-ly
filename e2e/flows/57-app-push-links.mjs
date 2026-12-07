import { test } from '../lib/harness.mjs'
import { call, createLot } from '../lib/api.mjs'
import { goto, ok, eq, until } from '../lib/ui.mjs'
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

// A pretend Capacitor shell, so the app-only code runs in the browser: the plugins record what the page asks of them.
const FAKE_NATIVE = () => {
  const listeners = {}
  const add = (name) => (ev, cb) => { (listeners[name + ':' + ev] = listeners[name + ':' + ev] || []).push(cb); return { remove() {} } }
  window.__native = { listeners, permission: 'prompt', registered: 0, asked: 0, fire: (key, payload) => (listeners[key] || []).forEach((cb) => cb(payload)) }
  window.Capacitor = {
    isNativePlatform: () => true, getPlatform: () => 'ios',
    Plugins: {
      App: { addListener: add('App') },
      PushNotifications: {
        addListener: add('Push'),
        checkPermissions: async () => ({ receive: window.__native.permission }),
        requestPermissions: async () => { window.__native.asked++; window.__native.permission = 'granted'; return { receive: 'granted' } },
        register: async () => { window.__native.registered++; window.__native.fire('Push:registration', { value: 'ios-token-' + 'x'.repeat(40) }) },
      },
    },
  }
}

test('inside the app: push is asked for after the first message (not before), links and taps route in the app', { quick: true, timeout: 120000 }, async (t) => {
  t.allowErrors(/40[01]/)
  const seller = await t.user('app69seller'), buyer = await t.user('app69buyer')
  const lotId = await createLot(seller, { title: `E2E app69 ${t.run} ${t.project}${t.attempt} stool` })
  const bp = await t.page(buyer)
  await bp.context().addInitScript(FAKE_NATIVE)
  // The server has no push keys yet, so pretend it does: the app only asks when /api/config says push is on for this phone.
  await bp.route('**/api/config', async (route) => {
    const res = await route.fetch()
    const j = await res.json()
    await route.fulfill({ response: res, json: { ...j, push: { ios: true, android: false } } })
  })
  await goto(bp, t.base, '/item/' + lotId)
  await bp.getByRole('button', { name: 'Message seller' }).click()
  const box = bp.getByPlaceholder('Write a message...')
  await box.waitFor({ timeout: 20000 })
  await bp.waitForTimeout(1200)
  eq(await bp.getByRole('dialog', { name: /heads-up on your phone/i }).count(), 0, 'no prompt on arrival')
  eq(await bp.evaluate(() => window.__native.asked), 0, 'the system prompt has not been shown')
  await bp.waitForTimeout(4500) // the app reads /api/config a few seconds after it opens
  await box.fill('Is this still around?')
  await bp.getByRole('button', { name: 'Send', exact: true }).last().click()
  await bp.locator('.msg-bubble', { hasText: 'still around' }).waitFor({ timeout: 20000 })
  const sheet = bp.getByRole('dialog', { name: /heads-up on your phone/i })
  await sheet.waitFor({ timeout: 10000 })
  eq(await bp.evaluate(() => window.__native.asked), 0, 'our own sheet comes first')
  await sheet.getByRole('button', { name: 'Turn on notifications' }).click()
  await until(() => bp.evaluate(() => window.__native.registered), (n) => n > 0, { what: 'push register called' })
  eq(await bp.evaluate(() => window.__native.asked), 1)
  // The phone's token reached the server (a second register of the same token is harmless).
  const again = await call('/api/me/push-token', { method: 'POST', token: buyer.token, json: { platform: 'ios', token: 'ios-token-' + 'x'.repeat(40) } })
  eq(again.status, 200)
  // Never asked twice.
  await bp.getByPlaceholder('Write a message...').fill('Thanks!')
  await bp.getByRole('button', { name: 'Send', exact: true }).last().click()
  await bp.waitForTimeout(1500)
  eq(await bp.getByRole('dialog', { name: /heads-up on your phone/i }).count(), 0, 'not asked again')

  // A lot-ly.com link opened from outside lands on that page inside the app; other sites are ignored.
  await bp.evaluate(() => window.__native.fire('App:appUrlOpen', { url: 'https://evil.example/account/orders' }))
  await bp.waitForTimeout(400)
  ok(!/\/account\/orders/.test(new URL(bp.url()).pathname), 'foreign link ignored')
  await bp.evaluate(() => window.__native.fire('App:appUrlOpen', { url: 'https://lot-ly.com/help' }))
  await until(() => new URL(bp.url()).pathname, (p) => p === '/help', { what: 'app link routed to /help' })
  // Tapping a notification opens its page; a payload pointing off-site does nothing.
  await bp.evaluate(() => window.__native.fire('Push:pushNotificationActionPerformed', { notification: { data: { link: 'https://evil.example' } } }))
  await bp.waitForTimeout(300)
  eq(new URL(bp.url()).pathname, '/help')
  await bp.evaluate(() => window.__native.fire('Push:pushNotificationActionPerformed', { notification: { data: { link: '/account/messages' } } }))
  await until(() => new URL(bp.url()).pathname, (p) => p.startsWith('/account'), { what: 'tap routed to the account area' })
})
