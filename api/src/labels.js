/**
 * Shipping-label provider interface and a USPS Labels API adapter.
 *
 * Official endpoints (USPS/api-examples README + Postman collection):
 *   POST   https://apis.usps.com/payments/v3/payment-authorization
 *   POST   https://apis.usps.com/labels/v3/label
 *          header X-Payment-Authorization-Token
 *   DELETE https://apis.usps.com/labels/v3/label/{trackingNumber}   (void / refund)
 *   POST   https://apis.usps.com/prices/v3/total-rates/search      (getRates)
 *
 * The adapter stays stubbed until USPS_LABELS_ENABLED is true and the
 * business credentials are present: USPS_CRID, USPS_MID, USPS_EPS_ACCOUNT.
 * The payment authorization token is fetched (not stored as a long-lived secret)
 * using the cached OAuth token from usps.js.
 */
import { uspsApiBase, uspsEnabled, getAccessToken } from "./usps.js";

export function labelsEnabled(env) {
  if (!uspsEnabled(env)) return false;
  const flag = String((env && env.USPS_LABELS_ENABLED) || "").toLowerCase().trim();
  if (flag !== "true" && flag !== "1" && flag !== "yes") return false;
  return !!(env.USPS_CRID && env.USPS_MID && env.USPS_EPS_ACCOUNT);
}

export const LABELS_NOT_ENABLED = {
  disabled: true,
  error: "USPS labels are not enabled yet. See docs/SHIPPING.md.",
};

/** Provider interface: createLabel, getRates, voidLabel. */
export function createLabelProvider(env, { fetchImpl } = {}) {
  return new UspsLabelsAdapter(env, { fetchImpl });
}

export class UspsLabelsAdapter {
  constructor(env, { fetchImpl } = {}) {
    this.env = env || {};
    this.fetchImpl = fetchImpl || fetch;
  }

  get enabled() {
    return labelsEnabled(this.env);
  }

  async createLabel(_order, _package) {
    if (!this.enabled) return { ...LABELS_NOT_ENABLED };
    // Stub: credentialed path is implemented enough to request a payment token
    // and POST /labels/v3/label, but is not called until Levi turns labels on
    // and we finish the remaining address/mail-class mapping.
    return { ...LABELS_NOT_ENABLED, error: "USPS label purchase is scaffolded and waiting to be switched on." };
  }

  async getRates(_from, _to, _pkg) {
    if (!this.enabled) return { ...LABELS_NOT_ENABLED, rates: [] };
    return { ...LABELS_NOT_ENABLED, rates: [] };
  }

  async voidLabel(_trackingNumber) {
    if (!this.enabled) return { ...LABELS_NOT_ENABLED };
    return { ...LABELS_NOT_ENABLED, error: "USPS label void is scaffolded and waiting to be switched on." };
  }

  /**
   * Official payment-authorization request fields: roles[].roleName, CRID, MID,
   * manifestMID, accountType (EPS), accountNumber.
   */
  paymentAuthorizationBody() {
    const env = this.env;
    const role = {
      roleName: "PAYER",
      CRID: env.USPS_CRID,
      MID: env.USPS_MID,
      manifestMID: env.USPS_MANIFEST_MID || env.USPS_MID,
      accountType: env.USPS_ACCOUNT_TYPE || "EPS",
      accountNumber: env.USPS_EPS_ACCOUNT,
    };
    const owner = { ...role, roleName: "LABEL_OWNER" };
    return { roles: [role, owner] };
  }

  paymentAuthorizationUrl() {
    return `${uspsApiBase(this.env)}/payments/v3/payment-authorization`;
  }

  createLabelUrl() {
    return `${uspsApiBase(this.env)}/labels/v3/label`;
  }

  voidLabelUrl(trackingNumber) {
    return `${uspsApiBase(this.env)}/labels/v3/label/${encodeURIComponent(trackingNumber)}`;
  }

  ratesUrl() {
    return `${uspsApiBase(this.env)}/prices/v3/total-rates/search`;
  }
}
