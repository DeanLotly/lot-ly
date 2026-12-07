# Edge setup: things only the Cloudflare dashboard (or a wider token) can do

The Worker-side protections are in `docs/SECURITY.md`. The zone is on the **Free** plan. Requests rejected inside a Worker are still billed as Worker requests (10M/month included). Rules that run in the zone block the request **before** any Worker runs, and blocked requests are not billed.

## Applied on the live zone (7 December 2026)

`node scripts/cf-edge-rules.mjs --apply` was run against lot-ly.com (with `LOTLY_QA_KEY` set, so the QA skip rule is present). `--spend` was not used: the token has no Billing permission. The $1 Workers spending limit in step 4 below is the only item still outstanding.

What is on:

- **Security level**: Medium.
- **Browser Integrity Check**: On.
- **Bot Fight Mode**: On, together with JavaScript Detections. Cloudflare returns 400 if you enable Fight Mode while detections are off. After it was turned on, `npm run smoke` passed, and production quick e2e (including browser sign-up, listing creation, offers, messages and checkout) reached the app normally. Failures in that run were not Cloudflare challenge pages, so Fight Mode was left on. It cannot be skipped by the QA header; if a later headless run is challenged, turn it off in Security → Settings, or with `PUT /zones/$ZONE_ID/bot_management` and `{ "fight_mode": false }`.
- **Cloudflare Free Managed Ruleset**: deployed.
- **Custom rules**, in this order: QA skip, block scanner probes, block empty and scanner user agents on the API, block scripted writes that have no `Origin: https://lot-ly.com`. Stripe (`/api/stripe/webhook`) and one-click unsubscribe (`/api/email/unsubscribe`) are excluded from the last two.
- **Rate limiting**: `lotly: API burst per IP` — 60 requests / 10 seconds, then block for 10 seconds.

"Block AI bots" was left off (it is optional). Re-running the script is idempotent for rules whose names start with `lotly:`; other existing rules are kept. Dry-run first: `source /workspace/lot-ly-notes/qa-env.sh && node scripts/cf-edge-rules.mjs`. The token is never printed.

## Free plan limits to plan around
5 WAF custom rules; 1 rate-limiting rule (counts per IP, path-only matching, 10-second period, 10-second block); Bot Fight Mode is an on/off switch that cannot be skipped by custom rules; the `Log` action is not available; no regex.

## Option A: dashboard (dash.cloudflare.com → lot-ly.com)

Steps 1–3 have already been applied (see above). Step 4, the spending limit, has not.

### 1. Security settings (Security → Settings)
- **Security level**: Medium (default; switch to "I'm Under Attack" only while being attacked).
- **Browser Integrity Check**: On.
- **Bot fight mode**: On. It cannot be skipped, so it may challenge our own headless `smoke`/`e2e`/Lighthouse runs from the build machine. After turning it on, run `npm run smoke`; if it is challenged, either turn Bot fight mode off or accept that QA needs a manual toggle. Enabling it through the API also requires JavaScript Detections (`enable_js`).
- **Block AI bots** (optional): On, if you do not want AI crawlers using up requests.
- Managed rules (Security → Security rules → Managed rules): deploy the **Cloudflare Free Managed Ruleset**.

### 2. Custom rules (Security → Security rules → Create rule → Custom rules). Create in this order
1. **QA skip** (so our own runs are never rate limited): expression `any(http.request.headers["x-lotly-qa"][*] eq "<QA_KEY>")`; action **Skip**; skip *All remaining custom rules* and *All rate limiting rules*. `<QA_KEY>` is the value in `/workspace/lot-ly-notes/.qa.env` (ask the agent for it; do not paste it anywhere public).
2. **Block scanner probes**: `(http.request.uri.path contains "/wp-") or (http.request.uri.path contains ".php") or (http.request.uri.path contains "/.env") or (http.request.uri.path contains "/.git") or (http.request.uri.path contains "xmlrpc") or (http.request.uri.path contains "phpmyadmin") or (http.request.uri.path contains "/cgi-bin")` → **Block**.
3. **Block empty and scanner user agents on the API**: `starts_with(http.request.uri.path, "/api/") and not starts_with(http.request.uri.path, "/api/email/unsubscribe") and not starts_with(http.request.uri.path, "/api/stripe/webhook") and (http.user_agent eq "" or http.user_agent contains "sqlmap" or http.user_agent contains "nikto" or http.user_agent contains "masscan" or http.user_agent contains "zgrab")` → **Block**.
4. **Block scripted writes (strong anti-spam, optional)**: `starts_with(http.request.uri.path, "/api/") and http.request.method in {"POST" "PUT" "PATCH" "DELETE"} and not any(http.request.headers["origin"][*] eq "https://lot-ly.com") and not starts_with(http.request.uri.path, "/api/stripe/webhook") and not starts_with(http.request.uri.path, "/api/email/unsubscribe")` → **Block**. Browsers always send `Origin` on same-origin writes; curl/bot scripts usually do not. After enabling it, create a test account in a browser to confirm.
5. (spare)

Webhooks stay reachable: Stripe (`/api/stripe/webhook`) and the one-click unsubscribe link (`/api/email/unsubscribe`) are excluded from rules 3 and 4.

### 3. Rate limiting rule (Security → Security rules → Create rule → Rate limiting rules)
Name `API burst per IP`; expression `starts_with(http.request.uri.path, "/api/")`; characteristics: IP; **60 requests per 10 seconds**; action **Block** for **10 seconds**. (Normal page loads use about 5 API calls; the Worker's own limits handle the finer per-endpoint limits.)

### 4. Spending limit (the only hard stop on Worker overage) — not yet applied
Dashboard → Billing → **Spend management** (or search "Spend management") → create a **Workers** spending limit of **$1** with email notification to dean_holdings@pm.me. With 10M included requests and $0.30 per extra million, $1 is about 3M requests over the allowance. Trade-off: once reached, Cloudflare blocks new invocations of **all** Workers (site, API, cron) with error 1103 until the next billing period or until you raise the limit, so an attacker could use up the allowance to take the site down; without the limit they could instead cost money. Also add a Workers **alert** (no blocking) at $0.25 on the same page. (A limit of $0 is not supported; the minimum is 1 cent.)

CLI alternative (needs a token with *Account > Billing > Edit*):
`cf billing spend-policies create --name 'Workers $1 spending limit' --product-id workers --enabled true --threshold-cents 100 --action usage_block --notification-email dean_holdings@pm.me`

Or: `node scripts/cf-edge-rules.mjs --apply --spend` with a token that includes Billing Edit.

### 5. Already done by the agent (no action)
Notifications to dean_holdings@pm.me (Cloudflare dashboard → Notifications): Worker requests at 5M and 8M, D1 rows read at 12.5B and 20B, D1 rows written at 25M and 40M, budget alerts at $1, $3 and $10, and HTTP DDoS attack detected. The usage alerts' `limit` unit is not documented by Cloudflare; the dollar-based budget alerts are the reliable ones.

## Option B: give the agent a wider token (one minute)
A zone-capable token (Zone → WAF Edit, Zone Settings Edit, Bot Management Edit, Zone Read) was used for the apply above. To also create the spending limit, the token still needs Account → Billing → Edit. Resources: Include → Specific zone → lot-ly.com / the account. The agent saves the token to `/workspace/lot-ly-notes/.env.sh` and runs `node scripts/cf-edge-rules.mjs --apply` (add `--spend` only when Billing is present). Rotate or delete the token afterwards if it is broader than you want to leave in place.
