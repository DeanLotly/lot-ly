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

## Shipping presets (Feature 44)

Sellers save named presets (like eBay shipping profiles, with Vinted-style small / medium / large parcels) in **Settings → Shipping presets**. Up to 20 per seller; names are unique per seller, ignoring case.

| Field | Meaning |
|-------|---------|
| `size_class` | `small`, `medium` or `large`. Fills the dimensions and weight from the table above; any of them can be overridden. |
| `length_in`, `width_in`, `height_in` | Inches, each up to 108. |
| `weight_oz` | Ounces, up to 1120 (70 lb, the USPS limit). |
| `handling_days` | 1 to 5 business days, or empty. |
| `ship_from_zip` | 5-digit ZIP the parcel leaves from. Private to the seller: stripped from every public listing response. |
| `price_mode` | `flat` (a price), `free`, or `calculated`. |
| `price_cents` | The flat price, or for `calculated` the **placeholder estimate** buyers pay today. Defaults per size class: small $5.00, medium $9.00, large $16.00. |

A flat price of 0 is saved as `free`.

### How a preset reaches a listing

Applying a preset **copies** its values onto the listing and remembers the link, so editing a preset never changes live listings by surprise. Updating the preset with `apply_to_linked: true` ("Also update the listings using this preset") re-applies it on purpose.

| Listing column | Written from |
|----------------|--------------|
| `shipping_type` | `free` for a free preset, otherwise `flat` |
| `shipping_cents` | `price_cents` (0 when free) |
| `shipping_calc` | `placeholder` for a `calculated` preset, otherwise `NULL` |
| `handling_days` | `handling_days` |
| `package_preset`, `package_length_in`, `package_width_in`, `package_height_in`, `package_weight_oz` | size class and measurements (the same columns the older per-listing package presets use) |
| `ship_from_zip` | `ship_from_zip` |
| `shipping_preset_id` | the preset id (set `NULL` when the seller edits the shipping fields by hand, or deletes the preset) |

Ways to apply one:

- **Listing form**: pick it at the top of the shipping section. Send `shipping_preset_id` on `POST /api/lots` or `PUT /api/lots/:id`; an empty value detaches. The preset wins over any shipping fields sent in the same request.
- **Bulk**: `POST /api/my-lots/bulk` with `{ "action": "shipping_preset", "ids": [...], "preset_id": "..." }`, or `POST /api/shipping-presets/:id/apply` with `{ "lot_ids": [...] }`. Up to 50 listings per call. Only active, scheduled and draft listings qualify. **Skipped, with a reason per listing**: auctions that already have bids and local-pickup listings. Existing orders are never touched: an order keeps the shipping price it was created with.
- Duplicating or relisting a listing keeps its preset link, ship-from ZIP and placeholder flag.

API: `GET/POST /api/shipping-presets`, `GET/PUT/DELETE /api/shipping-presets/:id`, `POST /api/shipping-presets/:id/apply`. Code: `api/src/shipping-presets.js`. Table: `shipping_presets` (migration `0042`).

### What the USPS label flow reads

The label / rate flow (still behind its flag) should not read the individual columns. It calls `shippingProfileOf(lot)` from `api/src/shipping-presets.js`:

```js
{
  preset_id: "…" | null,
  ship_from_zip: "97201" | null,
  parcel: { size_class: "small|medium|large" | null, length_in, width_in, height_in, weight_oz },
  handling_days: 2 | null,
  buyer_price: { mode: "flat" | "free" | "estimate" | "pickup", cents: 900 },
  ready: true   // there is a ship-from ZIP, a weight and all three dimensions
}
```

- `ready: false` means the label screen must ask the seller for what is missing (typically the ship-from ZIP) before requesting a rate.
- `buyer_price.mode === "estimate"` means the buyer paid a placeholder. When real rates exist, the flow can show the seller the difference between the real rate and what the buyer paid; nothing about the order total changes after payment.
- `pickup` orders never get a label.
- The ship-to for the label comes from the order, and the order endpoints only reveal it to the seller once the order is **paid** (`api/src/ship-to.js`). `POST /api/orders/:id/label` already refuses for unpaid or refunded orders; keep that guard.

## Addresses and privacy (Feature 44)

Buyers keep up to 10 saved addresses (Account → Addresses): add, edit, delete, pick a default, optional label. Checkout pre-fills the default and lets the buyer pick another saved address or a new one. Rules live in `shared/address.js` and are used by both the API and the forms:

- US addresses (the default) need a state from the 50 states, DC, territories (PR, GU, VI, AS, MP) or military codes (AA, AE, AP). `Oregon`, `oregon` and `OR` all save as `OR`.
- ZIP is 5 digits or ZIP+4. `972011234` is saved as `97201-1234`. The ZIP is not cross-checked against the state or street (that needs an address-verification service).
- Other countries keep the loose rules.
- Saving the same address twice reuses the first one. Deleting the default promotes the newest remaining address.
- A seller sees an order's ship-to only when the order is paid (`checkout_completed_at` set and status not `awaiting_checkout`, `awaiting_payment` or `refunded`). The buyer always sees their own. Everyone else never does.

## Default ship-from (Feature 45)

Sellers keep one default ship-from on their profile (Account → Settings → Ship-from): a 5-digit ZIP (required), plus an optional name and street address (street, city and state go together). It is **private to the seller**: it is never on a public listing, the shop page or any buyer-facing endpoint (`GET/PUT /api/seller-settings` is the only place it is read or written).

- **Pre-fill:** the preset form starts with the default ZIP, and the listing form shows "Ships from ZIP …".
- **Fallback:** a preset saved with no ZIP copies the seller's default onto the listing when it is applied (create, edit and bulk). A new listing with no preset is stamped with the default ZIP. Pickup listings get none.
- **Label flow:** `shippingProfileOf(lot, seller)` now takes the seller's `users` row as an optional second argument. A listing with its own `ship_from_zip` uses it (`ship_from_source: "listing"`); otherwise the seller's default fills in (`"profile"`). `ship_from` carries the return address (name, street, city, state, ZIP) whenever the ZIP in use is the seller's default, and is `null` if the listing ships from a different ZIP or the seller saved only a ZIP. The label screen should ask for a street address when `ship_from` has no `line1`.

## Vacation mode (Feature 45)

`users.vacation_mode`, `vacation_until`, `vacation_message` (Feature 12) plus `vacation_hide` (hide from browse, search, suggestions and the sitemap, default off), `vacation_started_at`, `vacation_back_for` and `vacation_back_cursor`.

- Away listings stay visible with an "Away until …" banner. Buy, offer, bid, checkout and the seller's own reserve are refused with `409 { seller_away: true }`. Running auctions keep their clock; turning it on with live auctions asks for `confirm_live_auctions`.
- Ending: the cron (every minute) runs `sweepVacations`: one UPDATE ends every due vacation and marks `vacation_back_for`; then followers are told in batches of 150 (3 sellers per run) using `vacation_back_cursor`, with `seller_back:<follower>:<seller>:<stint>` as the notification key so nothing is sent twice. Switching off by hand tells followers only after a break of a day or more.
- The personalised feed and "similar items" always skip away sellers, because the buyer can't buy from them.

## Label preview (Feature 47)

`GET /api/orders/:id/label-preview` (seller only) returns what a shipping label and packing slip will show, so the seller can check it before buying postage. No postage is bought and nothing is sent to a carrier.

- **From** is the seller's saved ship-from (name, street, city, state, ZIP; see Default ship-from). If only a ZIP is saved, the preview says a street address is still needed. **To** is the order's ship-to, which the seller can see only once the order is paid.
- **Weight and size** come from the shipping profile on each line, summed for bundles. If any line has no weight, the total is left blank and the preview says to weigh the package.
- **Packing slip** lists each item (title, qty, variation) and the order number. It carries no buyer email or phone.
- Refused with 403 for anyone but the seller, and 409 for pickup orders, orders the buyer hasn't checked out, and orders that aren't paid and on their way (pending, shipped or delivered only).
- Pure builder in `shared/label-preview.js`; UI is `LabelPreview47.jsx` (a "Preview label" button on the seller's order card, printable via the browser).

## Sales tabs, bulk shipping and printing every label preview (F49)
- The Sales page (`/account/sales`) has three tabs with counts: **To ship** (paid, waiting for you), **Shipped** (on its way, or delivered and still inside the buyer's confirm and claim window) and **Done** (confirmed, cancelled, refunded). Orders still waiting on the buyer's checkout or payment are listed under To ship in their own "Waiting for the buyer" group and are not counted. The rule lives in `shared/sales-tabs.js`, with tests.
- The page opens on the first tab that has orders. `?tab=shipped` or `?tab=done` opens a tab directly.
- With two or more orders to ship, **Mark several as shipped** lists them with a carrier and an optional tracking number each. Blank tracking is allowed, and it is skipped. It calls the same `POST /api/orders/:id/ship` as the single button, one order at a time, so every server check still applies and one failure never blocks the rest. At most 25 orders at a time. Local pickup orders keep their own button.
- **Print all label previews** shows every label preview and packing slip for those orders on one printable page, one order per sheet. It is still only a preview (no postage is bought). It reads each preview with the existing `label-preview` endpoint, three at a time.
