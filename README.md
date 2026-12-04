# Lot-ly — Cloudflare Starter

Pure Cloudflare stack for the Lot-ly auction app.

## Stack
- Frontend: Vite + React → Cloudflare Pages
- API: Cloudflare Workers
- Database: D1 (SQLite)
- Images: R2
- Auth: Clerk (add later)
- Payments: Stripe (add later)
- Shipping: Shippo (add later)

## Project structure
```
lot-ly/
├── frontend/          # Vite + React (Pages)
├── worker/            # Cloudflare Worker (API)
├── schema.sql         # D1 schema
└── README.md
```

## Quick start
1. Install Wrangler: `npm install -g wrangler`
2. Login: `wrangler login`
3. Create D1 database: `wrangler d1 create lot-ly-db`
4. Apply schema: `wrangler d1 execute lot-ly-db --file=schema.sql`
5. Deploy worker: `cd worker && wrangler deploy`
6. Deploy frontend: connect `frontend/` to Cloudflare Pages

## Next steps
- Wire Clerk auth
- Add create-lot + bid endpoints
- Auction countdown logic
- R2 image upload
