#!/usr/bin/env node
/**
 * Idempotent seed of demo sellers + marketplace listings.
 *
 * Usage (add SEED_ONLY=id1,id2 to seed only some listings):
 *   CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node scripts/seed-listings.mjs
 *
 * Demo sellers are inserted with password_hash = '!' (not a valid login).
 * To let a human log in as a demo seller (e.g. to reply to messages), put a
 * local JSON file at DEMO_SELLERS_FILE (default: /workspace/lot-ly-notes/demo-sellers.json)
 * with { "sellers": [{ "id": "demo-mira", "password_hash": "<legacy sha256 or v1$pbkdf2-sha256$...>" }] }
 * That file must never be committed. Re-run this script to apply hashes for sellers
 * that still have no usable password ('!'). Already-upgraded v1 hashes are left alone
 * so a re-seed cannot downgrade an account that already logged in (legacy hashes
 * are upgraded to PBKDF2 transparently on login).
 *
 * To remove the seed later:
 *   DELETE FROM lots WHERE seller_id IN (SELECT id FROM users WHERE is_demo = 1);
 *   DELETE FROM users WHERE is_demo = 1;
 */
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(readFileSync(join(__dirname, "seed-listings.json"), "utf8"));
const ACCOUNT = process.env.CLOUDFLARE_ACCOUNT_ID || "fcc1a7f0138fc7c918865da9bf321229";
const DB = process.env.D1_DATABASE_ID || "f67d7d0c-07fe-4e84-8370-a404ce0e9fe7";
const TOKEN = process.env.CLOUDFLARE_API_TOKEN;
const PASS_FILE = process.env.DEMO_SELLERS_FILE || "/workspace/lot-ly-notes/demo-sellers.json";
if (!TOKEN) {
  console.error("Set CLOUDFLARE_API_TOKEN");
  process.exit(1);
}

const hashes = {};
if (existsSync(PASS_FILE)) {
  const local = JSON.parse(readFileSync(PASS_FILE, "utf8"));
  for (const s of local.sellers || []) {
    if (s.id && s.password_hash && s.password_hash !== "!") hashes[s.id] = s.password_hash;
  }
  console.log("Loaded local password hashes for", Object.keys(hashes).length, "demo sellers from", PASS_FILE);
}

async function query(sql, params = []) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/d1/database/${DB}/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ sql, params }),
  });
  const json = await res.json();
  if (!json.success) {
    const err = json.errors?.[0] || json;
    throw new Error((err.message || JSON.stringify(err)) + " :: " + sql.slice(0, 180));
  }
  return json.result;
}

const now = Math.floor(Date.now() / 1000);

// Mark the leftover placeholder user, then upsert demo sellers.
await query("UPDATE users SET is_demo = 1 WHERE id = 'demo' OR email = 'demo@lot-ly.com'");
for (const s of data.sellers) {
  const hash = hashes[s.id] || "!";
  await query(
    `INSERT INTO users (id, email, username, name, password_hash, is_demo, created_at)
     VALUES (?, ?, ?, ?, ?, 1, ?)
     ON CONFLICT(id) DO UPDATE SET
       email = excluded.email,
       username = excluded.username,
       name = excluded.name,
       is_demo = 1,
       password_hash = CASE
         WHEN users.password_hash LIKE 'v1$%' THEN users.password_hash
         WHEN excluded.password_hash != '!' THEN excluded.password_hash
         ELSE users.password_hash
       END`,
    [s.id, s.email, s.username, s.name, hash, now]
  );
}

// SEED_ONLY=id1,id2 seeds just those listings (a full run also reactivates ended and sold samples).
const only = process.env.SEED_ONLY ? new Set(process.env.SEED_ONLY.split(",").map((x) => x.trim()).filter(Boolean)) : null;
for (const l of data.listings) {
  if (only && !only.has(l.id)) continue;
  const ends = l.listing_type === "fixed"
    ? now + 90 * 86400
    : now + Math.round((l.ends_in_hours || 48) * 3600);
  await query(
    `INSERT INTO lots (id, seller_id, title, description, brand, category, condition, size, shipping, listing_type, starting_bid, current_bid, ends_at, image_keys, image_width, image_height, effective_price_cents, status, created_at, color, material, measurements)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       seller_id = excluded.seller_id,
       title = excluded.title,
       description = excluded.description,
       brand = excluded.brand,
       category = excluded.category,
       condition = excluded.condition,
       size = excluded.size,
       shipping = excluded.shipping,
       listing_type = excluded.listing_type,
       starting_bid = excluded.starting_bid,
       current_bid = MAX(lots.current_bid, excluded.current_bid),
       ends_at = excluded.ends_at,
       image_keys = excluded.image_keys,
       image_width = COALESCE(excluded.image_width, lots.image_width),
       image_height = COALESCE(excluded.image_height, lots.image_height),
       effective_price_cents = COALESCE(lots.effective_price_cents, excluded.effective_price_cents),
       status = 'active',
       color = excluded.color,
       material = excluded.material,
       measurements = excluded.measurements`,
    [l.id, l.seller_id, l.title, l.description, l.brand || "", l.category, l.condition, l.size || "", l.shipping || "", l.listing_type, l.price, l.price, ends, l.image_keys, l.image_width ?? null, l.image_height ?? null, l.price, now, l.color || "", l.material || "", l.measurements || ""]
  );
}

const [counts] = await query(
  `SELECT
     (SELECT COUNT(*) FROM lots WHERE status = 'active') AS active,
     (SELECT COUNT(*) FROM lots) AS lots,
     (SELECT COUNT(*) FROM users WHERE is_demo = 1) AS demo_users,
     (SELECT COUNT(*) FROM lots WHERE image_keys LIKE 'http%') AS with_url,
     (SELECT COUNT(*) FROM lots WHERE listing_type = 'fixed' AND status = 'active') AS fixed,
     (SELECT COUNT(*) FROM lots WHERE listing_type = 'auction' AND status = 'active') AS auctions`
);
console.log(counts.results[0]);
