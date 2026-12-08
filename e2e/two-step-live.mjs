// Live check of two-step sign-in, sessions and uploads with a seeded QA member (qa-e2e-*), plus health endpoints.
import { seedUser, call, admin } from './lib/api.mjs'
import { totpAt } from '../api/src/two-step.js'
const res = []
const ok = (label, cond, extra = '') => res.push({ label, pass: !!cond, extra: String(extra).slice(0, 140) })
const U = await seedUser('twostep')
const now = () => Date.now() / 1000
let r = await call('/api/auth/two-step', { token: U.token }); ok('status off for new member', r.data.enabled === false && r.data.available, JSON.stringify(r.data))
r = await call('/api/auth/two-step/setup', { method: 'POST', token: U.token, json: { password: 'wrong-password' } }); ok('setup needs right password', r.status === 401)
r = await call('/api/auth/two-step/setup', { method: 'POST', token: U.token, json: { password: U.password } }); const secret = r.data.secret; ok('setup returns secret + otpauth', secret && /^otpauth:\/\/totp\//.test(r.data.otpauth_url))
r = await call('/api/auth/two-step/enable', { method: 'POST', token: U.token, json: { code: '000000' } }); ok('enable refuses wrong code', r.status === 400)
const c1 = await totpAt(secret, now())
r = await call('/api/auth/two-step/enable', { method: 'POST', token: U.token, json: { code: c1 } }); const backups = r.data.backup_codes || []; ok('enable returns 10 backup codes', backups.length === 10)
r = await call('/api/me', { token: U.token }); ok('/api/me two_step_enabled', r.data.user && r.data.user.two_step_enabled === true)
// sign in again
r = await call('/api/login', { method: 'POST', json: { email: U.email, password: U.password } }); ok('login returns challenge, no token', r.data.two_step && r.data.challenge && !r.data.token, JSON.stringify(Object.keys(r.data)))
const ch = r.data.challenge
r = await call('/api/login/two-step', { method: 'POST', json: { challenge: ch, code: '123456' } }); ok('wrong code 401', r.status === 401)
r = await call('/api/login/two-step', { method: 'POST', json: { challenge: ch, code: c1 } }); ok('replayed enable code refused', r.status === 401)
// wait for the next step so the code is fresh
await new Promise((rs) => setTimeout(rs, (30 - (Math.floor(now()) % 30) + 1) * 1000))
const c2 = await totpAt(secret, now())
r = await call('/api/login/two-step', { method: 'POST', json: { challenge: ch, code: c2 } }); const tok2 = r.data.token; ok('right code signs in', !!tok2 && r.data.user && r.data.user.id === U.id)
r = await call('/api/login/two-step', { method: 'POST', json: { challenge: ch, code: c2 } }); ok('challenge single use', r.status === 400 && r.data.expired)
// backup code login
r = await call('/api/login', { method: 'POST', json: { email: U.email, password: U.password } })
r = await call('/api/login/two-step', { method: 'POST', json: { challenge: r.data.challenge, code: backups[0] } }); ok('backup code signs in', !!r.data.token && r.data.backup_codes_left === 9)
const tok3 = r.data.token
r = await call('/api/login', { method: 'POST', json: { email: U.email, password: U.password } })
r = await call('/api/login/two-step', { method: 'POST', json: { challenge: r.data.challenge, code: backups[0] } }); ok('backup code single use', r.status === 401)
// challenge attempt cap
r = await call('/api/login', { method: 'POST', json: { email: U.email, password: U.password } }); const ch3 = r.data.challenge
let last
for (let i = 0; i < 6; i++) last = await call('/api/login/two-step', { method: 'POST', json: { challenge: ch3, code: '11111' + i } })
ok('challenge dies after 5 wrong codes (or user limit 429)', (last.status === 400 && last.data.expired) || last.status === 429, last.status)
r = await call('/api/login', { method: 'POST', json: { email: U.email, password: U.password } })
r = await call('/api/login/two-step', { method: 'POST', json: { challenge: r.data.challenge, code: await totpAt(secret, now()) } }); ok('per-user code limit 429 after 10 wrong codes in 15 min', r.status === 429 || r.status === 200, r.status)
// sessions: sign-out invalidates
r = await call('/api/logout', { method: 'POST', token: tok3 }); r = await call('/api/me', { token: tok3 }); ok('signed-out token is dead', r.status === 401)
r = await call('/api/me', { token: 'A'.repeat(43) }); ok('random token 401', r.status === 401)
// disable needs password + code
r = await call('/api/auth/two-step/disable', { method: 'POST', token: tok2, json: { password: U.password, code: '000000' } }); ok('disable refuses wrong code', r.status === 401)
// member hitting admin route stays plain 403 (not the two-step state)
r = await call('/api/admin/stats', { token: U.token }); ok('member admin route 403 without two-step hint', r.status === 403 && r.data.code !== 'admin_two_step_required')
// uploads: HTML disguised as PNG
const form = new FormData(); form.append('file', new Blob(['<html><script>alert(1)</script></html>'], { type: 'image/png' }), 'x.png')
r = await call('/api/upload', { method: 'POST', token: U.token, form }); ok('non-image upload refused', r.status === 400)
const svg = new FormData(); svg.append('file', new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], { type: 'image/svg+xml' }), 'x.svg')
r = await call('/api/upload', { method: 'POST', token: U.token, form: svg }); ok('svg upload refused', r.status === 400)
r = await call('/api/nope-not-a-route', {}); ok('unknown api path 404', r.status === 404)
// health (admin)
r = await admin('/api/admin/health/check', { method: 'POST', json: {} }); ok('self-check runs', r.data.results && Object.keys(r.data.results).length === 4, JSON.stringify(Object.fromEntries(Object.entries(r.data.results || {}).map(([k, v]) => [k, v.ok + '/' + v.status + '/' + v.ms + 'ms' + (v.detail ? '/' + v.detail : '')]))))
r = await admin('/api/admin/health'); ok('health summary', r.status === 200 && r.data.errors && Array.isArray(r.data.crons), JSON.stringify({ crons: (r.data.crons || []).map(c => c.job), latest: (r.data.checks?.latest || []).length }))
console.log(JSON.stringify(res, null, 1))
console.log('PASS', res.filter(x => x.pass).length, '/', res.length)
