// A tiny in-process mock of the parts of the Stripe REST API that Lot-ly uses. Test-only: it never talks to Stripe.
import http from "node:http";

export function startMockStripe({ port = 0, secretKey = "sk_test_mock_local" } = {}) {
  const calls = [];
  const idem = new Map();
  const st = { n: 0, accounts: {}, sessions: {}, intents: {}, transfers: {}, refunds: {}, reversals: {} };
  const next = (p) => `${p}_mock_${++st.n}`;
  const flat = (params) => Object.fromEntries(params.entries());

  const route = (method, path, form, origin) => {
    let m;
    if (method === "POST" && path === "/v1/accounts") {
      const id = next("acct");
      st.accounts[id] = { id, object: "account", details_submitted: false, payouts_enabled: false, capabilities: { transfers: "inactive" }, requirements: { currently_due: ["external_account"], disabled_reason: null }, metadata: { user_id: form["metadata[user_id]"] } };
      return { status: 200, body: st.accounts[id] };
    }
    if (method === "POST" && path === "/v1/account_links") {
      if (!st.accounts[form.account]) return { status: 404, body: { error: { type: "invalid_request_error", code: "resource_missing", message: "No such account" } } };
      return { status: 200, body: { object: "account_link", url: `${origin}/connect/setup/${form.account}`, expires_at: 0 } };
    }
    if (method === "GET" && (m = path.match(/^\/v1\/accounts\/([^/]+)$/))) {
      const a = st.accounts[m[1]];
      return a ? { status: 200, body: a } : { status: 404, body: { error: { code: "resource_missing", message: "No such account" } } };
    }
    if (method === "POST" && path === "/v1/checkout/sessions") {
      let total = 0;
      for (let i = 0; form[`line_items[${i}][price_data][unit_amount]`]; i++) total += Number(form[`line_items[${i}][price_data][unit_amount]`]) * Number(form[`line_items[${i}][quantity]`] || 1);
      const id = next("cs");
      const pi = next("pi");
      const meta = { order_id: form["payment_intent_data[metadata][order_id]"], buyer_id: form["payment_intent_data[metadata][buyer_id]"], seller_id: form["payment_intent_data[metadata][seller_id]"] };
      st.sessions[id] = { id, object: "checkout.session", status: "open", payment_status: "unpaid", url: `${origin}/pay/${id}`, payment_intent: pi, amount_total: total, currency: "usd", client_reference_id: form.client_reference_id, expires_at: Number(form.expires_at) };
      st.intents[pi] = { id: pi, object: "payment_intent", amount: total, amount_received: 0, currency: "usd", metadata: meta, transfer_group: form["payment_intent_data[transfer_group]"], latest_charge: null, refunded: 0, session: id };
      return { status: 200, body: st.sessions[id] };
    }
    if (method === "GET" && (m = path.match(/^\/v1\/checkout\/sessions\/([^/]+)$/))) {
      const s = st.sessions[m[1]];
      return s ? { status: 200, body: s } : { status: 404, body: { error: { code: "resource_missing", message: "No such session" } } };
    }
    if (method === "POST" && (m = path.match(/^\/v1\/checkout\/sessions\/([^/]+)\/expire$/))) {
      const s = st.sessions[m[1]];
      if (!s) return { status: 404, body: { error: { code: "resource_missing", message: "No such session" } } };
      if (s.status !== "open") return { status: 400, body: { error: { type: "invalid_request_error", message: "Only open sessions can be expired" } } };
      s.status = "expired";
      return { status: 200, body: s };
    }
    if (method === "POST" && path === "/v1/transfers") {
      const pi = Object.values(st.intents).find((i) => i.latest_charge && i.latest_charge === form.source_transaction);
      if (form.source_transaction && !pi) return { status: 400, body: { error: { message: "No such charge" } } };
      if (pi && Number(form.amount) > pi.amount) return { status: 400, body: { error: { message: "Transfer exceeds the charge" } } };
      if (!st.accounts[form.destination]) return { status: 400, body: { error: { message: "No such destination" } } };
      const id = next("tr");
      st.transfers[id] = { id, object: "transfer", amount: Number(form.amount), currency: form.currency, destination: form.destination, transfer_group: form.transfer_group, source_transaction: form.source_transaction || null, reversed: 0 };
      return { status: 200, body: st.transfers[id] };
    }
    if (method === "POST" && (m = path.match(/^\/v1\/transfers\/([^/]+)\/reversals$/))) {
      const t = st.transfers[m[1]];
      if (!t) return { status: 404, body: { error: { message: "No such transfer" } } };
      const id = next("trr");
      t.reversed += Number(form.amount);
      st.reversals[id] = { id, transfer: t.id, amount: Number(form.amount) };
      return { status: 200, body: st.reversals[id] };
    }
    if (method === "POST" && path === "/v1/refunds") {
      const pi = st.intents[form.payment_intent];
      if (!pi || !pi.amount_received) return { status: 400, body: { error: { code: "charge_not_paid", message: "The payment has not been captured" } } };
      const amount = Number(form.amount || pi.amount_received - pi.refunded);
      if (pi.refunded + amount > pi.amount_received) return { status: 400, body: { error: { code: "charge_already_refunded", message: "Refund exceeds the charge" } } };
      pi.refunded += amount;
      const id = next("re");
      st.refunds[id] = { id, object: "refund", amount, payment_intent: pi.id, status: "succeeded" };
      return { status: 200, body: st.refunds[id] };
    }
    // ---- test controls (not part of Stripe) ----
    if (method === "POST" && (m = path.match(/^\/__control\/pay\/([^/]+)$/))) {
      const s = st.sessions[m[1]];
      if (!s || s.status !== "open") return { status: 400, body: { error: { message: "session not open" } } };
      s.status = "complete"; s.payment_status = "paid";
      const pi = st.intents[s.payment_intent];
      pi.amount_received = pi.amount;
      pi.latest_charge = next("ch");
      return { status: 200, body: { ...pi, status: "succeeded" } };
    }
    if (method === "POST" && (m = path.match(/^\/__control\/account-ready\/([^/]+)$/))) {
      const a = st.accounts[m[1]];
      if (!a) return { status: 404, body: { error: { message: "no account" } } };
      Object.assign(a, { details_submitted: true, payouts_enabled: true, capabilities: { transfers: "active" }, requirements: { currently_due: [], disabled_reason: null } });
      return { status: 200, body: a };
    }
    if (method === "GET" && path === "/__control/state") return { status: 200, body: { calls, ...st } };
    return { status: 404, body: { error: { message: `Unrecognized request URL: ${method} ${path}` } } };
  };

  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => { raw += c; });
    req.on("end", () => {
      const u = new URL(req.url, "http://x");
      const origin = `http://127.0.0.1:${server.address().port}`;
      const send = (status, body) => { res.writeHead(status, { "Content-Type": "application/json" }); res.end(JSON.stringify(body)); };
      const isStripe = u.pathname.startsWith("/v1/");
      if (isStripe && req.headers.authorization !== `Bearer ${secretKey}`) return send(401, { error: { type: "invalid_request_error", message: "Invalid API Key provided" } });
      const form = req.method === "GET" ? flat(u.searchParams) : flat(new URLSearchParams(raw));
      const key = req.headers["idempotency-key"];
      if (isStripe) calls.push({ method: req.method, path: u.pathname, form, idempotencyKey: key || null, version: req.headers["stripe-version"] || null });
      if (isStripe && key && req.method === "POST") {
        const prior = idem.get(key);
        if (prior) {
          if (prior.sig !== `${u.pathname}|${raw}`) return send(400, { error: { type: "idempotency_error", message: "Keys for idempotent requests can only be used with the same parameters" } });
          return send(prior.out.status, prior.out.body);
        }
      }
      const out = route(req.method, u.pathname, form, origin);
      if (isStripe && key && req.method === "POST" && out.status < 500) idem.set(key, { sig: `${u.pathname}|${raw}`, out });
      send(out.status, out.body);
    });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({
    port: server.address().port, calls, state: st, close: () => new Promise((r) => server.close(r)),
  })));
}

// Allow `node mock-stripe.mjs 4242` for manual poking.
if (import.meta.url === `file://${process.argv[1]}`) {
  const m = await startMockStripe({ port: Number(process.argv[2] || 4242) });
  console.log(`mock stripe listening on http://127.0.0.1:${m.port}`);
}
