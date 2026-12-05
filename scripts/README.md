# Lot-ly seed scripts

## `seed-listings.mjs`

Idempotent seed of 5 demo sellers (`users.is_demo = 1`) and the sample marketplace listings in `seed-listings.json`. Safe to re-run: existing bids are preserved (`current_bid` only moves up), end times are refreshed, and listings are reactivated.

```sh
export CLOUDFLARE_API_TOKEN=...
export CLOUDFLARE_ACCOUNT_ID=fcc1a7f0138fc7c918865da9bf321229
node scripts/seed-listings.mjs
```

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
