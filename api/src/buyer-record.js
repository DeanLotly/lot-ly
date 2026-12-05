// Feature 44: the buyer track-record chip a seller sees on offers and bids.
//   completed purchases, member since, and "no unpaid orders" ONLY when that is true.
// Unpaid-item strikes are never returned: a buyer with strikes simply has no `no_unpaid` flag, and the chip says nothing.
export const MAX_RECORD_IDS = 50;

const unique = (ids) => [...new Set((ids || []).filter(Boolean))].slice(0, MAX_RECORD_IDS);

/** Three indexed reads for up to 50 buyers. Returns Map(buyerId -> { completed_purchases, member_since, no_unpaid? }). */
export const buyerRecords = async (env, buyerIds) => {
  const ids = unique(buyerIds);
  const out = new Map();
  if (!ids.length) return out;
  const ph = ids.map(() => "?").join(",");
  const [users, bought, struck] = await Promise.all([
    env.DB.prepare(`SELECT id, created_at, email_verified_at FROM users WHERE id IN (${ph})`).bind(...ids).all(),
    env.DB.prepare(`SELECT buyer_id, COUNT(*) AS n FROM orders WHERE buyer_id IN (${ph}) AND status IN ('delivered', 'picked_up', 'confirmed') GROUP BY buyer_id`).bind(...ids).all(),
    env.DB.prepare(`SELECT buyer_id, COUNT(*) AS n FROM buyer_strikes WHERE buyer_id IN (${ph}) GROUP BY buyer_id`).bind(...ids).all().catch(() => ({ results: [] })),
  ]);
  const n = (rows) => new Map((rows.results || []).map((r) => [r.buyer_id, Number(r.n) || 0]));
  const purchases = n(bought), strikes = n(struck);
  for (const u of users.results || []) {
    const rec = { completed_purchases: purchases.get(u.id) || 0, member_since: Number(u.created_at) || null };
    if (!strikes.get(u.id)) rec.no_unpaid = true;   // only ever present when true
    if (!u.email_verified_at) rec.email_unverified = true; // Feature 46: only present when true; their offers wait for you instead of auto-accepting
    out.set(u.id, rec);
  }
  return out;
};

/** Add `buyer_record` to each row whose buyer id is `idOf(row)`. Best-effort: a failure leaves the rows untouched. */
export const attachBuyerRecords = async (env, rows, idOf) => {
  try {
    const list = rows || [];
    const recs = await buyerRecords(env, list.map(idOf));
    for (const r of list) {
      const rec = recs.get(idOf(r));
      if (rec) r.buyer_record = rec;
    }
  } catch (_e) { /* the chip is a nicety */ }
  return rows;
};
