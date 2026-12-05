#!/usr/bin/env node
/**
 * Lot-ly smoke test. Run after every site and API deploy, and against
 * `vite preview` before each deploy.
 *
 *   node scripts/smoke.mjs
 *   node scripts/smoke.mjs --base http://127.0.0.1:4173
 *   SMOKE_BASE=... SMOKE_API=... CHROME_PATH=... node scripts/smoke.mjs
 *
 * Exits 1 on failure. Does not roll back; on a production failure, run
 * `wrangler rollback --name yellow-scene-5a2b` and/or
 * `wrangler rollback --name lot-ly-api`, then fix and redeploy.
 */
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const fail = (msg) => { console.error('SMOKE FAIL:', msg); process.exitCode = 1 }
const ok = (msg) => { console.log('SMOKE OK:  ', msg) }

function arg(name, fallback) {
  const i = process.argv.indexOf(name)
  if (i >= 0 && process.argv[i + 1]) return process.argv[i + 1]
  return fallback
}

const SITE = (arg('--base', process.env.SMOKE_BASE || 'https://lot-ly.com')).replace(/\/$/, '')
const API = (arg('--api', process.env.SMOKE_API || SITE)).replace(/\/$/, '')
const CHROME = process.env.CHROME_PATH || process.env.CHROMIUM_PATH || [
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].find((p) => { try { return fs.existsSync(p) } catch { return false } })

function playwrightChromium(mod) {
  if (!mod) return null
  return mod.chromium || (mod.default && mod.default.chromium) || null
}

async function loadPlaywright() {
  const require = createRequire(path.join(__dirname, 'smoke.mjs'))
  const candidates = [
    process.env.PLAYWRIGHT_MODULE,
    'playwright-core',
    'playwright',
    path.resolve(__dirname, '../node_modules/playwright-core'),
    path.resolve(__dirname, '../frontend/node_modules/playwright-core'),
    path.resolve(__dirname, '../../lot-ly-notes/uitest/node_modules/playwright-core'),
  ].filter(Boolean)
  const errors = []
  for (const c of candidates) {
    try {
      let mod
      try { mod = require(c) } catch {
        const pkg = (c.endsWith('.js') || c.endsWith('.mjs')) ? c : path.join(c, 'index.js')
        if (fs.existsSync(pkg)) mod = await import(pathToFileURL(pkg).href)
        else if (c.startsWith('/') || c.startsWith('.')) mod = await import(pathToFileURL(c).href)
        else throw new Error('not found')
      }
      const chromium = playwrightChromium(mod)
      if (!chromium) throw new Error('module loaded but has no chromium export')
      return { chromium }
    } catch (err) {
      errors.push(`${c}: ${err.message}`)
    }
  }
  throw new Error('Could not load playwright-core. Install it or set PLAYWRIGHT_MODULE / NODE_PATH.\n' + errors.join('\n'))
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json', ...(process.env.LOTLY_QA_KEY ? { 'X-Lotly-QA': process.env.LOTLY_QA_KEY } : {}) }, redirect: 'follow' })
  const text = await res.text()
  let body
  try { body = JSON.parse(text) } catch { body = text }
  return { ok: res.ok, status: res.status, body, url }
}

async function checkApi() {
  const checks = []
  const lots = await fetchJson(API + '/api/lots')
  if (!lots.ok) {
    fail(`GET /api/lots HTTP ${lots.status}`)
  } else {
    const items = lots.body.lots || lots.body.items || (Array.isArray(lots.body) ? lots.body : [])
    if (!items.length) fail('GET /api/lots returned no listings')
    else {
      const first = items[0]
      if (!first.id || !first.title) fail('GET /api/lots items missing id/title')
      else ok(`GET /api/lots (${items.length} listings, first “${first.title}”)`)
      checks.push({ lots: items })
      const one = await fetchJson(API + '/api/lots/' + encodeURIComponent(first.id))
      if (!one.ok) fail(`GET /api/lots/:id HTTP ${one.status}`)
      else if (!(one.body.lot || one.body.id || one.body.title)) fail('GET /api/lots/:id missing lot payload')
      else ok(`GET /api/lots/${first.id}`)
    }
  }

  const suggest = await fetchJson(API + '/api/search/suggest?q=wood')
  if (!suggest.ok) fail(`GET /api/search/suggest HTTP ${suggest.status}`)
  else ok('GET /api/search/suggest?q=wood')

  const config = await fetchJson(API + '/api/config')
  if (!config.ok) fail(`GET /api/config HTTP ${config.status}`)
  else ok('GET /api/config')

  return (checks[0] && checks[0].lots) || []
}

async function browse(chromium, lots, viewport, label) {
  const browser = await chromium.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  })
  const ctx = await browser.newContext({
    viewport,
    userAgent: label === 'mobile'
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
      : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36',
  })
  const page = await ctx.newPage()
  const consoleErrors = []
  const exceptions = []
  const thirdPartyImages = []
  // Listings no longer use third-party image hosts; any request to Unsplash/Pexels fails the smoke check.
  const ignoredNet = /favicon|apple-touch-icon|manifest\.webmanifest|robots\.txt|\/sw\.js|static\.cloudflareinsights\.com|beacon\.min\.js/i
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return
    const loc = msg.location() && msg.location().url || ''
    const text = msg.text() || ''
    if (ignoredNet.test(loc) || ignoredNet.test(text)) return
    consoleErrors.push(text + (loc ? ' @' + loc : ''))
  })
  page.on('request', (req) => { if (/unsplash\.com|pexels\.com/i.test(req.url())) thirdPartyImages.push(req.url().slice(0, 100)) })
  page.on('pageerror', (err) => {
    exceptions.push(String(err && err.message ? err.message : err))
  })
  page.on('response', (res) => {
    const url = res.url()
    const st = res.status()
    if (st < 400) return
    if (ignoredNet.test(url)) return
    const type = res.request().resourceType()
    if (['document', 'script', 'stylesheet', 'fetch', 'xhr'].includes(type) || url.includes('/api/')) {
      consoleErrors.push(type + ' HTTP ' + st + ' ' + url)
    }
  })

  try {
    const res = await page.goto(SITE + '/', { waitUntil: 'domcontentloaded', timeout: 45000 })
    if (!res || !res.ok()) fail(`${label} home HTTP ${res ? res.status() : 'no response'}`)
    const title = (lots[0] && lots[0].title) || 'FEATURED'
    // Wait for listing card photos, not just any "$" on the page (the footer
    // mentions a fee) and not just the first paint of the hero.
    await page.waitForFunction(() => {
      const root = document.getElementById('root')
      if (!root) return false
      const cards = root.querySelectorAll('.lot-card img, .hearth-rail-card img, article img')
      return cards.length >= 3
    }, { timeout: 20000 })

    const stats = await page.evaluate(() => {
      const root = document.getElementById('root')
      const text = (root && root.innerText) || ''
      const imgs = root ? [...root.querySelectorAll('.lot-card img, .hearth-rail-card img, article img, img')] : []
      const cardImgs = root ? [...root.querySelectorAll('.lot-card img, .hearth-rail-card img, article img')] : []
      const count = cardImgs.length || imgs.length
      const broken = (cardImgs.length ? cardImgs : imgs).filter((img) => img.naturalWidth === 0 && img.complete && img.src).map((img) => img.src)
      return {
        hasRoot: !!root,
        rootTextLen: text.trim().length,
        imgCount: count,
        broken,
        hasFeatured: text.includes('FEATURED'),
        blank: !text.trim() || getComputedStyle(root || document.body).backgroundColor === 'rgba(0, 0, 0, 0)' && text.trim().length < 20,
      }
    })
    if (!stats.hasRoot) fail(`${label} missing #root`)
    else if (stats.imgCount < 3 && !stats.hasFeatured) fail(`${label} home did not render listing cards (imgs=${stats.imgCount})`)
    else ok(`${label} home rendered cards (${stats.imgCount} images)`)

    // Open the first listing card (featured hero or first grid card)
    const opened = await page.evaluate((t) => {
      const root = document.getElementById('root')
      if (!root) return false
      const nodes = [...root.querySelectorAll('div, button, a, article')]
      const hit = nodes.find((el) => (el.innerText || '').split('\n')[0].includes(t) && el.innerText.length < 400)
        || nodes.find((el) => (el.innerText || '').includes(t) && el.onclick)
      if (hit) { hit.click(); return true }
      return false
    }, title)
    if (!opened) {
      // fallback: go directly to the item URL
      if (lots[0] && lots[0].id) await page.goto(SITE + '/item/' + lots[0].id, { waitUntil: 'domcontentloaded', timeout: 20000 })
    }
    await page.waitForFunction((t) => (document.getElementById('root')?.innerText || '').includes(t), title, { timeout: 15000 })
    const listingText = await page.evaluate(() => (document.getElementById('root')?.innerText || ''))
    const hasAction = /Buy|Bid|Offer|Add to watchlist|Watch|Message|Price|\$/.test(listingText)
    if (!hasAction) fail(`${label} listing page missing expected content for “${title}”`)
    else ok(`${label} opened listing “${title}”`)

    if (thirdPartyImages.length) fail(`${label} loaded third-party images: ${thirdPartyImages.slice(0, 3).join(' | ')}`)
    else ok(`${label} no third-party image requests`)
    if (exceptions.length) fail(`${label} uncaught exception: ${exceptions.join(' | ')}`)
    if (consoleErrors.length) fail(`${label} console error: ${consoleErrors.join(' | ')}`)
    if (!exceptions.length && !consoleErrors.length) ok(`${label} no console errors or uncaught exceptions`)
  } catch (err) {
    fail(`${label} ${err && err.message ? err.message : err}`)
  } finally {
    await browser.close()
  }
}

const lots = await checkApi()
if (!CHROME) {
  fail('No Chrome/Chromium binary found (set CHROME_PATH)')
} else {
  ok('Chrome: ' + CHROME)
  const { chromium } = await loadPlaywright()
  await browse(chromium, lots, { width: 1440, height: 900 }, 'desktop')
  await browse(chromium, lots, { width: 390, height: 844 }, 'mobile')
}

if (process.exitCode) {
  console.error('\nSmoke failed. If this was a production deploy, roll back immediately:')
  console.error('  wrangler rollback --name yellow-scene-5a2b -y -m "smoke failed"')
  console.error('  wrangler rollback --name lot-ly-api -y -m "smoke failed"')
  process.exit(1)
}
console.log('\nAll smoke checks passed for', SITE)
