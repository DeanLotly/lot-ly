import fs from 'node:fs'
import { createRequire } from 'node:module'
import { test } from '../lib/harness.mjs'

const require = createRequire(import.meta.url)
const axePath = require.resolve('axe-core/axe.min.js')
const axeSource = fs.readFileSync(axePath, 'utf8')

async function runAxe(page) {
  await page.evaluate(axeSource)
  return page.evaluate(async () => {
    const r = await window.axe.run(document, { resultTypes: ['violations'] })
    return r.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.length,
      samples: v.nodes.slice(0, 3).map((n) => (n.target || []).join(' ')),
      detail: v.id === 'color-contrast' ? v.nodes.map((n) => (n.html || '').slice(0, 90) + ' => ' + ((n.any && n.any[0] && n.any[0].message) || '').slice(0, 110)) : [],
    }))
  })
}

function format(violations) {
  return violations.map((v) => `${v.impact}:${v.id} (${v.nodes}) ${v.samples.join('; ')}` + (process.env.AXE_DETAIL && v.detail.length ? '\n    ' + v.detail.join('\n    ') : '')).join(' | ')
}

test('axe-core: key pages have no serious or critical violations', { quick: true, quickMobile: true, timeout: 120000 }, async (t) => {
  const member = await t.user('axe')
  const page = await t.page(member)
  const serious = []

  const visit = async (label, path, waitFor) => {
    await page.goto(t.base + path, { waitUntil: 'domcontentloaded', timeout: 30000 })
    if (waitFor) await page.locator(waitFor).first().waitFor({ timeout: 15000 }).catch(() => {})
    else await t.sleep(800)
    const violations = await runAxe(page)
    const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    t.note(`${label}: ${violations.length} violation${violations.length === 1 ? '' : 's'}` + (violations.length ? ' — ' + format(violations) : ''))
    if (bad.length) serious.push(`${label} ${format(bad)}`)
  }

  await visit('home', '/', 'h1, .hero-title, #hearth-market, .lot-card')
  await visit('help', '/help', 'h1')
  // Production has the demo shop "priya"; a local database has none, so a local run checks the member's own shop instead.
  await visit('shop', '/shop/' + (process.env.E2E_LOCAL_IMAGES ? encodeURIComponent(member.username || member.id) : 'priya'), 'h1')

  await page.goto(t.base + '/', { waitUntil: 'domcontentloaded', timeout: 30000 })
  const card = page.locator('.lot-card').first()
  if (await card.count()) {
    await card.click()
    await page.locator('.lot-detail-overlay, [role="dialog"]').first().waitFor({ timeout: 10000 }).catch(() => {})
    await t.sleep(500)
    const violations = await runAxe(page)
    const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    t.note('item overlay: ' + (violations.length ? format(violations) : '0 violations'))
    if (bad.length) serious.push('item overlay ' + format(bad))
    await page.keyboard.press('Escape')
  }

  await visit('notifications', '/account/notifications', 'table, h2')

  if (serious.length) throw new Error('Serious or critical axe violations: ' + serious.join(' || '))
})

// Feature 40 follow-up: the seller-only surfaces (dashboard with sales breakdown and price nudge, owner's item page with the
// sold-price chart) are checked with real data. Every violation is reported; serious or critical ones fail the test.
test('axe-core: seller dashboard and owner item page', { timeout: 180000 }, async (t) => {
  const { createLot, buyNow } = await import('../lib/api.mjs')
  const seller = await t.user('axeseller'), comps = await t.user('axecomps'), buyer = await t.user('axebuyer')
  const word = 'zaxe' + t.run.replace(/[^a-z0-9]+/g, '').slice(0, 6) + t.project[0] + t.attempt
  const mk = (who, price) => createLot(who, { title: `${word} ${word}x teapot`, brand: 'Zaxebrand' + word, starting_bid: price })
  for (const p of [2000, 2400, 2600, 3000, 2800]) await buyNow(buyer, await mk(comps, p))
  const high = await mk(seller, 9000)
  await buyNow(buyer, await createLot(seller, { title: `E2E axe sale ${t.run}`, starting_bid: 1500 }))
  const page = await t.page(seller)
  const serious = []
  const check = async (label) => {
    const violations = await runAxe(page)
    const bad = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    t.note(`${label}: ${violations.length ? format(violations) : '0 violations'}`)
    if (bad.length) serious.push(`${label} ${format(bad)}`)
  }
  await page.goto(t.base + '/item/' + high, { waitUntil: 'domcontentloaded', timeout: 30000 })
  await page.locator('figure.sold-chart').first().waitFor({ timeout: 25000 })
  await page.getByRole('region', { name: /^Price above market/ }).waitFor({ timeout: 15000 })
  await check('owner item page')
  await page.locator('figure.sold-chart').getByRole('button', { name: 'Show as table' }).click()
  await check('owner item page, table shown')
  for (let i = 0; i < 5; i++) {
    await page.goto(t.base + '/account/dashboard', { waitUntil: 'domcontentloaded', timeout: 30000 })
    await page.locator('section.sales-breakdown tfoot').waitFor({ timeout: 20000 })
    if (await page.locator('section[aria-labelledby="price-nudges-h"]').waitFor({ timeout: 10000 }).then(() => true, () => false)) break
    await t.sleep(8000) // comparable pools are reused for up to 30 s per worker instance
  }
  await check('seller dashboard')
  if (serious.length) throw new Error('Serious or critical axe violations: ' + serious.join(' || '))
})
