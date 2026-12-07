#!/usr/bin/env node
/**
 * Applies the edge protections from docs/EDGE-SETUP.md with the Cloudflare API.
 * Needs a token with Zone > WAF Edit, Zone Settings Edit, Zone Read, Bot Management Edit
 * (+ Account Billing Edit for --spend).
 *
 *   node scripts/cf-edge-rules.mjs                 # dry run: prints what it would send (QA key masked)
 *   node scripts/cf-edge-rules.mjs --apply         # apply
 *   node scripts/cf-edge-rules.mjs --apply --spend # also create the $1 Workers spending limit
 *
 * Applied to the live lot-ly.com zone on 7 December 2026: custom rules, the API burst
 * rate limit, security level Medium, Browser Integrity Check, Bot Fight Mode (with
 * JavaScript Detections — Cloudflare will not enable Fight Mode without them), and
 * the Cloudflare Free Managed Ruleset. The $1 Workers spending limit has not been
 * created (--spend needs Billing permission).
 *
 * Re-running --apply is safe: existing rules this script did not create (names not
 * starting with "lotly:") are kept. Set LOTLY_QA_KEY (source qa-env.sh) so the QA
 * skip rule is included; a dry run without it leaves that rule out. Bot Fight Mode
 * cannot be skipped by the QA header. The token is never printed.
 */
const TOKEN = process.env.CLOUDFLARE_API_TOKEN
const QA_KEY = process.env.LOTLY_QA_KEY || ''
const ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID || 'fcc1a7f0138fc7c918865da9bf321229'
const APPLY = process.argv.includes('--apply')
const SPEND = process.argv.includes('--spend')
const B = 'https://api.cloudflare.com/client/v4'
const FREE_MANAGED = '77454fe2d30c4220b5701f6fdfb893ba' // Cloudflare Free Managed Ruleset
if (!TOKEN) { console.error('Set CLOUDFLARE_API_TOKEN'); process.exit(2) }

const api = async (method, path, body) => {
  const r = await fetch(B + path, { method, headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const d = await r.json().catch(() => ({}))
  if (!d.success) throw new Error(`${method} ${path}: ${(d.errors || []).map((e) => e.message).join('; ') || r.status}${(d.messages || []).map((m) => (m && m.message) ? '; ' + m.message : '').join('')}`)
  return d.result
}

const API_PATH = 'starts_with(http.request.uri.path, "/api/")'
const NOT_HOOKS = 'not starts_with(http.request.uri.path, "/api/stripe/webhook") and not starts_with(http.request.uri.path, "/api/email/unsubscribe")'
const custom = [
  ...(QA_KEY ? [{
    description: 'lotly: QA skip',
    expression: `any(http.request.headers["x-lotly-qa"][*] eq "${QA_KEY}")`,
    action: 'skip',
    action_parameters: { ruleset: 'current', phases: ['http_ratelimit'] },
    logging: { enabled: false },
  }] : []),
  {
    description: 'lotly: block scanner probes',
    expression: '(http.request.uri.path contains "/wp-") or (http.request.uri.path contains ".php") or (http.request.uri.path contains "/.env") or (http.request.uri.path contains "/.git") or (http.request.uri.path contains "xmlrpc") or (http.request.uri.path contains "phpmyadmin") or (http.request.uri.path contains "/cgi-bin")',
    action: 'block',
  },
  {
    description: 'lotly: block empty and scanner user agents on the API',
    expression: `${API_PATH} and ${NOT_HOOKS} and (http.user_agent eq "" or http.user_agent contains "sqlmap" or http.user_agent contains "nikto" or http.user_agent contains "masscan" or http.user_agent contains "zgrab")`,
    action: 'block',
  },
  {
    // capacitor://localhost is the iPhone app and https://localhost the Android app (docs/MOBILE.md). A script can fake any Origin;
    // this rule only stops lazy bots, so allowing the two app origins weakens nothing.
    description: 'lotly: block scripted writes (no Origin)',
    expression: `${API_PATH} and http.request.method in {"POST" "PUT" "PATCH" "DELETE"} and not any(http.request.headers["origin"][*] in {"https://lot-ly.com" "capacitor://localhost" "https://localhost"}) and ${NOT_HOOKS}`,
    action: 'block',
  },
]
const rateLimit = [{
  description: 'lotly: API burst per IP',
  expression: API_PATH,
  action: 'block',
  ratelimit: { characteristics: ['ip.src', 'cf.colo.id'], period: 10, requests_per_period: 60, mitigation_timeout: 10 },
}]
const managed = [{
  description: 'lotly: Cloudflare Free Managed Ruleset',
  action: 'execute',
  action_parameters: { id: FREE_MANAGED },
  expression: 'true',
}]

const mask = (o) => JSON.stringify(o, null, 2).split(QA_KEY || '\u0000').join('<QA_KEY>')
console.log(mask({ custom, rateLimit, managed }))
if (!APPLY) { console.log('\nDry run. Re-run with --apply.'); process.exit(0) }

const zones = await api('GET', '/zones?name=lot-ly.com')
const Z = zones[0] && zones[0].id
if (!Z) throw new Error('zone lot-ly.com not found')

const putPhase = async (phase, ours) => {
  let existing = []
  try { existing = (await api('GET', `/zones/${Z}/rulesets/phases/${phase}/entrypoint`)).rules || [] } catch { /* none yet */ }
  const keep = existing.filter((r) => !String(r.description || '').startsWith('lotly:')).map(({ id, version, last_updated, ref, ...r }) => r)
  await api('PUT', `/zones/${Z}/rulesets/phases/${phase}/entrypoint`, { rules: [...ours, ...keep] })
  console.log(`ok  ${phase}: ${ours.length} lotly rule(s), kept ${keep.length} existing`)
}
await putPhase('http_request_firewall_custom', custom)
await putPhase('http_ratelimit', rateLimit)
await putPhase('http_request_firewall_managed', managed)
await api('PATCH', `/zones/${Z}/settings/security_level`, { value: 'medium' }); console.log('ok  security_level medium')
await api('PATCH', `/zones/${Z}/settings/browser_check`, { value: 'on' }); console.log('ok  browser_check on')
// Fight Mode cannot be enabled while JavaScript Detections are off (API 400).
try { await api('PUT', `/zones/${Z}/bot_management`, { fight_mode: true, enable_js: true }); console.log('ok  bot fight mode on (JS detections required; re-run smoke / e2e and turn off if they are challenged)') } catch (e) { console.log('skip bot fight mode:', e.message) }
if (SPEND) {
  await api('POST', `/accounts/${ACCOUNT}/billing/spend-policies`, { name: 'Workers $1 spending limit', product_id: 'workers', enabled: true, threshold_cents: 100, action: 'usage_block', notification_email: 'dean_holdings@pm.me' })
  console.log('ok  Workers spending limit $1 (blocks ALL Workers at the threshold)')
}
