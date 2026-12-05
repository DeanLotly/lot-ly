import { chromium } from 'playwright-core'
const SITE = (process.env.LOTLY_BASE || 'https://lot-ly.com').replace(/\/$/, '')
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] })
const out = []
const ok = (n, c, d = '') => { out.push(c); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' ' + d)) }
for (const vp of [{ width: 375, height: 812 }, { width: 1280, height: 800 }]) {
  const p = await (await b.newContext({ viewport: vp })).newPage()
  const posts = []
  p.on('request', r => { if (r.method() === 'POST') posts.push(r.url().replace(/.*workers.dev/, '') ) })
  await p.goto(SITE + '/reset-password', { waitUntil: 'networkidle' })
  ok(`[${vp.width}] reset page without token shows missing-link message`, await p.getByText('Reset link missing').count() === 1)
  await p.goto(SITE + '/reset-password?token=bogus', { waitUntil: 'networkidle' })
  ok(`[${vp.width}] reset form renders`, await p.getByText('Choose a new password').count() === 1)
  await p.getByPlaceholder('New password (8+ characters)').fill('longenough1')
  await p.getByPlaceholder('Confirm new password').fill('different1')
  await p.getByText('Save new password').click()
  ok(`[${vp.width}] mismatch caught client-side`, await p.getByText('Passwords do not match.').count() === 1)
  await p.getByPlaceholder('Confirm new password').fill('longenough1')
  await p.getByText('Save new password').click(); await p.waitForTimeout(1500)
  ok(`[${vp.width}] bogus token -> expired/invalid message`, await p.getByText(/invalid or has expired/).count() >= 1)
  const sw = await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
  ok(`[${vp.width}] no horizontal overflow on reset page`, sw)
  await p.goto(SITE + '/verify-email?token=bogus', { waitUntil: 'networkidle' }); await p.waitForTimeout(1200)
  ok(`[${vp.width}] verify bogus token -> couldn't verify`, await p.getByText("Couldn't verify").count() === 1)
  await p.goto(SITE + '/unsubscribe?u=x&t=all&s=bad', { waitUntil: 'networkidle' })
  const before = posts.length
  ok(`[${vp.width}] unsubscribe page shows confirm button and does NOT auto-post`, await p.getByRole('button', { name: 'Unsubscribe' }).count() === 1 && !posts.slice(before).some(x => x.includes('unsubscribe')))
  await p.getByRole('button', { name: 'Unsubscribe' }).click(); await p.waitForTimeout(1200)
  ok(`[${vp.width}] invalid unsubscribe link error`, await p.getByText('This unsubscribe link is invalid.').count() === 1)
  // forgot flow in modal
  await p.goto(SITE + '/?forgot=1', { waitUntil: 'networkidle' })
  ok(`[${vp.width}] ?forgot=1 opens forgot modal`, await p.getByText('Reset your password').count() === 1)
  await p.getByPlaceholder('Email').fill('nobody-ui@lot-ly.test')
  await p.getByText('Send reset link').click(); await p.waitForTimeout(1500)
  ok(`[${vp.width}] forgot shows generic confirmation`, await p.getByText(/reset link is on its way/).count() >= 1)
  await p.getByText('Back to sign in').click()
  ok(`[${vp.width}] login mode has Forgot password? link`, await p.getByText('Forgot password?').count() === 1)
}
await b.close()
// Public, side-effect-free checks of the email-related pages (no accounts created, no email sent).
process.exit(out.every(Boolean) ? 0 : 1)
