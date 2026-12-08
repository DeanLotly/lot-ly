// Two-step sign-in: TOTP (RFC 6238, SHA-1, 6 digits, 30 s) plus one-time backup codes.
// Secrets are AES-GCM encrypted at rest with the Worker secret TOTP_ENC_KEY (base64, 32 bytes). Backup codes are stored as SHA-256 hashes.
// Admin tools need a session that passed two-step sign-in (sessions.mfa_at) on an account with it turned on.
// Kill switch for recovery: set ADMIN_TWO_STEP_REQUIRED = "false" (see PROGRESS.md "Two-step sign-in recovery").

const enc = new TextEncoder();
const dec = new TextDecoder();
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const STEP = 30;
export const CHALLENGE_TTL = 300;
export const CHALLENGE_MAX_ATTEMPTS = 5;
export const BACKUP_COUNT = 10;

export const base32Encode = (bytes) => {
  let bits = 0, value = 0, out = "";
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
};
export const base32Decode = (s) => {
  const clean = String(s || "").toUpperCase().replace(/[\s=-]/g, "");
  let bits = 0, value = 0;
  const out = [];
  for (const ch of clean) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error("bad base32");
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
};

const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const sha256hex = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");

export const hotp = async (secretBytes, counter) => {
  const key = await crypto.subtle.importKey("raw", secretBytes, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const msg = new Uint8Array(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) { msg[i] = c & 0xff; c = Math.floor(c / 256); }
  const h = new Uint8Array(await crypto.subtle.sign("HMAC", key, msg));
  const o = h[h.length - 1] & 0xf;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1000000).padStart(6, "0");
};
export const totpAt = async (secretB32, unixSecs) => hotp(base32Decode(secretB32), Math.floor(unixSecs / STEP));

/** Returns the matched time step (window ±1) or null. Steps at or below lastStep are refused (no replay). */
export const verifyTotp = async (secretB32, code, now, lastStep = 0) => {
  const c = String(code || "").replace(/\s/g, "");
  if (!/^\d{6}$/.test(c)) return null;
  const bytes = base32Decode(secretB32);
  const step = Math.floor(now / STEP);
  for (const d of [0, -1, 1]) {
    const s = step + d;
    if (s <= (Number(lastStep) || 0)) continue;
    if ((await hotp(bytes, s)) === c) return s;
  }
  return null;
};

// ---- encryption at rest ----
const keyFor = async (env) => {
  const raw = env && env.TOTP_ENC_KEY ? unb64(String(env.TOTP_ENC_KEY).trim()) : null;
  if (!raw || raw.length !== 32) return null;
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
};
export const twoStepAvailable = (env) => !!(env && env.TOTP_ENC_KEY);
export const sealSecret = async (env, plain, userId) => {
  const key = await keyFor(env);
  if (!key) throw new Error("TOTP_ENC_KEY missing");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode("totp:" + userId) }, key, enc.encode(plain));
  return `v1:${b64(iv)}:${b64(ct)}`;
};
export const openSecret = async (env, sealed, userId) => {
  const key = await keyFor(env);
  if (!key || typeof sealed !== "string") return null;
  const [v, iv, ct] = sealed.split(":");
  if (v !== "v1" || !iv || !ct) return null;
  try {
    return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv), additionalData: enc.encode("totp:" + userId) }, key, unb64(ct)));
  } catch (_e) { return null; }
};

// ---- backup codes ----
const normBackup = (c) => String(c || "").toLowerCase().replace(/[^a-z0-9]/g, "");
export const makeBackupCodes = () => {
  const alpha = "abcdefghjkmnpqrstuvwxyz23456789";
  return Array.from({ length: BACKUP_COUNT }, () => {
    const r = crypto.getRandomValues(new Uint8Array(10));
    const s = [...r].map((b) => alpha[b % alpha.length]).join("");
    return s.slice(0, 5) + "-" + s.slice(5);
  });
};
export const hashBackupCodes = async (codes) => Promise.all(codes.map((c) => sha256hex("backup:" + normBackup(c))));

/** Checks an authenticator code, then a backup code (spent on use). Returns { ok, via } and updates the user row. */
export const checkSecondFactor = async (env, now, user, code) => {
  const secret = await openSecret(env, user.totp_secret_enc, user.id);
  if (!secret) return { ok: false };
  const c = String(code || "").trim();
  if (/^\d{3}\s?\d{3}$/.test(c)) {
    const step = await verifyTotp(secret, c.replace(/\s/g, ""), now, user.totp_last_step);
    if (step === null) return { ok: false };
    // Conditional update so two requests can't both spend the same step.
    const r = await env.DB.prepare("UPDATE users SET totp_last_step = ? WHERE id = ? AND COALESCE(totp_last_step, 0) < ?").bind(step, user.id, step).run();
    return r.meta && r.meta.changes ? { ok: true, via: "totp" } : { ok: false };
  }
  const n = normBackup(c);
  if (n.length !== 10) return { ok: false };
  let list = [];
  try { list = JSON.parse(user.totp_backup || "[]"); } catch (_e) { list = []; }
  const h = await sha256hex("backup:" + n);
  if (!list.includes(h)) return { ok: false };
  const rest = list.filter((x) => x !== h);
  const r = await env.DB.prepare("UPDATE users SET totp_backup = ? WHERE id = ? AND totp_backup = ?").bind(JSON.stringify(rest), user.id, user.totp_backup).run();
  return r.meta && r.meta.changes ? { ok: true, via: "backup", backup_left: rest.length } : { ok: false };
};

export const adminTwoStepRequired = (env) => String((env && env.ADMIN_TWO_STEP_REQUIRED) || "true") !== "false";

export const createLoginChallenge = async (env, now, userId) => {
  const raw = b64(crypto.getRandomValues(new Uint8Array(32))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  await env.DB.prepare("INSERT INTO login_challenges (id_hash, user_id, created_at, expires_at, attempts) VALUES (?, ?, ?, ?, 0)")
    .bind(await sha256hex("chal:" + raw), userId, now, now + CHALLENGE_TTL).run();
  return raw;
};

const backupLeft = (u) => { try { return JSON.parse(u.totp_backup || "[]").length; } catch (_e) { return 0; } };

/**
 * Routes. Returns a Response or null.
 *   GET  /api/auth/two-step            status for Account > Security
 *   POST /api/auth/two-step/setup      { password } -> new secret + otpauth link (pending until confirmed)
 *   POST /api/auth/two-step/enable     { code } -> turns it on, returns 10 backup codes once, marks this session verified
 *   POST /api/auth/two-step/disable    { password, code }
 *   POST /api/auth/two-step/backup-codes { code } -> new set of backup codes
 *   POST /api/login/two-step           { challenge, code } -> finishes sign-in
 */
export async function handleTwoStepRoutes(ctx) {
  const { path, request, env, now, json, getSession, readJson, rateAllow, rateBlocked, rateIncr, clientIp, verifyPassword, createSession, finishLogin, isAdminBase } = ctx;
  if (!path.startsWith("/api/auth/two-step") && path !== "/api/login/two-step") return null;
  const tooMany = () => json({ error: "Too many attempts. Wait 15 minutes and try again." }, 429);

  if (path === "/api/login/two-step" && request.method === "POST") {
    const body = await readJson();
    const raw = String(body.challenge || "");
    if (!/^[A-Za-z0-9_-]{20,100}$/.test(raw)) return json({ error: "Your sign-in expired. Enter your email and password again.", expired: true }, 400);
    if (await rateBlocked(env, `2fa:ip:${clientIp}`, 30, 900, now)) return tooMany();
    const idh = await sha256hex("chal:" + raw);
    const ch = await env.DB.prepare("SELECT user_id, expires_at, attempts FROM login_challenges WHERE id_hash = ?").bind(idh).first();
    if (!ch || ch.expires_at <= now || ch.attempts >= CHALLENGE_MAX_ATTEMPTS) {
      if (ch) await env.DB.prepare("DELETE FROM login_challenges WHERE id_hash = ?").bind(idh).run();
      return json({ error: "Your sign-in expired. Enter your email and password again.", expired: true }, 400);
    }
    if (await rateBlocked(env, `2fa:user:${ch.user_id}`, 10, 900, now)) return tooMany();
    const user = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(ch.user_id).first();
    if (!user || !user.totp_enabled_at) return json({ error: "Your sign-in expired. Enter your email and password again.", expired: true }, 400);
    const r = await checkSecondFactor(env, now, user, body.code);
    if (!r.ok) {
      await env.DB.prepare("UPDATE login_challenges SET attempts = attempts + 1 WHERE id_hash = ?").bind(idh).run();
      await rateIncr(env, `2fa:ip:${clientIp}`, 900, now);
      await rateIncr(env, `2fa:user:${ch.user_id}`, 900, now);
      return json({ error: "That code didn't work. Check your authenticator app and try again." }, 401);
    }
    await env.DB.prepare("DELETE FROM login_challenges WHERE id_hash = ? OR expires_at < ?").bind(idh, now).run();
    const created = await createSession(env, now, user.id, request);
    await env.DB.prepare("UPDATE sessions SET mfa_at = ? WHERE id = ?").bind(now, created.id).run();
    const payload = await finishLogin(user, created);
    if (r.via === "backup") payload.backup_codes_left = r.backup_left;
    return json(payload);
  }

  const sess = await getSession();
  if (!sess) return json({ error: "Unauthorized" }, 401);
  const uid = sess.user_id;
  const load = () => env.DB.prepare("SELECT id, email, password_hash, totp_secret_enc, totp_pending_enc, totp_pending_at, totp_enabled_at, totp_last_step, totp_backup FROM users WHERE id = ?").bind(uid).first();

  if (path === "/api/auth/two-step" && request.method === "GET") {
    const u = await load();
    const admin = await isAdminBase(uid);
    return json({
      available: twoStepAvailable(env),
      enabled: !!(u && u.totp_enabled_at),
      enabled_at: (u && u.totp_enabled_at) || null,
      backup_codes_left: u ? backupLeft(u) : 0,
      this_session_verified: !!sess.mfa_at,
      admin,
      admin_required: admin && adminTwoStepRequired(env),
    });
  }
  if (request.method !== "POST") return null;
  if (!twoStepAvailable(env)) return json({ error: "Two-step sign-in isn't available right now." }, 503);
  if (!(await rateAllow(env, `2fa:manage:${uid}`, 20, 900, now))) return tooMany();
  const body = await readJson();
  const u = await load();
  if (!u) return json({ error: "Unauthorized" }, 401);

  if (path === "/api/auth/two-step/setup") {
    if (u.totp_enabled_at) return json({ error: "Two-step sign-in is already on." }, 409);
    const pw = await verifyPassword(String(body.password || ""), u.password_hash);
    if (!pw.ok) return json({ error: "That password isn't right." }, 401);
    const secret = base32Encode(crypto.getRandomValues(new Uint8Array(20)));
    await env.DB.prepare("UPDATE users SET totp_pending_enc = ?, totp_pending_at = ? WHERE id = ?").bind(await sealSecret(env, secret, uid), now, uid).run();
    const label = encodeURIComponent("Lot-ly:" + u.email);
    return json({ secret, otpauth_url: `otpauth://totp/${label}?secret=${secret}&issuer=Lot-ly&algorithm=SHA1&digits=6&period=30` });
  }
  if (path === "/api/auth/two-step/enable") {
    if (u.totp_enabled_at) return json({ error: "Two-step sign-in is already on." }, 409);
    if (!u.totp_pending_enc || !u.totp_pending_at || now - u.totp_pending_at > 1800) return json({ error: "Start again: setup expired." }, 400);
    const secret = await openSecret(env, u.totp_pending_enc, uid);
    const step = secret ? await verifyTotp(secret, body.code, now, 0) : null;
    if (step === null) { await rateIncr(env, `2fa:user:${uid}`, 900, now); return json({ error: "That code didn't work. Check the time on your phone and try the newest code." }, 400); }
    const codes = makeBackupCodes();
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET totp_secret_enc = totp_pending_enc, totp_pending_enc = NULL, totp_pending_at = NULL, totp_enabled_at = ?, totp_last_step = ?, totp_backup = ? WHERE id = ?")
        .bind(now, step, JSON.stringify(await hashBackupCodes(codes)), uid),
      env.DB.prepare("UPDATE sessions SET mfa_at = ? WHERE id = ? AND user_id = ?").bind(now, sess.id, uid),
    ]);
    return json({ ok: true, backup_codes: codes });
  }
  if (path === "/api/auth/two-step/disable") {
    if (!u.totp_enabled_at) return json({ ok: true });
    if (await isAdminBase(uid) && adminTwoStepRequired(env)) return json({ error: "Admin accounts must keep two-step sign-in on." }, 403);
    const pw = await verifyPassword(String(body.password || ""), u.password_hash);
    if (!pw.ok) return json({ error: "That password isn't right." }, 401);
    const r = await checkSecondFactor(env, now, u, body.code);
    if (!r.ok) { await rateIncr(env, `2fa:user:${uid}`, 900, now); return json({ error: "That code didn't work." }, 401); }
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET totp_secret_enc = NULL, totp_pending_enc = NULL, totp_pending_at = NULL, totp_enabled_at = NULL, totp_last_step = NULL, totp_backup = NULL WHERE id = ?").bind(uid),
      env.DB.prepare("UPDATE sessions SET mfa_at = NULL WHERE user_id = ?").bind(uid),
    ]);
    return json({ ok: true });
  }
  if (path === "/api/auth/two-step/backup-codes") {
    if (!u.totp_enabled_at) return json({ error: "Turn on two-step sign-in first." }, 400);
    const r = await checkSecondFactor(env, now, u, body.code);
    if (!r.ok) { await rateIncr(env, `2fa:user:${uid}`, 900, now); return json({ error: "That code didn't work." }, 401); }
    const codes = makeBackupCodes();
    await env.DB.prepare("UPDATE users SET totp_backup = ? WHERE id = ?").bind(JSON.stringify(await hashBackupCodes(codes)), uid).run();
    return json({ ok: true, backup_codes: codes });
  }
  return null;
}
