// Shipping helpers, carrier detection, tracking links, late-shipment reminders.
// USPS tracking/labels live in usps.js and labels.js and stay off until secrets are set.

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

/** Optional listing package size presets (inches and ounces) for later rate quotes. */
export const PACKAGE_PRESETS = {
  small: { key: "small", label: "Small", length_in: 8, width_in: 6, height_in: 4, weight_oz: 16 },
  medium: { key: "medium", label: "Medium", length_in: 12, width_in: 10, height_in: 8, weight_oz: 48 },
  large: { key: "large", label: "Large", length_in: 18, width_in: 14, height_in: 12, weight_oz: 160 },
};

const positiveNumber = (v) => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Parse optional package preset / dimensions from a listing body. Explicit fields win over the preset. */
export function parsePackageFields(body) {
  const src = body && typeof body === "object" ? body : {};
  let preset = src.package_preset != null && src.package_preset !== "" ? String(src.package_preset).toLowerCase().trim() : null;
  if (preset && !PACKAGE_PRESETS[preset]) preset = null;
  const base = preset ? PACKAGE_PRESETS[preset] : null;
  return {
    package_preset: preset,
    package_length_in: positiveNumber(src.package_length_in) ?? (base ? base.length_in : null),
    package_width_in: positiveNumber(src.package_width_in) ?? (base ? base.width_in : null),
    package_height_in: positiveNumber(src.package_height_in) ?? (base ? base.height_in : null),
    package_weight_oz: positiveNumber(src.package_weight_oz) ?? (base ? base.weight_oz : null),
  };
}

export async function saveLotPackage(env, lotId, body) {
  const p = parsePackageFields(body);
  await env.DB.prepare(
    "UPDATE lots SET package_preset = ?, package_length_in = ?, package_width_in = ?, package_height_in = ?, package_weight_oz = ? WHERE id = ?"
  ).bind(p.package_preset, p.package_length_in, p.package_width_in, p.package_height_in, p.package_weight_oz, lotId).run();
  return p;
}

export function isUspsCarrier(carrier) {
  return String(carrier || "").trim().toLowerCase() === "usps";
}
