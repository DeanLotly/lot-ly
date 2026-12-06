// Run configuration: flags first, then environment, then production defaults.
import fs from 'node:fs'

const argv = process.argv.slice(2)
const flag = (name) => argv.includes(name)
const opt = (name, fallback) => {
  const i = argv.indexOf(name)
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback
}

export const BASE = String(opt('--base', process.env.E2E_BASE || 'https://lot-ly.com')).replace(/\/$/, '')
// The API is served from the site's own origin (/api/*). The old workers.dev address is locked down.
export const API = String(opt('--api', process.env.E2E_API || BASE)).replace(/\/$/, '')
// Optional: the QA key (Worker secret QA_KEY) skips the per-IP rate limits and Turnstile for our own runs. Never printed.
export const QA_KEY = process.env.LOTLY_QA_KEY || ''
export const QA_HEADERS = QA_KEY ? { 'X-Lotly-QA': QA_KEY } : {}
export const ADMIN_TOKEN = process.env.E2E_ADMIN_TOKEN || ''
export const CHROME = process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']
  .find((p) => { try { return fs.existsSync(p) } catch { return false } })
export const QUICK = flag('--quick')
export const CLEANUP_ONLY = flag('--cleanup-only')
export const KEEP = flag('--keep')                     // leave QA data in place (debugging only)
export const ONLY = opt('--only', '')                  // substring of a test name
export const PROJECTS = String(opt('--project', 'desktop,mobile')).split(',').map((s) => s.trim()).filter(Boolean)
export const RETRIES = Number(opt('--retries', process.env.E2E_RETRIES || 1))
export const VERBOSE = flag('--verbose')
export const RUN = (opt('--run', '') || Date.now().toString(36).slice(-7) + Math.random().toString(36).slice(2, 5)).toLowerCase()
export const ARTIFACTS = process.env.E2E_ARTIFACTS || new URL('../artifacts/', import.meta.url).pathname

export const VIEWPORTS = {
  desktop: { width: 1280, height: 900 },
  mobile: { width: 390, height: 844 },
}
export const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'

// Known noise on the shared box: stock photos blocked by egress rules and the Cloudflare analytics beacon.
export const NOISE = [
  /unsplash/i,
  /pexels/i,
  /cloudflareinsights|beacon\.min\.js/i,
  /Failed to load resource: net::ERR_FAILED/i,
  /ERR_BLOCKED_BY_CLIENT/i,
  /requestfailed: net::ERR_ABORTED/i,                  // in-flight fetches cancelled by a navigation
  ...(process.env.E2E_LOCAL_IMAGES ? [/img\.lot-ly\.com/i] : []),   // local runs: the dev API hands out production image URLs that a local origin can't load
]
