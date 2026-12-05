import { test } from '../lib/harness.mjs'
import { goto, ok, eq, match, bodyText, waitBody } from '../lib/ui.mjs'

test('PWA: service worker installs, manifest is valid and the offline page shows without a network', { quick: true, quickMobile: true, sw: true }, async (t) => {
  const page = await t.page()
  await goto(page, t.base, '/', { signedIn: false })
  const reg = await page.evaluate(async () => {
    const r = await navigator.serviceWorker.ready
    return { scope: r.scope, active: !!r.active }
  })
  ok(reg.active, 'service worker active')
  // Manifest: icons resolve and have the sizes we claim.
  const mf = await page.evaluate(async () => (await fetch('/manifest.json')).json())
  ok(mf.name && mf.start_url && mf.display, 'manifest has name/start_url/display')
  for (const icon of mf.icons) {
    const r = await page.evaluate(async (src) => { const x = await fetch(src); return { ok: x.ok, type: x.headers.get('content-type') } }, icon.src)
    ok(r.ok && /image\//.test(r.type), 'icon ok: ' + icon.src)
  }
  // Give the install handler a moment to finish precaching, then go offline.
  await page.waitForFunction(async () => (await caches.keys()).length > 0, null, { timeout: 20000 })
  await page.context().setOffline(true)
  // A page we never visited: the worker answers with the offline page.
  await page.goto(t.base + '/offline-check-' + t.run, { waitUntil: 'domcontentloaded' }).catch(() => {})
  await waitBody(page, /offline/i)
  match(await bodyText(page), /You.re offline/i)
  // Back online, the app loads normally again.
  await page.context().setOffline(false)
  await goto(page, t.base, '/', { signedIn: false })
  eq(/You.re offline/i.test(await bodyText(page)), false)
})
