// Guards the 100-column limit of Cloudflare D1: the order query used `o.*`, and migration 0072 pushed it to 111 columns,
// which made My orders and every order page answer 500. These tests read every migration, so a new orders column that is
// not listed in src/order-select.js (or that pushes the query near the limit) fails here instead of in production.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { ORDER_COLS, ORDER_LABEL_COLS, ORDER_RETURN_FIELDS, orderColumnsSql, orderReturnSql, unpackOrder } from "../src/order-select.js";

const here = dirname(fileURLToPath(import.meta.url));
const D1_MAX_COLUMNS = 100;

const schemaDb = () => {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(join(here, "../../schema.sql"), "utf8"));
  // schema.sql is an old baseline: columns production got outside the numbered migrations.
  try { db.exec("ALTER TABLE lots ADD COLUMN condition TEXT"); } catch (_e) { /* already there */ }
  const dir = join(here, "../migrations");
  // Production ran some migrations in a different order than their file names, so apply statement by statement and
  // retry the ones that failed until nothing more applies (a repeated "duplicate column" is fine).
  let todo = [];
  for (const f of readdirSync(dir).sort()) {
    const sql = readFileSync(join(dir, f), "utf8").split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
    for (const st of sql.split(/;\s*(?:\n|$)/)) if (st.trim()) todo.push(st);
  }
  for (let pass = 0; pass < 6 && todo.length; pass++) {
    const left = [];
    for (const st of todo) { try { db.exec(st); } catch (e) { if (!/duplicate column|already exists/.test(String(e.message))) left.push(st); } }
    if (left.length === todo.length) break;
    todo = left;
  }
  return db;
};

const orderSelectSql = () => {
  const src = readFileSync(join(here, "../src/index.js"), "utf8");
  const m = src.match(/const ORDER_SELECT = `([\s\S]*?)`;/);
  assert.ok(m, "ORDER_SELECT found in index.js");
  return new Function("orderColumnsSql", "orderReturnSql", `return \`${m[1]}\``)(orderColumnsSql, orderReturnSql);
};

test("every orders column is read by the order query (or the build says which one is missing)", () => {
  const db = schemaDb();
  const have = db.prepare("SELECT name FROM pragma_table_info('orders')").all().map((r) => r.name);
  const listed = new Set([...ORDER_COLS, ...ORDER_LABEL_COLS]);
  assert.deepEqual(have.filter((c) => !listed.has(c)), [], "add these orders columns to ORDER_COLS in api/src/order-select.js");
  assert.deepEqual([...listed].filter((c) => !have.includes(c)), [], "these listed columns are not in any migration");
});

test("the order query stays under the D1 limit with room to grow", () => {
  const db = schemaDb();
  const cols = db.prepare(orderSelectSql() + " LIMIT 1").columns();
  assert.ok(cols.length <= 95, `order query returns ${cols.length} columns; D1 allows ${D1_MAX_COLUMNS}`);
  // The other `SELECT o.*` joins on orders stay under the limit too.
  const n = db.prepare("SELECT count(*) c FROM pragma_table_info('orders')").get().c;
  assert.ok(n + 8 < D1_MAX_COLUMNS, `orders has ${n} columns; queries that add joined fields to o.* will hit ${D1_MAX_COLUMNS} soon`);
});

test("label and return fields come back exactly as plain columns", () => {
  const db = schemaDb();
  db.exec("PRAGMA foreign_keys = OFF");
  db.prepare("INSERT INTO users (id, email, name) VALUES ('s1','s@x.test','Sam'), ('b1','b@x.test','Bea')").run();
  const lotCols = db.prepare("SELECT name FROM pragma_table_info('lots')").all().map((r) => r.name);
  const lot = { id: "l1", seller_id: "s1", title: "Lamp", starting_bid: 500, current_bid: 500, ends_at: 9999999999 };
  db.prepare(`INSERT INTO lots (${Object.keys(lot).filter((k) => lotCols.includes(k)).join(",")}) VALUES (${Object.keys(lot).filter((k) => lotCols.includes(k)).map(() => "?").join(",")})`).run(...Object.keys(lot).filter((k) => lotCols.includes(k)).map((k) => lot[k]));
  db.prepare("INSERT INTO orders (id, lot_id, buyer_id, seller_id, amount, fee, total, status, created_at, updated_at, label_status, label_pdf_url, label_cost_cents, label_attempts) VALUES ('o1','l1','b1','s1',500,50,550,'pending',1,1,'purchased','https://x.test/l.pdf',412,2)").run();
  const rcols = db.prepare("SELECT name FROM pragma_table_info('returns')").all().map((r) => r.name);
  assert.ok(rcols.includes("policy_days"));
  const row = db.prepare(orderSelectSql() + " WHERE o.id = 'o1'").get();
  assert.ok(row.label_json && "return_json" in row);
  const o = unpackOrder({ ...row });
  assert.equal(o.label_status, "purchased");
  assert.equal(o.label_pdf_url, "https://x.test/l.pdf");
  assert.equal(o.label_cost_cents, 412);
  assert.equal(o.label_attempts, 2);
  assert.equal(o.label_error, null);
  assert.equal(o.label_json, undefined);
  assert.equal(o.title, "Lamp");
  assert.equal(o.seller_name, "Sam");
  for (const [k] of ORDER_RETURN_FIELDS) assert.equal(o[k], null, `${k} is null when there is no return`);
  assert.equal(o.return_json, undefined);
  assert.equal(o.amount, 500);
});

test("a return is unpacked into return_* fields", () => {
  const db = schemaDb();
  db.exec("PRAGMA foreign_keys = OFF");
  const rcols = db.prepare("SELECT name FROM pragma_table_info('returns')").all().map((r) => r.name);
  const data = { id: "r1", order_id: "o9", buyer_id: "b1", seller_id: "s1", status: "requested", reason: "too small", policy_days: 14, carrier: "USPS", tracking_number: "940", decline_reason: null, requested_at: 77 };
  const keys = Object.keys(data).filter((k) => rcols.includes(k));
  db.prepare(`INSERT INTO returns (${keys.join(",")}) VALUES (${keys.map(() => "?").join(",")})`).run(...keys.map((k) => data[k]));
  const row = db.prepare(`SELECT 'o9' AS id, ${"(SELECT json_object(" + ORDER_RETURN_FIELDS.map(([k, c]) => `'${k}', r.${c}`).join(", ") + ") FROM returns r WHERE r.order_id = 'o9') AS return_json"}`).get();
  const o = unpackOrder({ ...row });
  assert.equal(o.return_id, "r1");
  assert.equal(o.return_status, "requested");
  assert.equal(o.return_policy_days, 14);
  assert.equal(o.return_tracking_number, "940");
  assert.equal(o.return_requested_at, 77);
  assert.equal(orderReturnSql().includes("return_json"), true);
});

test("unpackOrder leaves other rows alone", () => {
  assert.equal(unpackOrder(null), null);
  assert.deepEqual(unpackOrder({ id: "x", status: "pending" }), { id: "x", status: "pending" });
});
