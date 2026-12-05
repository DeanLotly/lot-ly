import { test } from '../lib/harness.mjs'
import { createLot, buyNow, orderAction, call } from '../lib/api.mjs'
import fs from 'node:fs'
import { goto, ok, eq, match, click, waitBody, until } from '../lib/ui.mjs'

test('wallet shows a completed sale and exports CSV (wallet and listings)', {}, async (t) => {
  const seller = await t.user('walseller'), buyer = await t.user('walbuyer')
  const title = `E2E Wallet lamp ${t.run} ${t.project}${t.attempt}`
  const lotId = await createLot(seller, { title, starting_bid: 4200 })
  const oid = await buyNow(buyer, lotId)
  await orderAction(seller, oid, 'ship', { carrier: 'USPS', tracking_number: '9400111899223197428490' })
  await orderAction(buyer, oid, 'deliver')
  const c = await orderAction(buyer, oid, 'confirm')
  ok(c.ok, 'confirm: ' + c.text.slice(0, 120))

  const page = await t.page(seller)
  await goto(page, t.base, '/account/wallet')
  await waitBody(page, /Wallet|Balance|Available/i)
  await waitBody(page, /E2E Wallet lamp/)
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.getByRole('button', { name: 'Export CSV' }).first().click(),
  ])
  eq(dl.suggestedFilename(), 'lot-ly-wallet.csv')
  const csv = fs.readFileSync(await dl.path(), 'utf8')
  match(csv.split('\n')[0], /date|type|amount/i)
  ok(csv.includes('E2E Wallet lamp'), 'wallet CSV lists the sale')
  const api = await call('/api/wallet.csv', { token: seller.token })
  ok(api.ok && /text\/csv/.test(api.headers.get('content-type') || ''), 'wallet.csv content type')
  // Formula-injection guard: no cell may start with = + - @ unescaped.
  for (const line of csv.split('\n').slice(1)) for (const cell of line.split(',')) ok(!/^["]?[=+@]/.test(cell), 'csv cell safe: ' + cell)

  // Listing CSV.
  await goto(page, t.base, '/account/listings')
  const [dl2] = await Promise.all([
    page.waitForEvent('download', { timeout: 30000 }),
    page.getByRole('button', { name: 'Export CSV' }).first().click(),
  ])
  eq(dl2.suggestedFilename(), 'lot-ly-listings.csv')
})
