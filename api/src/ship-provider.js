/**
 * Shipping-label provider interface and the registry that picks one from the Worker's secrets.
 *
 * A provider has: rates({from,to,parcel}), buyLabel({shipment_id,rate_id}), qrCode(shipment_id), voidLabel(shipment_id),
 * verifyAddress(address), verifyWebhook(rawBody, headers, {now}) and parseWebhook(event). Every address is
 * {name,line1,line2,city,state,zip,country}; a parcel is {length_in,width_in,height_in,weight_oz}.
 *
 * Choice, in order:
 *   1. EASYPOST_API_KEY present   -> EasyPost (the recommended aggregator; labels bought by the platform)
 *   2. USPS_LABELS_ENABLED + USPS business credentials -> USPS direct (labels.js; still scaffolded)
 *   3. nothing -> no labels: sellers enter tracking by hand, exactly as before.
 * A SHIPPO_API_KEY alone does nothing (Shippo is not implemented; see docs/SHIPPING.md for why EasyPost was chosen).
 */
import { EasyPostProvider } from "./easypost.js";
import { labelsEnabled } from "./labels.js";

export const hasEasyPostKey = (env) => !!(env && String(env.EASYPOST_API_KEY || "").trim());

export function shipProviderName(env) {
  if (hasEasyPostKey(env)) return "easypost";
  if (labelsEnabled(env)) return "usps";
  return null;
}

/** The aggregator provider, or null when no key is set (so every caller can simply skip). */
export function getShipProvider(env, opts = {}) {
  return hasEasyPostKey(env) ? new EasyPostProvider(env, opts) : null;
}

/** True when labels are bought through the aggregator. The USPS-direct path keeps its own flag. */
export const shipLabelsEnabled = (env) => hasEasyPostKey(env);

/** Carriers and services we offer buyers and sellers. USPS Ground Advantage and Priority; UPS only when SHIP_CARRIERS lists it. */
export const allowedCarriers = (env) => String((env && env.SHIP_CARRIERS) || "USPS").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
export const USPS_SERVICES = ["GroundAdvantage", "Priority"];

/** Cheapest allowed rate. Ground Advantage and Priority for USPS; any service for other allowed carriers. */
export function chooseRate(rates, env) {
  const carriers = allowedCarriers(env);
  const ok = (rates || []).filter((r) => carriers.includes(r.carrier) && (r.carrier !== "USPS" || USPS_SERVICES.includes(r.service)));
  return ok.length ? ok.reduce((a, b) => (b.cents < a.cents ? b : a)) : null;
}
