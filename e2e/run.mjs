#!/usr/bin/env node
// Lot-ly end-to-end regression suite.
//   node run.mjs --base http://127.0.0.1:4190          # full suite against a local build (still talks to the API below)
//   node run.mjs --quick                               # production quick subset (what `npm run e2e:prod` runs)
// Needs E2E_ADMIN_TOKEN (an admin session) for seeding and teardown. See README.md.
import fs from 'node:fs'
import { BASE, API, ADMIN_TOKEN, QUICK, CLEANUP_ONLY, KEEP, RUN, CHROME } from './lib/config.mjs'
import { cleanup, status } from './lib/api.mjs'
import { runAll, summarize, registry } from './lib/harness.mjs'

for (const f of fs.readdirSync(new URL('./flows/', import.meta.url)).filter((f) => f.endsWith('.mjs')).sort()) {
  await import(new URL('./flows/' + f, import.meta.url))
}

if (!ADMIN_TOKEN) {
  console.error('E2E_ADMIN_TOKEN is not set. The suite seeds and removes qa-e2e-*@lot-ly.test accounts through the admin-only API.')
  process.exit(2)
}
if (!CHROME) { console.error('No Chrome/Chromium found. Set CHROME_PATH.'); process.exit(2) }

if (CLEANUP_ONLY) {
  const r = await cleanup('')
  console.log('cleanup (all qa-e2e accounts except the admin):', JSON.stringify(r))
  process.exit(0)
}

console.log(`e2e run ${RUN}  base=${BASE}  api=${API}  mode=${QUICK ? 'quick' : 'full'}  tests=${registry.length}`)
let results = []
let code = 0
try {
  results = await runAll()
  summarize(results)
  if (results.some((r) => r.status === 'fail')) code = 1
} finally {
  if (!KEEP) {
    const c = await cleanup(RUN)
    console.log('teardown:', JSON.stringify(c && { users: c.users, lots: c.lots, images: c.images }))
    const s = await status()
    console.log('qa-e2e rows left after teardown (admin account excluded by the runner):', JSON.stringify(s))
  }
}
process.exit(code)
