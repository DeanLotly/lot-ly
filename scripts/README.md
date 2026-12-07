# Lot-ly seed scripts

## `seed-listings.mjs`

Idempotent seed of 5 demo sellers (`users.is_demo = 1`) and the sample marketplace listings in `seed-listings.json`. Safe to re-run: existing bids are preserved (`current_bid` only moves up), end times are refreshed, and listings are reactivated.

```sh
export CLOUDFLARE_API_TOKEN=...
export CLOUDFLARE_ACCOUNT_ID=fcc1a7f0138fc7c918865da9bf321229
node scripts/seed-listings.mjs
```

A full run also reactivates the ended and sold samples. To seed only some listings, set `SEED_ONLY=id1,id2` (comma-separated listing ids). Listings may carry `image_width` and `image_height`; photos credited in `docs/photo-credits.md`.

The committed seed creates demo sellers with an unusable password hash (`!`), so they cannot be logged into from the repo alone. Messages still land on those accounts. To enable login (for example to reply as a seller), keep a local file — never committed — at `/workspace/lot-ly-notes/demo-sellers.json`:

```json
{ "sellers": [{ "id": "demo-mira", "password_hash": "<legacy or v1 hash>" }] }
```

Re-run the script to apply hashes. New accounts hash passwords with PBKDF2-SHA256 (see `docs/SECURITY.md`). Existing demo hashes may still be the legacy `SHA-256(password + "lotly-salt")` form; they keep working and are upgraded on the first successful login. A re-seed will not overwrite a `v1$` hash.

To remove the seed later:

```sql
DELETE FROM lots WHERE seller_id IN (SELECT id FROM users WHERE is_demo = 1);
DELETE FROM users WHERE is_demo = 1 AND id != 'demo';
```


## `smoke.mjs`

Post-deploy (and pre-deploy) smoke test. Loads the site in headless Chromium at desktop and mobile, asserts the home page renders listing cards with no console errors or uncaught exceptions, opens a listing, and checks key API endpoints.

```sh
# After every site or API deploy (production):
node scripts/smoke.mjs

# Before every deploy, against a local production build:
cd frontend && npm run build && npx vite preview --host 127.0.0.1 --port 4173
node scripts/smoke.mjs --base http://127.0.0.1:4173
```

Requires `playwright-core` (or `playwright`) on `NODE_PATH` and a Chrome/Chromium binary (`CHROME_PATH`, or `/usr/bin/google-chrome`).

Exit code 1 on failure. If a production smoke fails after a deploy, immediately roll back:

```sh
# Site worker
wrangler rollback --name yellow-scene-5a2b -y -m "smoke failed"
# API worker
wrangler rollback --name lot-ly-api -y -m "smoke failed"
```

Then fix and redeploy, running this script again before and after.


## Regression suite (`e2e/`)

`smoke.mjs` is the fast post-deploy check. The full UI regression suite lives in [`e2e/`](../e2e/README.md).
After every deploy run both: `npm run verify:prod` (= `npm run smoke && npm run e2e:prod`; needs `E2E_ADMIN_TOKEN`, see `e2e/README.md`). Roll back on failure as above.
