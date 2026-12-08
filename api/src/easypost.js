/**
 * EasyPost shipping provider (https://docs.easypost.com). The platform buys every label from its own EasyPost Wallet.
 *
 * Provider interface (see ship-provider.js): rates, buyLabel, voidLabel, verifyAddress, verifyWebhook, parseWebhook.
 *   POST /v2/shipments               rates (one call returns every carrier's rates)
 *   POST /v2/shipments/{id}/buy      buy a label for one rate; options.label_format = PDF
 *   POST /v2/shipments/{id}/forms    {form:{type:"label_qr_code"}}  USPS Label Broker QR code (best effort)
 *   POST /v2/shipments/{id}/refund   void an unused label
 *   POST /v2/addresses               {address, verify:true}  delivery + ZIP+4 check
 * Webhooks: Event {description:"tracker.updated", result: Tracker}. Signed with an HMAC (X-Hmac-Signature-V2, or the older
 * X-Hmac-Signature) using the webhook_secret set when the webhook is created. Test keys start with EZTK, live with EZAK.
 */
export const EASYPOST_BASE = "https://api.easypost.com/v2";
export const WEBHOOK_TOLERANCE_SEC = 5 * 60;

const enc = new TextEncoder();
const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

export const hmacHex = async (secret, data) => {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, typeof data === "string" ? enc.encode(data) : data));
};

const safeEqual = (a, b) => {
  const x = String(a || ""), y = String(b || "");
  if (x.length !== y.length) return false;
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return d === 0;
};

const cents = (v) => {
  const n = Math.round(parseFloat(v) * 100);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

export const isTestKey = (env) => /^EZTK/.test(String((env && env.EASYPOST_API_KEY) || ""));

/** Lot-ly address ({name,line1,line2,city,state,zip,country}) to EasyPost's field names. */
export const toEasyPostAddress = (a) => ({
  name: a.name || undefined,
  street1: a.line1 || a.street1 || undefined,
  street2: a.line2 || a.street2 || undefined,
  city: a.city || undefined,
  state: a.state || undefined,
  zip: a.zip || undefined,
  country: a.country && !/^(us|usa|united states.*)$/i.test(String(a.country).trim()) ? String(a.country).trim().toUpperCase().slice(0, 2) : "US",
  phone: a.phone || undefined,
});

/** One EasyPost rate to a Lot-ly rate. */
export const normalizeRate = (r, shipmentId) => ({
  id: r.id, shipment_id: shipmentId || r.shipment_id || null, carrier: String(r.carrier || "").toUpperCase(), service: r.service || "",
  cents: cents(r.rate), days: r.delivery_days != null ? Number(r.delivery_days) : null,
});

export class EasyPostProvider {
  constructor(env, { fetchImpl } = {}) {
    this.env = env || {};
    this.fetchImpl = fetchImpl || ((...a) => fetch(...a));
    this.name = "easypost";
  }

  get base() { return String(this.env.EASYPOST_API_BASE || EASYPOST_BASE).replace(/\/$/, ""); }
  get testMode() { return isTestKey(this.env); }

  async call(method, path, body) {
    const key = this.env.EASYPOST_API_KEY;
    if (!key) return { ok: false, status: 0, error: "EasyPost is not set up", data: null };
    let res;
    try {
      res = await this.fetchImpl(this.base + path, {
        method,
        headers: { Authorization: "Basic " + btoa(key + ":"), "Content-Type": "application/json", Accept: "application/json" },
        body: body ? JSON.stringify(body) : undefined,
        signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined,
      });
    } catch (e) {
      return { ok: false, status: 0, error: "Could not reach the shipping service", data: null };
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const msg = data && data.error && (data.error.message || (typeof data.error === "string" ? data.error : null));
      return { ok: false, status: res.status, error: String(msg || "Shipping service error " + res.status).slice(0, 300), data };
    }
    return { ok: true, status: res.status, data };
  }

  /** Rates for one parcel. Returns { ok, shipment_id, rates[] } (cheapest first) or { ok:false, error }. */
  async rates({ from, to, parcel }) {
    const r = await this.call("POST", "/shipments", {
      shipment: {
        from_address: toEasyPostAddress(from), to_address: toEasyPostAddress(to),
        parcel: { length: parcel.length_in, width: parcel.width_in, height: parcel.height_in, weight: parcel.weight_oz },
        options: { label_format: "PDF", label_size: "4x6" },
      },
    });
    if (!r.ok) return { ok: false, error: r.error };
    const s = r.data || {};
    const rates = (s.rates || []).map((x) => normalizeRate(x, s.id)).filter((x) => x.id && x.cents != null).sort((a, b) => a.cents - b.cents);
    if (!rates.length) {
      const msg = (s.messages || []).map((m) => m.message).filter(Boolean)[0];
      return { ok: false, error: msg ? String(msg).slice(0, 200) : "No shipping rates for this parcel" };
    }
    return { ok: true, shipment_id: s.id, rates };
  }

  /** Buy the label for one rate of a shipment made by rates(). */
  async buyLabel({ shipment_id, rate_id }) {
    const r = await this.call("POST", `/shipments/${encodeURIComponent(shipment_id)}/buy`, { rate: { id: rate_id } });
    if (!r.ok) return { ok: false, error: r.error };
    const s = r.data || {};
    const pl = s.postage_label || {};
    const sel = s.selected_rate || {};
    const label_url = pl.label_pdf_url || pl.label_url || null;
    if (!s.tracking_code || !label_url) return { ok: false, error: "The label came back incomplete" };
    return {
      ok: true, shipment_id: s.id || shipment_id, tracking_number: s.tracking_code, tracker_id: (s.tracker && s.tracker.id) || null,
      carrier: String(sel.carrier || "USPS").toUpperCase(), service: sel.service || null, cents: cents(sel.rate),
      label_url, label_type: pl.label_pdf_url ? "pdf" : (pl.label_file_type || "png"),
    };
  }

  /**
   * Ask for a carrier pickup of a purchased shipment (https://docs.easypost.com/docs/pickups). `date` is YYYY-MM-DD, `address` is the
   * Lot-ly address (with a phone). Returns { ok, pickup_id, rates:[{carrier,service,cents}] }. Nothing is booked until buyPickup().
   */
  async createPickup({ shipment_id, address, date, instructions, reference }) {
    const r = await this.call("POST", "/pickups", {
      pickup: {
        reference: reference || undefined,
        shipment: { id: shipment_id },
        address: toEasyPostAddress(address),
        min_datetime: `${date} 09:00:00`, max_datetime: `${date} 17:00:00`,
        is_account_address: false,
        instructions: instructions || undefined,
      },
    });
    if (!r.ok) return { ok: false, error: r.error };
    const p = r.data || {};
    const rates = (p.pickup_rates || []).map((x) => ({ carrier: String(x.carrier || "").toUpperCase(), service: x.service || "", cents: cents(x.rate) })).filter((x) => x.service && x.cents != null);
    if (!p.id) return { ok: false, error: "The pickup request came back incomplete" };
    if (!rates.length) {
      const msg = (p.messages || []).map((m) => m.message || m.carrier_message || (typeof m === "string" ? m : "")).filter(Boolean)[0];
      return { ok: false, error: msg ? String(msg).slice(0, 200) : "USPS has no pickup available for that day", pickup_id: p.id };
    }
    return { ok: true, pickup_id: p.id, rates };
  }

  /** Book the chosen pickup rate (by carrier and service name). */
  async buyPickup({ pickup_id, carrier, service }) {
    const r = await this.call("POST", `/pickups/${encodeURIComponent(pickup_id)}/buy`, { carrier, service });
    if (!r.ok) return { ok: false, error: r.error };
    const p = r.data || {};
    if (String(p.status || "").toLowerCase() !== "scheduled") return { ok: false, error: "The carrier did not confirm the pickup" };
    return { ok: true, confirmation: p.confirmation ? String(p.confirmation) : null, cents: cents((p.pickup_rates || []).find((x) => x.service === service && String(x.carrier || "").toUpperCase() === String(carrier).toUpperCase())?.rate) };
  }

  /** Cancel a pickup before it happens. */
  async cancelPickup(pickup_id) {
    const r = await this.call("POST", `/pickups/${encodeURIComponent(pickup_id)}/cancel`);
    if (!r.ok) return { ok: false, error: r.error };
    return String((r.data && r.data.status) || "").toLowerCase() === "canceled" ? { ok: true } : { ok: false, error: "The carrier did not confirm the cancellation" };
  }

  /** USPS Label Broker QR code so the seller can print at a Post Office. Never throws; null when not available. */
  async qrCode(shipment_id) {
    const r = await this.call("POST", `/shipments/${encodeURIComponent(shipment_id)}/forms`, { form: { type: "label_qr_code" } });
    if (!r.ok) return null;
    const f = ((r.data && r.data.forms) || []).find((x) => x.form_type === "label_qr_code");
    return (f && f.form_url) || null;
  }

  /** Ask for a refund of an unused label. state: 'requested' | 'refunded' | 'rejected' | 'none'. */
  async voidLabel(shipment_id) {
    const r = await this.call("POST", `/shipments/${encodeURIComponent(shipment_id)}/refund`);
    if (!r.ok) return { ok: false, error: r.error };
    const st = String((r.data && r.data.refund_status) || "").toLowerCase();
    const state = st === "refunded" ? "refunded" : st === "rejected" ? "rejected" : st === "submitted" ? "requested" : "none";
    return { ok: state !== "rejected" && state !== "none", state, error: state === "rejected" ? "The carrier did not accept the refund. The label may already be in use." : state === "none" ? "This label can't be refunded." : null };
  }

  /** Delivery check. Returns { ok, deliverable, address, residential, errors[] }; ok:false only when the service itself failed. */
  async verifyAddress(addr) {
    const r = await this.call("POST", "/addresses", { address: toEasyPostAddress(addr), verify: true });
    if (!r.ok) return { ok: false, error: r.error };
    const a = r.data || {};
    const v = (a.verifications && a.verifications.delivery) || {};
    const errors = (v.errors || []).map((e) => String(e.message || e.code || "").slice(0, 160)).filter(Boolean);
    return {
      ok: true, deliverable: v.success === true, errors,
      residential: typeof a.residential === "boolean" ? a.residential : null,
      address: { name: addr.name || a.name || "", line1: a.street1 || addr.line1 || "", line2: a.street2 || addr.line2 || "", city: a.city || addr.city || "", state: a.state || addr.state || "", zip: a.zip || addr.zip || "", country: a.country || "US" },
    };
  }

  /**
   * Check a webhook request. Prefers X-Hmac-Signature-V2 (timestamp + METHOD + x-path + body, 5 minute window here),
   * falls back to the older X-Hmac-Signature (body only). Returns { ok, reason }.
   */
  async verifyWebhook(rawBody, headers, { now, method = "POST" } = {}) {
    const secret = this.env.EASYPOST_WEBHOOK_SECRET;
    if (!secret) return { ok: false, reason: "no_secret" };
    const h = (k) => (headers && typeof headers.get === "function" ? headers.get(k) : null);
    const v2 = h("x-hmac-signature-v2");
    if (v2) {
      const ts = h("x-timestamp"), path = h("x-path");
      if (!ts || !path) return { ok: false, reason: "missing_headers" };
      const when = Date.parse(ts);
      if (!Number.isFinite(when)) return { ok: false, reason: "bad_timestamp" };
      const nowSec = now || Math.floor(Date.now() / 1000);
      const age = nowSec - Math.floor(when / 1000);
      if (age > WEBHOOK_TOLERANCE_SEC || age < -60) return { ok: false, reason: "stale" };
      const want = "hmac-sha256-hex=" + await hmacHex(secret, ts + method.toUpperCase() + path + rawBody);
      return safeEqual(want, String(v2).trim().toLowerCase()) ? { ok: true } : { ok: false, reason: "bad_signature" };
    }
    const v1 = h("x-hmac-signature");
    if (v1) {
      const want = "hmac-sha256-hex=" + await hmacHex(secret.normalize("NFKD"), rawBody);
      return safeEqual(want, String(v1).trim().toLowerCase()) ? { ok: true } : { ok: false, reason: "bad_signature" };
    }
    return { ok: false, reason: "unsigned" };
  }

  /** A tracker webhook Event to { id, type, tracker } (or null for other event types). */
  parseWebhook(event) {
    if (!event || typeof event !== "object") return null;
    const type = String(event.description || "");
    if (type !== "tracker.updated" && type !== "tracker.created") return null;
    const t = event.result;
    if (!t || t.object !== "Tracker" || !t.tracking_code) return null;
    return {
      id: String(event.id || ""), type, mode: event.mode || t.mode || null,
      tracker: {
        tracking_code: String(t.tracking_code), shipment_id: t.shipment_id || null, status: String(t.status || "unknown"), status_detail: t.status_detail || null,
        carrier: t.carrier || null, est_delivery_date: t.est_delivery_date || null,
        details: (t.tracking_details || []).map((d) => ({
          at: d.datetime ? Math.floor(Date.parse(d.datetime) / 1000) || null : null, datetime: d.datetime || null, status: String(d.status || ""), message: d.message || "",
          city: (d.tracking_location && d.tracking_location.city) || null, state: (d.tracking_location && d.tracking_location.state) || null,
          zip: (d.tracking_location && d.tracking_location.zip) || null, country: (d.tracking_location && d.tracking_location.country) || null,
        })),
      },
    };
  }
}
