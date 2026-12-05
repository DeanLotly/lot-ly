// Minimal D1 look-alike over node:sqlite, for unit tests of code that only uses prepare/bind/first/all/run/batch.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const clean = (a) => a.map((v) => (v === undefined ? null : v));

export function makeD1(db) {
  const prepare = (sql) => {
    let binds = [];
    const st = {
      bind(...a) { binds = clean(a); return st; },
      async first() { const r = db.prepare(sql).get(...binds); return r ? { ...r } : null; },
      async all() { return { results: db.prepare(sql).all(...binds).map((r) => ({ ...r })) }; },
      async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes) } }; },
    };
    return st;
  };
  return {
    prepare,
    async batch(stmts) {
      db.exec("BEGIN");
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}

/** A fresh in-memory database with the tables Feature 30 touches, plus the real migration 0029 applied on top. */
export function freshPaymentsDb() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(join(here, "../fixtures/payments-schema.sql"), "utf8"));
  db.exec(readFileSync(join(here, "../../migrations/0029_stripe_payments.sql"), "utf8"));
  return { raw: db, DB: makeD1(db) };
}
