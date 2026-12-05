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

- `Content-Security-Policy` — `script-src 'self'`; `style-src 'self' 'unsafe-inline'` (the app uses inline styles); images from self, data, blob, the API, and Unsplash or Pexels placeholders; `connect-src` limited to self + the API; `frame-ancestors 'none'`.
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
- Serving the API from `api.lot-ly.com` instead of `*.workers.dev`.
- Requiring a verified email to create listings (documented as an option in `docs/EMAIL.md`).
- A first-class change-email flow.
- CSP `report-uri` / reporting.
- Per-session "new login" emails.
