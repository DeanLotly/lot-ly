#!/usr/bin/env node
// One-time helper: creates a throwaway qa-e2e-admin-*@lot-ly.test account, grants it admin in D1 and
// writes its session to e2e/.admin.json (mode 600, gitignored). Export the token for the suite with:
//   export E2E_ADMIN_TOKEN=$(node -p "require('./.admin.json').token")
// Needs CLOUDFLARE_API_TOKEN in the environment and wrangler on PATH (or WRANGLER=/path/to/wrangler).
// The token is never printed.
import { writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'

const API = (process.env.E2E_API || 'https://lot-ly.com').replace(/\/$/, '')
const run = Date.now().toString(36)
const email = `qa-e2e-admin-${run}@lot-ly.test`
const password = 'Qa1!' + randomBytes(9).toString('hex')
const r = await fetch(API + '/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(process.env.LOTLY_QA_KEY ? { 'X-Lotly-QA': process.env.LOTLY_QA_KEY } : {}) }, body: JSON.stringify({ email, password, name: 'E2E Admin' }) })
const d = await r.json()
if (!d.token) throw new Error('register failed: ' + JSON.stringify(d).slice(0, 200))
const qa = process.env.LOTLY_QA_KEY ? { 'X-Lotly-QA': process.env.LOTLY_QA_KEY } : {}
// Same as seedUser: skip the first-login feed sheet so it does not cover admin pages in the suite.
const pref = await fetch(API + '/api/me/feed-prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + d.token, ...qa }, body: JSON.stringify({ skipped: true }) })
if (!pref.ok) throw new Error('could not skip feed onboarding for the e2e admin')
const sql = `UPDATE users SET is_admin = 1 WHERE id = '${d.user.id}' AND email = '${email}';`
const q = spawnSync(process.env.WRANGLER || 'wrangler', ['d1', 'execute', 'lot-ly-db', '--remote', '--command', sql], { cwd: new URL('../api/', import.meta.url).pathname, encoding: 'utf8' })
if (q.status !== 0) throw new Error('grant failed: ' + (q.stderr || '').slice(-300))
writeFileSync(new URL('./.admin.json', import.meta.url), JSON.stringify({ id: d.user.id, email, token: d.token, run }, null, 2), { mode: 0o600 })
console.log('admin account ready:', email, '(retire it afterwards: node run.mjs --cleanup-only; then delete the user in D1)')
