# Transactional email (Resend)

Lot-ly sends email through [Resend](https://resend.com) from the API Worker (`api/src/email.js`).

## Configuration

| Item | Where | Notes |
|---|---|---|
| `RESEND_API_KEY` | Worker secret | `printf %s "$KEY" \| wrangler secret put RESEND_API_KEY` (run in `api/`). A "sending access" key is enough. |
| `EMAIL_LINK_SECRET` | Worker secret | Random string that signs unsubscribe links. Rotating it invalidates old unsubscribe links. |
| `EMAIL_FROM` | `api/wrangler.toml` var | `Lot-ly <no-reply@lot-ly.com>`. Must be on a domain verified in Resend. |
| `SITE_URL`, `API_URL` | `api/wrangler.toml` vars | Used to build links in emails. |

### Domain setup
1. Resend dashboard → Domains → add `lot-ly.com` (or `send.lot-ly.com`).
2. Add the DNS records Resend shows (SPF TXT, DKIM TXT `resend._domainkey`, MX for the bounce subdomain `send`) in the Cloudflare zone. Resend's "Sign in to Cloudflare / Auto configure" button does this in one click.
3. Add a `_dmarc` TXT record if none exists, e.g. `v=DMARC1; p=none; rua=mailto:you@yourdomain`.
4. Click Verify in Resend. Until it shows "Verified", every send fails with `403 validation_error` and is recorded in `email_log` as `failed` (nothing is lost for password reset: the user can just request again).

## What gets sent

**Account emails** (always sent, no unsubscribe link, ignore notification preferences):
- Verify email (on register, and from the resend button; link valid 3 days)
- Password reset (link valid 1 hour, single use)

**Notification emails**, hooked from `notify()` so they fire exactly when an in-app notification is created:
`item_sold, offer_received, offer_countered, offer_accepted, order_shipped, checkout_needed, claim_opened, claim_updated, claim_resolved, auction_won, new_message`.

A notification email is sent only when ALL of these hold:
1. The in-app notification type is enabled (Account → Notifications).
2. The user's email is **verified** (so typos never receive mail).
3. Email is not turned off globally or for that type (Account → Email).
4. The user is not a demo user and the address is not `*.test`, `example.*`, `*.invalid`.
5. `new_message` only: no email already sent for the same conversation in the last hour.
6. Fewer than 25 notification emails to that user in the last 24 hours.

Every email carries `List-Unsubscribe` + `List-Unsubscribe-Post: List-Unsubscribe=One-Click` and a visible unsubscribe link. The link goes to `/unsubscribe?u&t&s` (HMAC signed, no login). The page asks for one click and POSTs to `/api/email/unsubscribe`; a bare GET never changes anything, so mail scanners can't unsubscribe people.

Sending runs in the background (`ctx.waitUntil`), so API latency is unchanged. Results are in `email_log` (status `sent|failed|skipped`, provider id, short error, recipient domain only; no bodies or tokens). Rows older than 90 days are pruned by the cron.

## Endpoints

| Method / path | Purpose |
|---|---|
| `POST /api/auth/forgot` | `{email}`. Always `200` with the same body. Rate limit 3/email/h and 10/IP/h (silently ignored when exceeded). |
| `POST /api/auth/reset` | `{token, password}` (8+ chars). Single use, 1h. Deletes **all** sessions for the user, returns a fresh session, marks email verified. |
| `POST /api/auth/verify` | `{token}`. Single use. |
| `POST /api/auth/resend-verification` | Auth. 3/hour. |
| `GET/PUT /api/email-settings` | Auth. `{unsub_all, types:{type:bool}}`. |
| `POST /api/email/unsubscribe?u&t&s` | Signed one-click unsubscribe (`t` = `all` or a type). |
| `POST /api/admin/email-test` | Admin only; recipient must be `@resend.dev`. |

Tokens are 32 random bytes; only the SHA-256 hash is stored (`auth_tokens`). Requesting a new link invalidates older ones.

## Option: require a verified email to create listings
Currently unverified users only see a nudge banner. To enforce it, in `api/src/index.js` at the top of the `POST /api/lots` handler add:

```js
const me = await env.DB.prepare("SELECT email_verified_at FROM users WHERE id = ?").bind(userId).first();
if (!me || !me.email_verified_at) return json({ error: "Verify your email before listing. Check your inbox or resend it from Account → Email." }, 403);
```

Existing accounts are all unverified (the column is new), so send them a one-time "please verify" before turning this on.

## Known follow-ups
- Passwords are still `SHA-256(password + static salt)` (pre-existing). Moving to PBKDF2/scrypt with a per-user salt, with transparent rehash on login, is recommended.
- `POST /api/login` has no rate limit yet (the new `rateAllow()` helper makes this a few lines).
