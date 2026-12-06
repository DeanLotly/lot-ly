import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { qaHideSql, withQaView, qaViewKey } from "../../api/src/qa-hide.js";

test("QA accounts are hidden from the public, shown to the QA key and to the QA member themself", () => {
  assert.equal(qaHideSql({}, "u"), " AND COALESCE(u.is_qa, 0) = 0");
  assert.equal(qaHideSql(withQaView({ A: 1 }, true), "u"), "");
  assert.match(qaHideSql({}, "u", "11111111-2222-3333-4444-555555555555"), /OR u\.id = '11111111-2222-3333-4444-555555555555'/);
  // An id that is not plainly safe is never put into SQL.
  assert.equal(qaHideSql({}, "u", "x'; DROP TABLE users;--"), " AND COALESCE(u.is_qa, 0) = 0");
  const env = { DB: {}, Z: 1 };
  assert.equal(withQaView(env, false), env);
  const q = withQaView(env, true);
  assert.equal(q.DB, env.DB);
  assert.equal(q.QA_VIEW, true);
  assert.equal(env.QA_VIEW, undefined);
  assert.notEqual(qaViewKey(q), qaViewKey(env));
});

test("migration 0049 marks existing QA accounts and the fragment filters rows in SQL", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT); CREATE TABLE lots (id TEXT, seller_id TEXT, status TEXT);");
  db.exec("INSERT INTO users VALUES ('real-user-0001','a@example.com'),('qa-user-000001','qa-e2e-x-abc@lot-ly.test');");
  db.exec("INSERT INTO lots VALUES ('l1','real-user-0001','active'),('l2','qa-user-000001','active');");
  db.exec(readFileSync(new URL("../migrations/0049_qa_accounts_hidden.sql", import.meta.url), "utf8"));
  const q = (frag) => db.prepare(`SELECT l.id FROM lots l LEFT JOIN users u ON u.id = l.seller_id WHERE l.status = 'active'${frag} ORDER BY l.id`).all().map((r) => r.id);
  assert.deepEqual(q(qaHideSql({}, "u")), ["l1"]);
  assert.deepEqual(q(qaHideSql({}, "u", "qa-user-000001")), ["l1", "l2"]);
  assert.deepEqual(q(qaHideSql(withQaView({}, true), "u")), ["l1", "l2"]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE is_qa > 0").get().n, 1);
});
