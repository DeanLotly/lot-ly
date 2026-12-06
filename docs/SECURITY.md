# Auth and security (Feature 15)

## Passwords
New hashes use **PBKDF2-HMAC-SHA256** via WebCrypto, with a **16-byte random per-user salt** and a versioned stored form:

```
v1$pbkdf2-sha256$100000$<salt-b64url>$<dk-b64url>
```

**Iteration count: 100,000.** That is the maximum Cloudflare Workers' WebCrypto will accept (`NotSupportedError: iteration counts above 100000 are not supported`). It is below the current OWASP recommendation (600,000). A custom or WASM PBKDF2 (or a move to argon2id outside the Worker) would be needed to go higher; that is deferred, not forgotten.

Legacy accounts store `SHA-256(password + "lotly-salt")` as 64 hex characters. `POST /api/login` looks the account up by email, verifies against either format (constant-time compare), and **transparently rehashes to v1 on success**. A dummy PBKDF2-100k is run when the email is unknown so missing accounts do not reply faster than v1 accounts.

Demo seller passwords keep working: their stored hashes may still be legacy until they log in once. `scripts/seed-listings.mjs` will not overwrite a `v1$` hash if you re-seed from `/workspace/lot-ly-notes/demo-sellers.json`.

Password reset and change-password also write v1 hashes. Minimum length is 8 characters (register, reset, and change).

## Rate limits
All of these use the `rate_limits` table (fixed window). Exceeding the limit returns `429` with `{ error: "Too many attempts. Try again later." }` — the same body whether or not the email exists.

| Endpoint | Key | Limit |
|---|---|---|
| `POST /api/login` | per IP / per email, **failures only** | 30 / 15 min (IP), 8 / 15 min (email) |
| `POST /api/register` | per IP | 8 / hour |
| `POST /api/offers` | per user | 20 / 15 min |
| `POST /api/messages` and conversation messages | per user | 40 / 15 min |
| `POST /api/reports` | per user | 8 / hour |
| `POST /api/bids` | per user | 40 / 15 min |
| `POST /api/lots` | per user | 20 / hour |
| `POST /api/upload` | per user | 60 / hour |
| forgot / resend-verification / reset / verify | existing Feature 14 limits | unchanged |

Login always returns `{ error: "Invalid email or password" }` on a bad password or unknown email.

## Sessions
- 32-byte random tokens, stored **hashed** (SHA-256). Legacy UUID sessions still work and are upgraded on first use.
- **30-day sliding expiry**: `last_seen_at` and `expires_at` refresh at most every 10 minutes on a valid request.
- `POST /api/logout` revokes this session (the header "Log out" button calls it).
- `POST /api/logout-all` revokes every session for the user ("Log out everywhere" on Account → Security).
- `GET /api/sessions` lists active sessions (id, last seen, user agent, IP, current flag — never the raw token).
- `DELETE /api/sessions/:id` revokes one.
- Password reset and change-password invalidate other sessions (change-password keeps the current one).

## CORS
The API no longer sends `Access-Control-Allow-Origin: *`. Allowed origins are `https://lot-ly.com`, `https://www.lot-ly.com`, and `http(s)://localhost|127.0.0.1| [::1]` (any port, for local dev). Other origins get no ACAO header.

## Site Worker headers
Every HTML, asset, robots.txt and sitemap response includes:

- `Content-Security-Policy` — `script-src 'self'` plus Cloudflare Turnstile and the Cloudflare Web Analytics beacon; `style-src 'self' 'unsafe-inline'` (the app uses inline styles); images from self, data, blob, the API, and `img.lot-ly.com`; `connect-src` limited to self, Turnstile, and Cloudflare Web Analytics; `frame-ancestors 'none'`.
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: strict-origin-when-cross-origin` (token pages stay `no-referrer`)
- `X-Frame-Options: DENY`
- `Permissions-Policy` disabling camera, mic, geolocation, payment, usb
- `Cross-Origin-Opener-Policy: same-origin`

## Uploads
`POST /api/upload` ignores the client Content-Type and filename. It reads magic bytes (JPEG / PNG / GIF / WebP), rejects anything else, stores a UUID + sniffed extension, and serves images with `X-Content-Type-Options: nosniff`. SVG is not allowed.

## Authz review (done this pass)
- **Fixed:** `POST /api/lots` used to default `seller_id` to `"demo"` when no session was present, so anyone could create listings as the demo user. It now requires a sign-in.
- Mutating endpoints checked: lots edit/relist, offers, bids, messages, conversations, claims, orders/checkout, reviews, follows, favorites, addresses, blocks, reports, seller-settings, bundles, saved-searches, email-settings, admin routes. They require a session and (where it applies) object-level ownership or admin.
- SQL is parameterized. A few queries build `IN (${placeholders})` from array length only, with values bound. Status filters are allowlisted.

## Deferred
- Raising PBKDF2 above 100,000 (Workers WebCrypto cap) or switching to argon2id.
- Password complexity rules beyond length, and a "have I been pwned" check.
- 2FA / passkeys.
- Moving session tokens from `localStorage` into `HttpOnly; Secure; SameSite` cookies (today an XSS can steal the bearer token; this needs CSRF protection and credentialed CORS).
- Rate-limiting `POST /api/login` with a CAPTCHA after repeated failures.
- Requiring a verified email to create listings (documented as an option in `docs/EMAIL.md`).
- A first-class change-email flow.
- CSP `report-uri` / reporting.
- Per-session "new login" emails.

## Abuse and cost protection (LLB-2)
Goal: outsiders cannot run up the bill, burn the Workers Paid allowances (10M Worker requests and 25B D1 rows read per month), or flood the site with spam.

**One front door.** The API is served from `https://lot-ly.com/api/*`. The site Worker (`src/guard.js`) checks every API request and forwards it to the API Worker over a service binding (not billed as an extra request on Workers Paid). The zone's WAF and rate limits therefore see all traffic. The public `*.workers.dev` address of the API only serves image URLs, one-click unsubscribe links and the Stripe webhook that were already out in the world; everything else there returns 403.

| Layer | What it does | Where |
|---|---|---|
| Probe 404 | `/.env`, `/wp-login.php`, `*.php`, `/.git/…` get a tiny 404 (no assets, no API, no D1) | `src/guard.js` |
| Request shape | Allowed methods only; URL ≤ 4000 chars; empty or scanner user agents (sqlmap, nikto, …) get 403; JSON bodies ≤ 128 KB, uploads ≤ 9 MB, webhooks ≤ 512 KB (413, also enforced in the API; a body with no Content-Length is read through a bounded buffer) | `src/guard.js`, `api/src/abuse.js` |
| Per-IP rate limits | Workers Rate Limiting binding (no database): reads 300/min, search 45/min, images 900/min, signup 4/min, login/reset/verify/unsubscribe 10/min, uploads 30/min, listing refresh 10/min, listing questions 10/min, every other write (listings, messages, offers, bids, reports, support, claims) 45/min. 429 with `Retry-After`. Numbers live in `wrangler.toml`; counted per Cloudflare location; fails open if a binding is missing | `src/guard.js`, `wrangler.toml` |
| Per-user limits | The D1 `rate_limits` table (table above) still limits each account, since a binding's limit is fixed per binding | `api/src/email.js` |
| Turnstile | Free bot check on signup and forgot-password, checked before any password hashing. Active when both `TURNSTILE_SITE_KEY` (var) and `TURNSTILE_SECRET_KEY` (secret) are set; `/api/config` advertises the site key and the SPA renders the (usually invisible) widget. If Cloudflare's verify endpoint is down it fails open | `api/src/abuse.js`, `frontend/src/Turnstile.jsx` |
| New-account caps | Under 7 days old or no completed sale: 10 active listings, 8 new chats/day, 10 offers/day (existing). New: **60 messages/day** and **15 new listings/day** for accounts under 7 days old. Content rules (payment apps, phone/email, links, prohibited items) are in `trust.js` | `api/src/trust.js` |
| Cheap rejection | Junk bearer tokens never reach D1; image keys are shape-checked before R2; `q` ≤ 80 chars, `page` ≤ 200, `limit` ≤ 60 | `api/src/auth.js`, `api/src/index.js` |
| No Worker for static files | `run_worker_first` skips `/assets/*`, icons, `sw.js` and `manifest.json` (static asset requests are free and unlimited); headers come from `frontend/public/_headers` | `wrangler.toml` |
| Photos off the Worker | Uploaded photos are served from `https://img.lot-ly.com` (R2 custom domain, edge cached, no Worker). `/api/image/*` remains for old links. Width variants (WebP and AVIF at 320/640/960/1280) are written at upload time and in a backfill; the app uses `srcset`. Cloudflare Image Resizing is not used because it bills unique transformations. | R2 domain, `shared/image-src.js`, `scripts/gen-image-variants.py` |
| Slower polling | Signed-in background refresh is one request every 2 min (was 3 per minute); auction poll 20 s, 10 s in the last 5 min, 5 s in the last minute; chat 15 s; all pause while the tab is hidden | SPA |
| Last-resort fallbacks | Stale snapshots (private R2 bucket `lot-ly-snapshots`) keep listings readable if D1 errors | `api/src/snapshot.js` |

**What a Worker cannot do:** a request that the guard rejects is still a Worker invocation and counts toward the 10M. Only the zone (WAF custom rules, the one free rate-limiting rule, Bot Fight Mode, Cloudflare's own DDoS mitigation, which is not billed) stops traffic before it reaches a Worker. Those need dashboard settings: see `docs/EDGE-SETUP.md`.

**Budget math** (10M requests/month is about 333k/day): a page view is 1 Worker request for the HTML plus about 4 for `/api/config` and the lot lists; static files and uploaded photos are free of Workers. 3,000 page views a day is roughly 0.5M requests a month. Each visible signed-in tab adds about 30 requests an hour; a tab open on an auction adds 180 an hour (20 s poll). D1 reads are about 1M a day at that traffic, versus 25B a month included.

**Our own tooling.** `smoke` and `e2e` call `https://lot-ly.com/api` (same as a browser). From one IP they would trip the per-IP limits and Turnstile, so set `LOTLY_QA_KEY` (the value of the `QA_KEY` Worker secret on both Workers; the Worker bypasses only the per-IP limit and Turnstile when the `X-Lotly-QA` header matches). Keep the key in `/workspace/lot-ly-notes/.qa.env`, never in the repo.

**Alerts** (Cloudflare Notifications to the owner's email): usage alerts at 50% and 80% of the included Worker requests, D1 rows read and rows written; budget alerts at $1, $3 and $10; HTTP DDoS attack detected.

## Admin accounts by email (ADMIN_EMAILS)

`ADMIN_EMAILS` (a Worker var in `api/wrangler.toml`, comma-separated, currently `admin@lot-ly.com`) lists addresses that become admins. An account gets `is_admin = 1` **only once its email is verified**, and only at the moments an email becomes verified: following the verification link, following a password-reset link, or logging in with an already-verified account (`api/src/admin-emails.js`). Registering the address without access to its inbox never verifies it, so it never confers admin. The rule only ever sets `is_admin`; removing an address from the list does not demote anyone (use the admin console for that).

The address needs a working inbox: the verification email is sent to it. `lot-ly.com` MX points at Proton Mail, so `admin@lot-ly.com` must exist as an address or alias in the Proton account.
