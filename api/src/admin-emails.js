// ADMIN_EMAILS: a comma-separated list of addresses that become admins, but ONLY once the account's email is verified.
// Someone who registers admin@lot-ly.com without access to that inbox never gets verified, so never becomes an admin.
// Promotion runs at the moments an email becomes verified (verify link, password-reset link) and at login for accounts
// that were already verified. It only ever sets is_admin = 1; it never demotes anyone.
import { normalizeEmail } from "./auth.js";

export const adminEmailSet = (env) => new Set(
  String((env && env.ADMIN_EMAILS) || "").split(",").map((s) => normalizeEmail(s)).filter(Boolean)
);

export const isAdminEmail = (env, email) => {
  const e = normalizeEmail(email);
  return !!e && adminEmailSet(env).has(e);
};

/** Make the user an admin if their address is listed AND verified. Returns true when the account is (now) an admin by this rule. */
export const promoteIfAdminEmail = async (env, userId) => {
  if (!userId || !adminEmailSet(env).size) return false;
  const u = await env.DB.prepare("SELECT id, email, email_verified_at, is_admin FROM users WHERE id = ?").bind(userId).first();
  if (!u || !u.email_verified_at || !isAdminEmail(env, u.email)) return false;
  if (u.is_admin) return true;
  await env.DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ? AND email_verified_at IS NOT NULL").bind(userId).run();
  return true;
};
