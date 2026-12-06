// UI helpers shared by flows. Selectors prefer visible text and roles over implementation details.
import assert from 'node:assert/strict'

export const T = 20000

export async function goto(page, base, path, { wait = 'domcontentloaded', signedIn } = {}) {
  await page.goto(base + path, { waitUntil: wait, timeout: 45000 })
  // The SPA mounts after the shell loads; wait for the header so later clicks never race it.
  await page.waitForSelector('header, nav, .site-header, .btn-signin, .btn-sell, button:has-text("Home")', { timeout: T })
  // A stored session is applied after /api/me answers. Acting before that opens the sign-in dialog instead.
  const hasToken = await page.evaluate(() => !!localStorage.getItem('lotly-token'))
  if (signedIn !== false && hasToken) await page.locator('button:has-text("Log out"), button[aria-label^="Account menu"]').first().waitFor({ state: 'visible', timeout: T })
}

export const text = (page, re, timeout = T) =>
  page.getByText(re).first().waitFor({ state: 'visible', timeout })

export async function bodyText(page) {
  return (await page.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ')
}

export async function waitBody(page, re, timeout = T) {
  try {
    await page.waitForFunction((src) => new RegExp(src, 'i').test(document.body.innerText), re.source, { timeout })
  } catch (e) {
    const body = (await bodyText(page)).slice(0, 400)
    throw new Error(`page never showed ${re} at ${page.url()}; page says: ${body}`)
  }
}

export async function click(page, name, { exact = false, nth = 0, timeout = T } = {}) {
  const loc = typeof name === 'string'
    ? page.getByRole('button', { name, exact })
    : page.getByRole('button', { name })
  await loc.nth(nth).click({ timeout })
}

export async function clickText(page, re, { nth = 0, timeout = T } = {}) {
  await page.getByText(re).nth(nth).click({ timeout })
}

export const fill = (page, placeholder, value, nth = 0) =>
  page.getByPlaceholder(placeholder).nth(nth).fill(String(value))

export async function overflow(page) {
  return page.evaluate(() => {
    const de = document.documentElement
    const w = de.clientWidth
    const wide = []
    for (const el of document.querySelectorAll('body *')) {
      const r = el.getBoundingClientRect()
      if (r.width > 0 && (r.right > w + 1) && getComputedStyle(el).position !== 'fixed' && !el.closest('[style*="overflow-x: auto"], [style*="overflow-x:auto"], .hearth-rail, .account-tabs, .filter-bar, .hearth-chips, .cat-row')) {
        wide.push((el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : el.tagName.toLowerCase()) + ' ' + Math.round(r.right))
        if (wide.length >= 4) break
      }
    }
    return { scrollWidth: de.scrollWidth, clientWidth: w, over: de.scrollWidth - w, wide }
  })
}

export const eq = assert.equal
export const ok = assert.ok
export const match = assert.match
export const deepEq = assert.deepEqual

/** Poll an async getter until the predicate passes (state changes made by the UI land asynchronously). */
export async function until(fn, pred, { timeout = 20000, every = 400, what = 'condition' } = {}) {
  const end = Date.now() + timeout
  let last
  while (Date.now() < end) {
    last = await fn()
    if (pred(last)) return last
    await new Promise((r) => setTimeout(r, every))
  }
  throw new Error(`timed out waiting for ${what}; last: ${JSON.stringify(last).slice(0, 200)}`)
}
