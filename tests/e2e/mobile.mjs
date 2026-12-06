import { chromium } from 'playwright-core'
import fs from 'fs'
import path from 'path'

const SITE = (process.env.LOTLY_BASE || 'https://lot-ly.com').replace(/\/$/, '')
const API = (process.env.LOTLY_API || 'https://lot-ly.com').replace(/\/$/, '')
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome'
const OUT = process.env.SHOT_DIR || path.join(process.cwd(), 'shots')
const TOKEN = process.env.LOTLY_TOKEN || ''
const VIEWPORTS = [
  { name: '375', width: 375, height: 812 },
  { name: '414', width: 414, height: 896 },
]

const report = []
const fails = []

const api = async (p, token, method = 'GET', body) => {
  const r = await fetch(API + p, {
    method,
    headers: { 'User-Agent': 'Mozilla/5.0', Authorization: token ? 'Bearer ' + token : undefined, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await r.text()
  try { return JSON.parse(text) } catch { return { _raw: text } }
}

const audit = async (page, label) => {
  const info = await page.evaluate(() => {
    const w = window.innerWidth
    const scrollWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)
    const overflowX = scrollWidth > w + 2
    const overflowing = []
    const isScrollChild = (el) => {
      let n = el
      while (n && n !== document.body) {
        const cs = getComputedStyle(n)
        if (/(auto|scroll)/.test(cs.overflowX) || /(auto|scroll)/.test(cs.overflow)) return true
        n = n.parentElement
      }
      return false
    }
    for (const el of document.querySelectorAll('body *')) {
      if (!(el instanceof HTMLElement)) continue
      const r = el.getBoundingClientRect()
      if (r.width < 2 || r.height < 2) continue
      if (r.right > w + 3 && r.left < w && !isScrollChild(el)) {
        overflowing.push({ tag: el.tagName, text: (el.innerText || '').trim().slice(0, 40), right: Math.round(r.right) })
      }
    }
    return { overflowX, scrollWidth, innerWidth: w, overflowing: overflowing.slice(0, 8) }
  })
  report.push({ label, ...info })
  if (info.overflowX) {
    fails.push(label)
    console.log('OVERFLOW  ' + label + `  scrollW=${info.scrollWidth} vs ${info.innerWidth}`)
  } else {
    console.log('OK        ' + label)
  }
  return info
}

const shot = async (page, vp, name) => {
  const dir = path.join(OUT, vp)
  fs.mkdirSync(dir, { recursive: true })
  await page.screenshot({ path: path.join(dir, name + '.png'), fullPage: false })
  await audit(page, `${vp}/${name}`)
}

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox'] })

const open = async (vp) => {
  const spec = VIEWPORTS.find((v) => v.name === vp)
  const ctx = await browser.newContext({
    viewport: { width: spec.width, height: spec.height },
    hasTouch: true,
    isMobile: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    deviceScaleFactor: 2,
  })
  if (TOKEN) await ctx.addInitScript((t) => localStorage.setItem('lotly-token', t), TOKEN)
  const page = await ctx.newPage()
  page.setDefaultTimeout(20000)
  return { ctx, page }
}

const pickPublic = async () => {
  const data = await api('/api/sitemap')
  const lots = data.lots || []
  const sellers = data.sellers || []
  let photoLot = lots[0] && lots[0].id
  for (const l of lots.slice(0, 30)) {
    const d = await api('/api/lots/' + l.id)
    const lot = d.lot || d
    const n = String(lot.image_keys || '').split(',').filter(Boolean).length
    if (n > 1) { photoLot = lot.id; break }
  }
  return { photoLot, sellerId: (sellers[0] && sellers[0].id) || null }
}

try {
  const pub = await pickPublic()
  for (const vp of VIEWPORTS.map((v) => v.name)) {
    const { ctx, page } = await open(vp)
    await page.goto(SITE + '/', { waitUntil: 'networkidle' })
    await page.waitForTimeout(600)
    await shot(page, vp, '01-home')

    const filtersBtn = page.getByRole('button', { name: 'Filters' })
    if (await filtersBtn.count()) {
      await filtersBtn.first().click()
      await page.getByRole('button', { name: 'Show results' }).waitFor({ timeout: 8000 })
      await shot(page, vp, '02-filters')
      await page.getByRole('button', { name: 'Show results' }).click()
      await page.waitForTimeout(200)
    }

    if (pub.photoLot) {
      await page.goto(SITE + '/item/' + pub.photoLot, { waitUntil: 'networkidle' })
      await page.waitForTimeout(500)
      await shot(page, vp, '03-item')
      const thumbs = page.locator('img[alt^="Photo "]')
      if (await thumbs.count() > 1) {
        await thumbs.nth(1).click().catch(() => {})
        await page.waitForTimeout(200)
      }
      await shot(page, vp, '04-gallery')
    }

    if (pub.sellerId) {
      await page.goto(SITE + '/seller/' + pub.sellerId, { waitUntil: 'networkidle' })
      await page.waitForTimeout(600)
      await shot(page, vp, '05-seller')
    }

    await page.goto(SITE + '/help', { waitUntil: 'domcontentloaded' })
    await page.waitForTimeout(300)
    await shot(page, vp, '12-help')

    if (TOKEN) {
      await page.goto(SITE + '/account', { waitUntil: 'networkidle' })
      await page.waitForTimeout(500)
      await shot(page, vp, '08-account')

      const shop = page.getByRole('button', { name: /Add several to cart|Shop bundle/i })
      // bundle from a seller page if available
      if (pub.sellerId) {
        await page.goto(SITE + '/seller/' + pub.sellerId, { waitUntil: 'networkidle' })
        await page.waitForTimeout(400)
        if (await shop.count()) {
          await shop.first().click()
          await page.getByRole('button', { name: /View cart|Checkout bundle/i }).waitFor({ timeout: 8000 }).catch(() => {})
          await shot(page, vp, '06-bundle')
          const co = page.getByRole('button', { name: /View cart|Checkout bundle/i })
          if (await co.count() && await co.isEnabled()) {
            await co.click()
            await page.waitForSelector('text=Checkout', { timeout: 8000 })
            await page.waitForTimeout(400)
            await shot(page, vp, '07-checkout')
            await page.locator('button:has-text("×")').first().click().catch(() => {})
          }
        }
      }

      await page.goto(SITE + '/account/messages', { waitUntil: 'networkidle' })
      await page.waitForTimeout(400)
      const thread = page.locator('text=/^[A-Za-z]/').first()
      // open first conversation card if any
      const cards = page.locator('div[style*="cursor: pointer"]')
      if (await cards.count()) await cards.first().click().catch(() => {})
      await page.waitForTimeout(400)
      await shot(page, vp, '09-messages')

      await page.goto(SITE + '/account/notifications', { waitUntil: 'networkidle' })
      await page.waitForTimeout(400)
      await shot(page, vp, '10-notifications')

      await page.goto(SITE + '/', { waitUntil: 'domcontentloaded' })
      await page.waitForTimeout(300)
      await page.getByText('Sell', { exact: true }).last().click()
      await page.getByText('List an item').waitFor({ timeout: 8000 })
      await shot(page, vp, '11-sell')
    }

    await ctx.close()
  }
} catch (e) {
  console.error('CAPTURE ERROR', e)
  fails.push('script: ' + e.message)
  report.push({ label: 'error', error: String(e.stack || e) })
}

fs.mkdirSync(OUT, { recursive: true })
fs.writeFileSync(path.join(OUT, 'audit.json'), JSON.stringify(report, null, 2))
await browser.close()
console.log(`\n==== MOBILE ${fails.length ? 'FAILED ' + fails.length : 'passed'} (${report.length} screens) ====`)
process.exit(fails.length ? 1 : 0)
