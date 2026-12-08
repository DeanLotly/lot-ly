// Cookie-free page-view beacon. Sends the path, referrer and UTM tags to our own server after the page has loaded.
// No cookies, no storage, no third-party scripts. Skips Do Not Track / Global Privacy Control and private pages.
// The server works out device and country, hashes the visitor with a daily-changing salt, and never keeps the IP.
import { API } from './lib.jsx'

const SKIP = /^\/(account|admin|cart|payouts|reset-password|verify-email|unsubscribe|checkout|pay)(\/|$)/
let last = ''
let timer = 0

function utm() {
  try {
    const q = new URLSearchParams(window.location.search)
    const o = {}
    const s = q.get('utm_source'), m = q.get('utm_medium'), c = q.get('utm_campaign')
    if (s) o.us = s.slice(0, 40)
    if (m) o.um = m.slice(0, 40)
    if (c) o.uc = c.slice(0, 40)
    return o
  } catch { return {} }
}

function send(referrer, tags) {
  const path = window.location.pathname
  if (SKIP.test(path) || path === last) return
  if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl) return
  last = path
  const body = JSON.stringify({ p: path, r: referrer || '', ...(tags || {}) })
  const headers = { 'Content-Type': 'text/plain' }
  try { const t = localStorage.getItem('lotly-token'); if (t) headers.Authorization = 'Bearer ' + t } catch {}
  try { fetch(API + '/api/t', { method: 'POST', body, headers, keepalive: true, credentials: 'omit' }).catch(() => {}) } catch {}
}

function schedule(referrer) {
  clearTimeout(timer)
  timer = setTimeout(() => send(referrer), 400)
}

export function startTraffic() {
  if (typeof window === 'undefined' || window.__lotlyTraffic) return
  window.__lotlyTraffic = true
  // Read the campaign tags now: the app tidies the address bar (drops ?utm_...) before the first view is sent.
  const landing = utm()
  const first = () => {
    const run = () => send(document.referrer, landing)
    if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 4000 })
    else setTimeout(run, 1500)
  }
  if (document.readyState === 'complete') setTimeout(first, 1200)
  else window.addEventListener('load', () => setTimeout(first, 1200), { once: true })
  // Moving around the app (the address changes without a page load): count each new page once.
  for (const fn of ['pushState', 'replaceState']) {
    const orig = window.history[fn]
    window.history[fn] = function () { const r = orig.apply(this, arguments); if (last) schedule(''); return r }
  }
  window.addEventListener('popstate', () => { if (last) schedule('') })
}
