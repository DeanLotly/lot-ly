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
    }))
  })
}

function format(violations) {
  return violations.map((v) => `${v.impact}:${v.id} (${v.nodes}) ${v.samples.join('; ')}`).join(' | ')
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
  await visit('shop', '/shop/priya', 'h1')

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
