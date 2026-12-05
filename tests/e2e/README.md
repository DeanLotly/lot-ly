# Lot-ly headless regression tests

These scripts check the live site (or a local preview) without any secrets. They use Playwright against system Chrome.

## Setup

```bash
cd tests/e2e
npm install
```

You need Google Chrome or Chromium installed. Override the binary with `CHROME_PATH` if it is not at `/usr/bin/google-chrome`.

## Environment

| Variable | Default | Purpose |
|---|---|---|
| `LOTLY_BASE` | `https://lot-ly.com` | Site origin (no trailing slash) |
| `LOTLY_API` | `https://lot-ly.com` | API origin (same origin as the site; set `LOTLY_QA_KEY` to skip the per-IP limits) |
| `CHROME_PATH` | `/usr/bin/google-chrome` | Chrome or Chromium executable |
| `SHOT_DIR` | `./shots` | Where `npm run mobile` writes PNG screenshots and `audit.json` |
| `LOTLY_TOKEN` | _(unset)_ | Optional session token so account, messages, sell, bundle and checkout screens are included |

No passwords, API tokens, or Cloudflare credentials belong here. To capture signed-in screens, register a throwaway account in the UI (or via `POST /api/register`) and pass only that session token as `LOTLY_TOKEN`.

## Run

```bash
# robots.txt, sitemap.xml, canonical tags, meta, help pages
npm run seo

# reset-password / verify-email / unsubscribe pages and the forgot-password modal (no accounts created, no email sent)
npm run email-pages

# 375×812 and 414×896 screenshots + overflow / tap-target audit
npm run mobile

# both
npm test
```

`npm run seo` exits non-zero if robots, sitemap, or a required meta tag is missing. `npm run mobile` exits non-zero if a page has horizontal document overflow (wider than the viewport). Small typography chips and category tabs are allowed to be under 44px; the audit log still lists them.

## What is covered

- **SEO:** `/robots.txt`, `/sitemap.xml` (home, help, buyer-protection, terms, privacy, plus public listings/sellers from the API), canonical + description + Open Graph on `/`, `/search`, `/item/:id`, `/seller/:id`, and the help pages. Sitemap includes demo listings only when the API reports `show_demo: true`.
- **Mobile, public:** home, filters drawer, an item (gallery if the listing has several photos), a seller page.
- **Mobile, with `LOTLY_TOKEN`:** account tabs, notifications, sell form, and — if the token’s user can shop a bundle — the bundle picker and checkout.

Screenshots from a release pass also live outside the repo at `/workspace/lot-ly-notes/uitest/mobile/` (`before/` and `after/`, per viewport) for Feature 13 review.
