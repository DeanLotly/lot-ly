// A very small test harness: registry, per-test browser context, console/request error capture,
// retry-once flake detection, artifacts on failure, and a summary.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { BASE, API, QA_KEY, CHROME, NOISE, VIEWPORTS, MOBILE_UA, ARTIFACTS, QUICK, ONLY, PROJECTS, RETRIES, VERBOSE, RUN } from './config.mjs'
import { seedUser } from './api.mjs'

const require = createRequire(import.meta.url)
const { chromium } = require('playwright-core')

export const registry = []
/**
 * test(name, opts, fn)
 *   opts.quick       include in `npm run e2e:prod` (desktop)
 *   opts.quickMobile also include the mobile run in quick mode
 *   opts.projects    ['desktop','mobile'] (default both)
 *   opts.sw          allow the service worker (default: blocked)
 *   opts.timeout     ms (default 90s)
 */
export const test = (name, opts, fn) => {
  if (typeof opts === 'function') { fn = opts; opts = {} }
  registry.push({ name, opts: { projects: ['desktop', 'mobile'], timeout: 90000, ...opts }, fn })
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)

async function installProbes(ctx) {
  await ctx.addInitScript(() => {
    window.__cls = 0
    window.__shifts = []
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (!e.hadRecentInput) {
            window.__cls += e.value
            window.__shifts.push({ v: e.value, t: Math.round(e.startTime), n: (e.sources || []).slice(0, 2).map((s) => (s.node && (s.node.className || s.node.nodeName) || '').toString().slice(0, 40)) })
          }
        }
      }).observe({ type: 'layout-shift', buffered: true })
    } catch (e) { /* unsupported */ }
  })
}

export async function runAll() {
  fs.mkdirSync(ARTIFACTS, { recursive: true })
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-dev-shm-usage'] })
  const results = []
  try {
    for (const project of PROJECTS) {
      const chosen = registry.filter((t) => t.opts.projects.includes(project)
        && (!QUICK || (t.opts.quick && (project === 'desktop' || t.opts.quickMobile)))
        && (!ONLY || t.name.toLowerCase().includes(ONLY.toLowerCase())))
      for (const t of chosen) results.push(await runOne(browser, project, t))
    }
  } finally {
    await browser.close()
  }
  return results
}

async function runOne(browser, project, t) {
  const label = `${project.padEnd(7)} ${t.name}`
  const res = { project, name: t.name, status: 'fail', attempts: 0, ms: 0, error: '', notes: [] }
  const started = Date.now()
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    res.attempts = attempt + 1
    const outcome = await attemptOnce(browser, project, t, attempt)
    res.notes = outcome.notes
    if (outcome.ok) { res.status = attempt === 0 ? 'pass' : 'flaky'; res.error = attempt === 0 ? '' : res.error; break }
    res.error = outcome.error
    if (outcome.skip) { res.status = 'skip'; break }
    if (VERBOSE) console.log('  attempt', attempt + 1, 'failed:', outcome.error.split('\n').slice(0, 8).join('\n    '))
  }
  res.ms = Date.now() - started
  const mark = { pass: 'PASS ', flaky: 'FLAKY', fail: 'FAIL ', skip: 'SKIP ' }[res.status]
  console.log(`${mark} ${label} (${(res.ms / 1000).toFixed(1)}s${res.attempts > 1 ? `, ${res.attempts} attempts` : ''})`)
  if (res.status === 'fail' || res.status === 'flaky') console.log('      ' + res.error.split('\n').slice(0, 4).join('\n      '))
  for (const n of res.notes) console.log('      note: ' + n)
  return res
}

async function attemptOnce(browser, project, t, attempt = 0) {
  const vp = VIEWPORTS[project]
  const mobile = project === 'mobile'
  const contexts = []
  const pages = []
  const errors = []
  const allow = []
  const notes = []
  const makeContext = async (token) => {
    const ctx = await browser.newContext({
      viewport: vp, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile,
      userAgent: mobile ? MOBILE_UA : undefined, serviceWorkers: t.opts.sw ? 'allow' : 'block',
      permissions: ['clipboard-read', 'clipboard-write'],
    })
    if (QA_KEY) {
      const apiOrigin = new URL(API).origin
      await ctx.route((u) => u.origin === apiOrigin && u.pathname.startsWith('/api/'), (route) => route.continue({ headers: { ...route.request().headers(), 'x-lotly-qa': QA_KEY } }))
    }
    await installProbes(ctx)
    await ctx.addInitScript(() => { try { localStorage.setItem('lotly-pwa-hint-dismissed', '1') } catch {} })
    if (token) await ctx.addInitScript((tk) => { try { localStorage.setItem('lotly-token', tk) } catch {} }, token)
    contexts.push(ctx)
    return ctx
  }
  const watch = (page, who) => {
    page.on('pageerror', (e) => errors.push(`[${who}] pageerror: ${e.message}`))
    page.on('console', (m) => {
      if (m.type() !== 'error') return
      const loc = m.location() && m.location().url ? ' @' + m.location().url.slice(0, 160) : ''
      errors.push(`[${who}] console: ${m.text().slice(0, 240)}${loc}`)
    })
    page.on('requestfailed', (r) => errors.push(`[${who}] requestfailed: ${r.failure() && r.failure().errorText} ${r.url().slice(0, 140)}`))
  }
  const ctx0 = await makeContext()
  const t0 = {
    project, mobile, attempt, base: BASE, run: RUN, viewport: vp, notes,
    /** Seed a throwaway member (admin-only endpoint). */
    user: (label, opts) => seedUser(attempt ? `${label}-r${attempt}` : label, opts),
    /** Open a page; pass a user to start signed in. */
    async page(user, who = user ? user.name : 'anon') {
      const ctx = user ? await makeContext(user.token) : ctx0
      const page = await ctx.newPage()
      watch(page, who)
      pages.push(page)
      return page
    },
    allowErrors: (re) => allow.push(re),
    note: (s) => notes.push(s),
    sleep,
    async cls(page) {
      await sleep(600)
      return page.evaluate(() => ({ cls: window.__cls || 0, shifts: window.__shifts || [] }))
    },
  }
  try {
    await Promise.race([
      t.fn(t0),
      new Promise((_, rej) => setTimeout(() => rej(new Error(`timeout after ${t.opts.timeout}ms`)), t.opts.timeout)),
    ])
    const real = errors.filter((e) => !NOISE.some((re) => re.test(e)) && !allow.some((re) => re.test(e)))
    if (real.length) throw new Error('unexpected console/network errors:\n  ' + [...new Set(real)].slice(0, 6).join('\n  '))
    return { ok: true, notes }
  } catch (e) {
    if (e && e.skip) return { ok: false, skip: true, error: e.message, notes }
    try {
      const file = path.join(ARTIFACTS, `${project}-${slug(t.name)}.png`)
      const last = pages[pages.length - 1]
      if (last) await last.screenshot({ path: file, fullPage: false })
    } catch { /* page may be closed */ }
    return { ok: false, error: String(e && e.stack ? e.stack.split('\n').slice(0, 6).join('\n') : e), notes }
  } finally {
    for (const c of contexts) { try { await c.close() } catch {} }
  }
}

export const skip = (why) => { const e = new Error(why); e.skip = true; throw e }

export function summarize(results) {
  const by = (s) => results.filter((r) => r.status === s)
  const line = (project) => {
    const rs = results.filter((r) => r.project === project)
    return rs.length ? `${project}: ${rs.filter((r) => r.status === 'pass' || r.status === 'flaky').length}/${rs.length} passed` : null
  }
  console.log('\n' + '='.repeat(60))
  for (const p of PROJECTS) { const l = line(p); if (l) console.log(l) }
  console.log(`total ${results.length}  pass ${by('pass').length}  flaky ${by('flaky').length}  fail ${by('fail').length}  skip ${by('skip').length}`)
  if (by('flaky').length) console.log('flaky: ' + by('flaky').map((r) => `${r.project}/${r.name}`).join('; '))
  if (by('fail').length) console.log('FAILED: ' + by('fail').map((r) => `${r.project}/${r.name}`).join('; '))
  fs.writeFileSync(path.join(ARTIFACTS, 'results.json'), JSON.stringify({ run: RUN, base: BASE, quick: QUICK, results }, null, 2))
}
