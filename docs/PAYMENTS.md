# Card payments with Stripe Connect (Feature 30)

Card payments are **built but switched off**. The default is the existing ledger checkout, byte-for-byte unchanged:
`STRIPE_ENABLED = "false"` in `api/wrangler.toml` and none of the three Stripe secrets are set.
Nothing below has been run against a real Stripe account; it was tested with unit tests and a local mock Stripe server
(`npm run test:e2e-stripe` in `api/`).

## How it works

| Step | What happens |
| --- | --- |
| Seller onboarding | **Account → Wallet → Set up payouts** creates a Connect **Express** account (US, `transfers` capability) and sends the seller to a Stripe-hosted onboarding page. Stripe returns them to `/payouts/return` (or `/payouts/refresh` if the one-time link expired, which mints a new link). `account.updated` webhooks keep the payout status in Wallet current. |
| Buyer checkout | Single items, bundles and accepted offers / auction wins all create an order in `awaiting_payment` (the item is reserved) and redirect to a **Stripe Checkout** page (hosted, so card data never touches Lot-ly and the site CSP does not change). Line items add up exactly to `item + Buyer Protection fee + shipping`. |
| Paid | `payment_intent.succeeded` (signature-verified, idempotent) moves the order to `pending`; only then can the seller ship, and the seller is notified. The amount and currency are checked against the order. |
| Unpaid | Unpaid orders hold the item for ~35 minutes (the Checkout Session lives 31). After that the Stripe session is expired and the item is relisted (offer/auction orders go back to "Check out"). A payment that still arrives for a vanished order is refunded automatically. **Pay now** on the order re-opens or re-creates the session. |
| Hold | Separate charges and transfers: the platform holds the whole charge (`transfer_group = order_<id>`) while the order ships and the 2-day claim window runs. |
| Release | On buyer confirm or auto-confirm, Lot-ly transfers **item + shipping** to the seller's connected account (`source_transaction` = the charge). The platform keeps the **5% + $0.70** fee. If the seller has not finished payout setup, the order waits in `payout_status = transfer_due` and is paid automatically (retry cron + `account.updated`) once they do. Wallet shows the amount waiting. |
| Refunds | Existing claims, returns and admin resolutions call `refundBuyer`; for a card order that reverses the seller transfer (if one was made) and then refunds the **full total** to the card. If Stripe refuses, the claim/return is rolled back with an error rather than half-refunded. |
| Disputes | `charge.dispute.created` flags the order (`admin_flag = dispute`) in **Account → Admin → Payments** and holds the payout (auto-confirm skips it) until an admin clears the flag. Refunds made directly in the Stripe dashboard (`charge.refunded`) are also flagged for manual reconciliation. |
| Card sales and the ledger | Card sales never touch `users.balance`. Wallet history gets `stripe_payout`, `stripe_reversal` and `card_refund` rows. Ledger orders keep using the old flow (`orders.payment_method = 'ledger'`). |

Stripe processing fees (about 2.9% + $0.30 of the whole charge) are paid by the platform out of its fee.

## What flips it on (the flag semantics)

* `STRIPE_ENABLED` (a plain var in `api/wrangler.toml`) **plus** all three secrets, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PUBLISHABLE_KEY`, turns on **new card checkouts**, "Set up payouts", the Help Center card wording and `stripe_enabled` in `GET /api/config`.
  The publishable key is only returned by `/api/config` while it is enabled.
* The secrets alone (flag false) do **not** change checkout. They only let Lot-ly keep servicing card orders that already exist (webhooks, transfers, refunds, expiry), so setting `STRIPE_ENABLED = "false"` later is a safe kill switch for *new* card payments.
* With the secrets unset (today's production state) every Stripe route returns 404 and no Stripe code runs.

## Switch-on checklist (do it in Stripe **test mode** first)

1. **Create the Stripe account.** <https://dashboard.stripe.com/register> (or use the existing company account). Stay in **test mode** (the toggle in the dashboard) until step 9.
2. **Turn on Connect.** Dashboard → **Connect** → *Get started*.
   * Platform type: *Platform or marketplace*. Fund flow: customers pay the platform, then the platform pays sellers (**separate charges and transfers**).
   * Connect → **Settings → Onboarding / Express**: choose **Express** accounts, add the branding (name *Lot-ly*, icon, colour), and set the support/terms URLs (`https://lot-ly.com/terms`, `https://lot-ly.com/help`).
   * Connect → **Settings → Payouts**: leave Stripe's default payout schedule (sellers see it in their Express dashboard).
   * Fill in the **platform profile** and accept the platform responsibilities (the platform covers negative balances and disputes).
   * Country: the integration creates **US** accounts only.
3. **Copy the API keys.** Developers → **API keys**: the *Publishable key* (`pk_test_…`) and the *Secret key* (`sk_test_…`). A restricted key also works if it can write Accounts, Account Links, Checkout Sessions, Transfers (and reversals) and Refunds, and read PaymentIntents.
4. **Create two webhook endpoints** (Developers → **Webhooks → Add endpoint**), both with the URL
   `https://lot-ly-api.dean-holdings-fcc.workers.dev/api/stripe/webhook`
   * **Endpoint 1, "Events on your account"** → `payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`, `charge.dispute.created`. Copy its **Signing secret** (`whsec_…`).
   * **Endpoint 2, "Events on Connected accounts"** (this is the Connect option) → `account.updated`. Copy its **Signing secret** too (Stripe gives each endpoint its own).
5. **Set the secrets** (from `/workspace/lot-ly/api`; each command prompts for the value, so nothing lands in shell history or git):
   ```
   wrangler secret put STRIPE_SECRET_KEY
   wrangler secret put STRIPE_WEBHOOK_SECRET            # Endpoint 1's whsec_…
   wrangler secret put STRIPE_WEBHOOK_SECRET_CONNECT    # Endpoint 2's whsec_… (optional but needed for payout-status updates)
   wrangler secret put STRIPE_PUBLISHABLE_KEY
   ```
   (`STRIPE_WEBHOOK_SECRET` also accepts several comma-separated secrets if you prefer one variable.)
6. **Flip the flag.** In `api/wrangler.toml` change `STRIPE_ENABLED = "false"` to `"true"` and deploy the API (`cd api && wrangler deploy`). No site redeploy is needed.
7. **Check it is on.** `curl https://lot-ly-api.dean-holdings-fcc.workers.dev/api/config` should show `"stripe_enabled": true`. Wallet shows **Set up payouts** and the Help Center switches to the card wording.
8. **Test mode run-through** (Stripe test cards and test onboarding data):
   * As a seller: Wallet → *Set up payouts* → complete Express onboarding with Stripe's test data (the test phone/ID/bank shortcuts are offered on the page). Wallet should flip to *Payouts active* after the `account.updated` webhook.
   * As a buyer: buy an item, pay with `4242 4242 4242 4242` (any future date and CVC). The order should go from *Awaiting payment* to *pending* and the seller gets a notification. Try `4000 0000 0000 0002` for a decline and *Pay now* to retry.
   * Ship, deliver, confirm. In Stripe → Transfers you should see a transfer of **item + shipping** to the connected account. The fee stays on the platform.
   * Open a claim and let the seller refund it: Stripe → Payments shows the full refund.
   * Developers → Webhooks → each endpoint: deliveries should all be `200`. Failed deliveries are retried by Stripe; replays are safe (idempotent by event id).
9. **Go live.** Complete Stripe's account activation, switch the dashboard to **live mode**, repeat steps 2–4 for live mode (live keys, and two **new** live webhook endpoints with **new** signing secrets), re-run the four `wrangler secret put` commands with the live values, then run one small real purchase and refund.

## Switching it off again
Set `STRIPE_ENABLED = "false"` and deploy the API. New checkouts go back to the ledger immediately. Card orders that already exist keep working as long as the secrets stay set (transfers, refunds and webhooks continue). Remove the secrets only when no card order is `awaiting_payment`, `transfer_due` or refundable.

## Operations notes
* Money state lives on `orders`: `payment_method` (`ledger`|`stripe`), `payment_status` (`unpaid`|`paid`|`failed`|`refunded`), `payout_status` (`pending` → `transfer_due` → `transferring` → `paid`, or `refunding` → `refunded`), plus the Stripe ids (never sent to the browser).
* `stripe_events` stores each processed webhook event id (pruned after 90 days) for idempotency. Handlers are also idempotent on their own, and every Stripe write sends an `Idempotency-Key` (`transfer_<order>`, `refund_<order>`, `reversal_<order>`, `acct_<user>`, `cs_<order>_…`).
* The cron (every 10 minutes) expires unpaid orders and retries transfers that are waiting on a seller or failed.
* Flags raised for admins: `dispute`, `refunded_in_stripe`, `partial_refund_in_stripe`, `amount_mismatch`, `payment_on_ledger_order`. Clearing a flag does not move money; it only releases the payout hold.
* Not supported yet: non-US sellers, partial refunds from the app, saved cards, the Payment Element (the hosted Checkout page is used instead; `STRIPE_PUBLISHABLE_KEY` is exposed through `/api/config` so the Payment Element can be added later without another flag).

## Tests
* `cd api && npm test` includes `tests/stripe.test.mjs` (REST shapes, flag gating, Web Crypto signature checks with a test secret, replay tolerance) and `tests/payments.test.mjs` (webhook idempotency, transfers, refunds, expiry, onboarding, against SQLite with mocked Stripe responses).
* `cd api && E2E_SCHEMA=/path/to/schema-only-export.sql npm run test:e2e-stripe` boots the real Worker with `wrangler dev --local` against `tests/e2e-stripe/mock-stripe.mjs` (no network, fake keys) and covers: flag off and secrets unset, flag off with secrets, onboarding, single / bundle / accepted-offer card orders, payment failure and retry, duplicate webhooks, bad and stale signatures, auto-confirm, claim refunds, disputes, held payouts, abandoned checkouts and late payments.
  Export the schema with `wrangler d1 export lot-ly-db --remote --no-data --output schema.sql` (the base tables predate the migration files).

## Checkout wording (F49)
- Checkout opens with **How you'll get it** (shipped to you with the shipping cost, or local pickup with the city and "no address needed"), then the prices, then the address. The item page shows the same choice in one line above the Buyer Protection box.
- Each charge has one short line: the Buyer Protection fee says it covers a full refund if the item doesn't arrive or isn't as described. The last row reads **You pay**.
- **How this works** opens on demand and says what you pay (5% of the item price plus $0.70), when the seller is paid (after you confirm, or by itself 2 days after delivery) and what to do if something is wrong (open a claim within 2 days of delivery). The wording matches the item page.
