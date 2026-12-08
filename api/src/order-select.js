// The order columns the API reads, and how they are packed into one SELECT.
//
// WHY: Cloudflare D1 refuses a query that returns more than 100 columns ("too many columns in result set").
// The orders table passed 86 columns with migration 0072 (shipping labels), and `SELECT o.*` plus the joined
// listing/member/claim/return fields went over 100, so My orders and every order page answered 500.
// So the select lists its columns, packs the label columns and the return fields into one JSON column each,
// and unpackOrder() spreads them back out, so the rows look exactly as before.
//
// A NEW COLUMN ON orders MUST BE ADDED to ORDER_COLS (or ORDER_LABEL_COLS). api/tests/f74-order-select.test.mjs
// reads every migration and fails when a column is missing, or when the query would be near the 100 limit.

export const ORDER_COLS = [
  "id",
  "lot_id",
  "buyer_id",
  "seller_id",
  "amount",
  "fee",
  "total",
  "source",
  "status",
  "carrier",
  "tracking_number",
  "created_at",
  "shipped_at",
  "delivered_at",
  "confirmed_at",
  "updated_at",
  "payout_status",
  "refunded_at",
  "shipping",
  "shipping_type",
  "ship_name",
  "ship_line1",
  "ship_line2",
  "ship_city",
  "ship_state",
  "ship_zip",
  "ship_country",
  "checkout_completed_at",
  "subtotal",
  "discount",
  "discount_percent",
  "item_count",
  "late_ship_reminded_at",
  "picked_up_at",
  "usps_status",
  "usps_status_category",
  "usps_last_poll_at",
  "usps_next_poll_at",
  "usps_backoff_sec",
  "usps_accepted_at",
  "usps_flagged_at",
  "usps_flag_reason",
  "payment_method",
  "payment_status",
  "payment_expires_at",
  "payment_error",
  "paid_at",
  "stripe_session_id",
  "stripe_payment_intent",
  "stripe_charge_id",
  "stripe_transfer_id",
  "stripe_refund_id",
  "admin_flag",
  "admin_flag_note",
  "admin_flagged_at",
  "stripe_dispute_id",
  "cancelled_at",
  "cancel_by",
  "cancel_reason",
  "cancel_note",
  "cancel_requested_at",
  "cancel_request_reason",
  "cancel_request_note",
  "cancel_request_declined_at",
  "stock_line",
  "checkout_due_at",
  "handling_paused_seconds",
  "tax",
  "tax_state",
  "tax_calc_id",
  "tax_txn_id",
  "tax_notice",
  "tax_mode",
];

export const ORDER_LABEL_COLS = [
  "label_provider",
  "label_status",
  "label_shipment_id",
  "label_tracker_id",
  "label_service",
  "label_cost_cents",
  "label_pdf_url",
  "label_qr_url",
  "label_error",
  "label_attempts",
  "label_next_attempt_at",
  "label_bought_at",
  "label_voided_at",
];

// [key on the order row, column on the returns table]
export const ORDER_RETURN_FIELDS = [
  ["return_id", "id"],
  ["return_status", "status"],
  ["return_reason", "reason"],
  ["return_policy_days", "policy_days"],
  ["return_carrier", "carrier"],
  ["return_tracking_number", "tracking_number"],
  ["return_decline_reason", "decline_reason"],
  ["return_requested_at", "requested_at"],
];

const sqlJson = (pairs) => `json_object(${pairs.map(([k, expr]) => `'${k}', ${expr}`).join(", ")})`;

/** Column list for `FROM orders o` (use in place of o.*). */
export const orderColumnsSql = () => [
  ...ORDER_COLS.map((c) => `o.${c}`),
  `${sqlJson(ORDER_LABEL_COLS.map((c) => [c, `o.${c}`]))} AS label_json`,
].join(", ");

/** The correlated subquery that packs the order's return into one column. */
export const orderReturnSql = () =>
  `(SELECT ${sqlJson(ORDER_RETURN_FIELDS.map(([k, c]) => [k, `r.${c}`]))} FROM returns r WHERE r.order_id = o.id) AS return_json`;

/** Put the packed columns back as plain fields. Safe to call on a row that was not packed. */
export const unpackOrder = (row) => {
  if (!row || typeof row !== "object") return row;
  const out = { ...row };
  if ("label_json" in out) {
    let l = {};
    try { l = JSON.parse(out.label_json || "{}") || {}; } catch (_e) { l = {}; }
    for (const c of ORDER_LABEL_COLS) out[c] = l[c] === undefined ? null : l[c];
    delete out.label_json;
  }
  if ("return_json" in out) {
    let r = null;
    try { r = out.return_json ? JSON.parse(out.return_json) : null; } catch (_e) { r = null; }
    for (const [k] of ORDER_RETURN_FIELDS) out[k] = r && r[k] !== undefined ? r[k] : null;
    delete out.return_json;
  }
  return out;
};
