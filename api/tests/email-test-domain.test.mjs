import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isReservedTestEmail, sendVerification, undeliverableEmail } from '../src/email.js'

const fakeEnv = () => {
  const writes = []
  return {
    writes,
    DB: {
      prepare: (sql) => ({
        bind: (...args) => ({
          run: async () => { writes.push({ sql, args }); return { meta: { changes: 1 } } },
          first: async () => null,
          all: async () => ({ results: [] }),
        }),
      }),
    },
  }
}

test('reserved .test domains are recognised', () => {
  assert.equal(isReservedTestEmail('qa-e2e-a@lot-ly.test'), true)
  assert.equal(isReservedTestEmail('x@mail.something.test'), true)
  assert.equal(isReservedTestEmail('buyer@example.com'), false)
  assert.equal(isReservedTestEmail('buyer@gmail.com'), false)
  assert.equal(undeliverableEmail('qa-e2e-a@lot-ly.test'), true)
})

test('verification for a .test address writes no email_log row', async () => {
  const env = fakeEnv()
  const r = await sendVerification(env, 1_800_000_000, { id: 'u1', email: 'qa-e2e-a@lot-ly.test', name: 'QA' })
  assert.equal(r.skipped, true)
  assert.equal(env.writes.filter((w) => /INSERT INTO email_log/i.test(w.sql)).length, 0)
})

test('verification for a non-test undeliverable address is still logged as skipped', async () => {
  const env = fakeEnv()
  const r = await sendVerification(env, 1_800_000_000, { id: 'u2', email: 'someone@example.com', name: 'X' })
  assert.equal(r.skipped, true)
  assert.equal(env.writes.filter((w) => /INSERT INTO email_log/i.test(w.sql)).length, 1)
})
