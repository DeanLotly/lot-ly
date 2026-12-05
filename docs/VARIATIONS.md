# Feature 41: multi-quantity listings and variations

Buy-now listings can carry stock. Auctions stay single-item, and classic single-item listings behave exactly as before.

## Data (migration 0039)

| Column / table | Meaning |
| --- | --- |
| `lots.quantity` | `NULL` = classic single item (old behaviour). Otherwise the units left; with variations it is the sum of the variants. |
| `lots.variant_dims` | JSON list of up to 2 option names, e.g. `["Size","Colour"]`. |
| `lots.price_from` | Lowest in-stock price when variant prices differ from the listing price (shown as "from $X"). |
| `lot_variants` | One row per combination: `opt1`, `opt2`, `size` (normalised value of a Size option, for search), `quantity >= 0`, optional `price_cents` and `image_key`. |
| `order_items.variant_id / variant_label / quantity / unit_price / stock_line` | What was bought. `price` stays the line total so existing sums keep working. |
| `orders.stock_line` | 1 when the order came out of stock. The unique "one order per lot" indexes now apply only to classic lines. |
| `offers.variant_id / variant_label`, `offer_items.variant_id / variant_label` | The option an offer is for. |

## Selling out stock without overselling

Every sale is one D1 batch (`api/src/stock.js`, `sellFromStock`):

1. `UPDATE lot_variants SET quantity = quantity - :q WHERE id = :v AND lot_id = :l AND quantity >= :q AND <listing active, fixed>`
   (or the same on `lots` for quantity-only listings);
2. `INSERT INTO orders ... SELECT ... WHERE changes() = 1`;
3. `INSERT INTO order_items ... SELECT ... WHERE changes() = 1`;
4. keep `lots.quantity` in step and mark the listing `sold` when it reaches 0, both guarded on the new line existing.

D1 runs a batch as one serialised transaction, so a buyer who loses the race gets `409 out_of_stock` and nothing is written.
Bundles use the same guarded pair per stocked item inside the bundle batch; the existing count guard aborts the whole bundle.

Restock happens in triggers, atomically with the change: an order becoming `refunded` (every cancel / refund / return path)
adds its units back and turns a sold-out listing active again; deleting an unpaid card order's lines does the same.

## API

- `POST /api/lots`, `PUT /api/lots/:id`: `quantity` (blank or 1 = single item) or `variants: { dims, variants: [{ opt1, opt2, quantity, price_cents, image_key }] }`. A sold-out stocked listing stays editable so it can be restocked.
- `GET /api/lots/:id`: `variants`, `variant_dims`, `quantity`, `stocked`, `sold_out`.
- `GET|POST /api/checkout`: `variant_id`, `quantity` (1-10, within stock).
- `POST /api/offers`: `variant_id` is required on a variation listing; an accepted offer buys one unit and never changes the listing price.
- Bundles (`/api/bundles/quote|checkout`, bundle offers): `variants: { lotId: variantId }`.
- `GET /api/lots?size=M` also matches variation listings with size M in stock.
- `GET /api/stats`: `stock.listings` (units left) and `stock.recent` (latest stock sales with variant and quantity).

Orders, notifications and thread messages show the line as e.g. "Size: M · Colour: Blue × 2".
