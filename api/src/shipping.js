// Shipping helpers, carrier detection, tracking links, late-shipment reminders.
// No paid tracking APIs — public carrier URLs only.

export const detectCarrier = (raw) => {
  const t = String(raw || "").replace(/[\s-]/g, "").toUpperCase();
  if (!t) return null;
  if (/^1Z[0-9A-Z]{16}$/.test(t)) return "UPS";
  if (/^[A-Z]{2}\d{9}US$/.test(t)) return "USPS";
  if (/^(420\d{5})?(91|92|93|94|95)\d{16,20}$/.test(t)) return "USPS";
  if (/^9[0-5]\d{18,20}$/.test(t)) return "USPS";
  if (/^96\d{20}$/.test(t) || /^\d{15}$/.test(t) || /^\d{12}$/.test(t)) return "FedEx";
  if (/^JD\d{16,18}$/.test(t) || /^\d{10}$/.test(t)) return "DHL";
  if (/^\d{20,22}$/.test(t)) return "USPS";
  return null;
};

export const trackingUrl = (carrier, number) => {
  const t = encodeURIComponent(String(number || "").replace(/[\s-]/g, ""));
  if (!t) return null;
  const c = String(carrier || "").toLowerCase();
  if (c === "usps") return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${t}`;
  if (c === "ups") return `https://www.ups.com/track?tracknum=${t}`;
  if (c === "fedex") return `https://www.fedex.com/fedextrack/?trknbr=${t}`;
  if (c === "dhl") return `https://www.dhl.com/us-en/home/tracking.html?tracking-id=${t}`;
  return null;
};

export const resolveTracking = (tracking, carrierHint) => {
  const number = String(tracking || "").trim().slice(0, 64) || null;
  if (!number) return { carrier: carrierHint || null, tracking_number: null, tracking_url: null };
  const detected = detectCarrier(number);
  const hint = String(carrierHint || "").trim().slice(0, 40);
  const carrier = hint || detected || null;
  return { carrier, tracking_number: number, tracking_url: trackingUrl(carrier, number) };
};

export const parseReturnPolicy = (raw) => {
  const v = String(raw == null ? "none" : raw).toLowerCase().trim();
  if (v === "14" || v === "14-day" || v === "14_day") return "14";
  if (v === "30" || v === "30-day" || v === "30_day") return "30";
  return "none";
};

export const parseHandlingDays = (raw) => {
  if (raw == null || raw === "") return null;
  const n = parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 1 || n > 5) return { error: "Handling time must be 1 to 5 days" };
  return { days: n };
};

export const RETURN_REASONS = ["changed_mind", "doesnt_fit", "not_as_described", "damaged", "other"];
