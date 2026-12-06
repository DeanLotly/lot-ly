# Lot-ly end-to-end regression suite

Playwright (`playwright-core` + system Chrome) drives the real UI at **desktop 1280×900** and **mobile 390×844**
(iPhone UA, touch) against a target URL. No outside services are used: every account is a throwaway
`qa-e2e-<label>-<run>@lot-ly.test` user (a reserved `.test` domain; no email is ever written or sent).

```sh
cd e2e && npm install                         # once
node bootstrap-admin.mjs                      # once: creates .admin.json (gitignored) with a throwaway admin session
export E2E_ADMIN_TOKEN=$(node -p "require('./.admin.json').token")

node run.mjs --quick                          # quick subset against production  (= npm run e2e:prod from the repo root)
node run.mjs                                  # full suite against production
node run.mjs --base http://127.0.0.1:4190     # against a local build (npm run e2e:local); it still uses the production API
node run.mjs --only "auction" --project mobile --verbose --retries 0
node run.mjs --cleanup-only                   # delete every qa-e2e account and its data (D1 + R2)
```

From the repo root: `npm run smoke`, `npm run e2e:prod`, and `npm run verify:prod` (both, run after every deploy).

## Flows
01 register + onboarding · 02 create listing (photos, attributes) · 03 buy now → ship with tracking → deliver → confirm → review ·
04 search/filters with URL state · 05 favorite + price drop · 06 offer → counter → accept → checkout · 07 bundle tray checkout ·
08 auction proxy bid / outbid / quick-bid · 09 chat with photo + safety banner · 10 claim open + resolve · 11 return ·
12 vacation mode, bulk price · 13 saved search, follow, share fallback · 14 help + support ticket · 15 wallet + CSV ·
16 PWA offline page · 17 layout sweep (no horizontal overflow at 390/768/1024/1280, CLS budget on public and account pages).
18–38 later features (auth, sales, claims, and more) · 39 follow from the item page and the public shop Sold tab.

Every test also fails on an unexpected console error, page error or failed request (allow-list in `lib/config.mjs`:
Unsplash/Pexels egress blocks, Cloudflare analytics beacon, aborted in-flight fetches).

## How it works
- Seeding and teardown go through admin-only routes (`POST /api/admin/e2e/seed-user|cleanup`, `GET /api/admin/e2e/status`).
  They only ever match `qa-e2e-*@lot-ly.test`. Seeded users are backdated 40 days so trust limits for new accounts do not apply.
- Each run has a run id; `--run <id>` reuses one. Teardown runs even after a failure unless `--keep` is passed.
- A failing test is retried once; a pass on retry is reported as **flaky**. `--retries 0` disables that.
- Artifacts (screenshots, console logs) land in `e2e/artifacts/` (gitignored).
- Registration is rate limited to 8/hour/IP, so the register test is part of the quick subset on purpose but should not be looped.
- The public lots list is edge cached for ~45 s; tests add `&cb=` to read fresh data.
- Env: `E2E_BASE`, `E2E_API`, `E2E_ADMIN_TOKEN`, `E2E_RETRIES`, `CHROME_PATH`, `E2E_ARTIFACTS`.

## Running against a local API (wrangler dev)
Set `E2E_LOCAL_IMAGES=1`, and `E2E_ADMIN_TOKEN` to a local admin session, then pass `--base` and `--api`. A local run has no demo seller and cannot load the production image host, so three tests adapt when `E2E_LOCAL_IMAGES` is set: the chat photo only has to be in the thread, and the axe shop page checks the test member's own shop instead of "priya". With that the whole quick suite passes locally with no known failures.

