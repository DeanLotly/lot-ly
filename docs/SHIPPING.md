# Lot-ly shipping and USPS (Feature 22)

Lot-ly already lets a seller enter a carrier and tracking number by hand. USPS tracking and (later) labels are built and ready to switch on. They stay off until you add credentials and flip the flags. With the secrets unset, the site keeps the current manual-tracking behavior.

Official API docs: [developers.usps.com](https://developers.usps.com/getting-started) and the [USPS/api-examples](https://github.com/USPS/api-examples) README. Lot-ly uses only endpoints from those sources. The test environment (TEM) is the same paths on `https://apis-tem.usps.com` instead of `https://apis.usps.com`.

## What is already live (no keys required)

- Sellers mark an order shipped with a carrier and tracking number. USPS is the default and is labeled “USPS (recommended).”
- Listings can optionally store a package preset (small / medium / large) or custom length, width, height (inches) and weight (ounces), so rates can be quoted later.
- Late-shipment reminders still run for orders that have not been accepted by a carrier.
- The “Print label” button is hidden until labels are enabled.

## Turn on USPS tracking

### 1. Create a USPS developer app

1. Sign in to the [USPS Customer Onboarding Portal (COP)](https://developers.usps.com/getting-started), or create a USPS Business Account if you do not have one. The COP is what configures the account for the APIs.
2. In the COP Business Portal, open **My Apps** and create an app for Lot-ly.
3. Open the app and copy the **Consumer Key** and **Consumer Secret** from the Credentials section. These are the OAuth2 client credentials.

The default API product includes OAuth and Tracking (and several other APIs). You do not need Labels enrollment just to poll tracking.

### 2. Put the secrets on the API Worker

From `/workspace/lot-ly/api`, with your Cloudflare token available (do not commit it):

```sh
wrangler secret put USPS_CLIENT_ID --name lot-ly-api
# paste the Consumer Key

wrangler secret put USPS_CLIENT_SECRET --name lot-ly-api
# paste the Consumer Secret
```

Never commit these values, put them in `wrangler.toml`, or print them in logs.

### 3. Flip the tracking flag

In `api/wrangler.toml` under `[vars]`, Lot-ly ships with:

```toml
USPS_ENABLED = "false"
USPS_LABELS_ENABLED = "false"
USPS_API_BASE = "https://apis.usps.com"
```

Change `USPS_ENABLED` to `"true"` and redeploy the API Worker (`wrangler deploy` from `api/`). Both the flag **and** the two secrets must be present; if either secret is missing, tracking stays off.

To try the Testing Environment for Mailers first, set `USPS_API_BASE = "https://apis-tem.usps.com"` and use the same production credentials against TEM, as USPS documents.

### 4. What happens once tracking is on

- The API caches an OAuth2 **client-credentials** token from `POST https://apis.usps.com/oauth2/v3/token` in the `app_cache` D1 table until shortly before it expires.
- The existing `*/10 * * * *` cron (and request-time maintenance) polls active USPS tracking numbers with `GET https://apis.usps.com/tracking/v3/tracking/{Tracking Number}?expand=DETAIL`.
- Polling is rate-aware: at most 15 shipments per pass, honors `Retry-After` on HTTP 429, and backs off on 5xx.
- Status mapping:
  - **Accepted** or **In Transit** → order `shipped`. Late-shipment reminders are suppressed once carrier acceptance is stored (`usps_accepted_at`).
  - **Out for Delivery** or **Delivered** → order `delivered`, which starts the existing buyer-confirm window.
  - **Exception** or **Return to Sender** → the order is flagged (`usps_flagged_at` / `usps_flag_reason`). Status is not downgraded.
- Scan events are stored in `shipment_events` and shown as a timeline on the order card for both the buyer and the seller.

## Turn on USPS labels (optional, later)

Labels are **not** included in the default USPS API product. They need extra approval and a payment account. The Lot-ly adapter (`createLabel`, `getRates`, `voidLabel` in `api/src/labels.js`) is stubbed behind config until you finish the account setup and flip `USPS_LABELS_ENABLED`. The Print label button stays hidden until then.

### USPS business account, EPS, CRID, and MID

1. Enroll in **USPS Ship** for outbound (and return, if you want return labels). The Getting Started page notes that Labels require USPS Ship enrollment and an **Enterprise Payment System (EPS)** account. USPS describes EPS setup in their Fact Sheet, linked from the Labels documentation.
2. Ask your USPS Business Customer Gateway Business System Administrator for the **Customer Registration ID (CRID)** and **Mailer ID (MID)** (and a manifest MID if they issue a separate one).
3. Request Labels API access from USPS if it is not already on the app (submit a USPS API service request from the developer portal).
4. Labels calls use a short-lived **payment authorization token** from `POST https://apis.usps.com/payments/v3/payment-authorization`, then `POST https://apis.usps.com/labels/v3/label` with the `X-Payment-Authorization-Token` header. Void/refund is `DELETE https://apis.usps.com/labels/v3/label/{trackingNumber}`. Rate quotes will use `POST https://apis.usps.com/prices/v3/total-rates/search`. Those paths are from the official api-examples and Postman collection.

### Secrets and flag for labels

```sh
wrangler secret put USPS_CRID --name lot-ly-api
wrangler secret put USPS_MID --name lot-ly-api
wrangler secret put USPS_MANIFEST_MID --name lot-ly-api   # optional; MID is used if unset
wrangler secret put USPS_EPS_ACCOUNT --name lot-ly-api
```

Then set `USPS_LABELS_ENABLED = "true"` (and keep `USPS_ENABLED = "true"` with the OAuth secrets) and redeploy. Tracking must already be on; labels will not enable without it.

Until that flag and the CRID / MID / EPS values are present, `POST /api/orders/:id/label` returns a disabled error and the UI does not show Print label.

## Tests

From `api/`:

```sh
npm test
```

Tests use recorded fixtures in `api/tests/fixtures/usps/` (official Tracking v3 DETAIL and OAuth response shapes; see the README in that folder). They cover status mapping, token caching, polling, backoff, package presets, the labels stub, and graceful degradation when secrets or flags are missing.

## Package presets (for later rate quotes)

Optional on each listing:

| Preset | Inches (L × W × H) | Weight |
|--------|--------------------|--------|
| Small  | 8 × 6 × 4          | 16 oz (1 lb) |
| Medium | 12 × 10 × 8        | 48 oz (3 lb) |
| Large  | 18 × 14 × 12       | 160 oz (10 lb) |

Sellers can also enter custom dimensions and weight.
