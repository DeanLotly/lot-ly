import { test } from '../lib/harness.mjs'
import { createLot } from '../lib/api.mjs'
import { goto, ok, overflow } from '../lib/ui.mjs'

const WIDTHS = [390, 768, 1024, 1280]
// Layout-shift budget per key page. Anything above 0.05 is a real visible jump.
const CLS_BUDGET = 0.05

async function sweep(t, page, pages, label) {
  const bad = []
  const report = []
  for (const w of WIDTHS) {
    await page.setViewportSize({ width: w, height: w < 600 ? 844 : 900 })
    for (const path of pages) {
      await goto(page, t.base, path, { signedIn: undefined })
      await page.waitForLoadState('load').catch(() => {})
      const { cls, shifts } = await t.cls(page)
      const o = await overflow(page)
      report.push(`${w}px ${path} cls=${cls.toFixed(4)} over=${o.over}`)
      if (o.over > 1) bad.push(`${label}: horizontal overflow ${o.over}px at ${w}px on ${path} ${JSON.stringify(o.wide)}`)
      if (cls > CLS_BUDGET) bad.push(`${label}: CLS ${cls.toFixed(4)} at ${w}px on ${path} ${JSON.stringify(shifts.slice(0, 3))}`)
    }
  }
  t.note(report.join(' | '))
  return bad
}

test('no horizontal overflow at 390/768/1024/1280 and no CLS spikes on public pages', { quick: true, projects: ['desktop'] }, async (t) => {
  const seller = await t.user('layoutseller')
  const lotId = await createLot(seller, { title: `E2E Layout lamp ${t.run}`, starting_bid: 5000 })
  const page = await t.page()
  const bad = await sweep(t, page, ['/', '/search?q=lamp', '/shop/' + seller.username, '/item/' + lotId, '/help', '/help/buying/fees-at-checkout'], 'public')
  ok(bad.length === 0, '\n' + bad.join('\n'))
})

test('no horizontal overflow and no CLS spikes on signed-in account pages', { projects: ['desktop'] }, async (t) => {
  const user = await t.user('layoutuser')
  const page = await t.page(user)
  const bad = await sweep(t, page, ['/account', '/account/orders', '/account/listings', '/account/wallet', '/account/messages', '/account/offers', '/account/settings', '/account/support'], 'account')
  ok(bad.length === 0, '\n' + bad.join('\n'))
})
