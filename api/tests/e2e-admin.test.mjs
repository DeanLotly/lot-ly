import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handleE2eRoutes, isE2eEmail, e2ePattern } from '../src/e2e-admin.js'

const json = (body, status = 200) => ({ body, status })
const req = (method, body) => ({ method, json: async () => body || {} })

test('only qa-e2e throwaway addresses are accepted', () => {
  assert.equal(isE2eEmail('qa-e2e-buyer-abc123@lot-ly.test'), true)
  assert.equal(isE2eEmail('qa-e2e-a@lot-ly.test'), true)
  assert.equal(isE2eEmail('qa-f33-viewer@lot-ly.test'), false)
  assert.equal(isE2eEmail('qa-e2e-buyer@gmail.com'), false)
  assert.equal(isE2eEmail("qa-e2e-x'; DROP TABLE users;--@lot-ly.test"), false)
  assert.equal(isE2eEmail('real.person@lot-ly.test'), false)
})

test('cleanup pattern is narrow and run ids are validated', () => {
  assert.equal(e2ePattern(''), 'qa-e2e-%@lot-ly.test')
  assert.equal(e2ePattern('abc123'), 'qa-e2e-%-abc123@lot-ly.test')
  assert.equal(e2ePattern("x' OR 1=1"), 'qa-e2e-%@lot-ly.test')
})

test('seed, cleanup and status are admin only', async () => {
  const call = (path, method, { uid, admin, body } = {}) => handleE2eRoutes({
    path, request: req(method, body), env: {}, now: 1, json,
    userIdFromRequest: async () => uid || null, isAdmin: async () => !!admin, deps: {},
  })
  for (const [path, method] of [['/api/admin/e2e/seed-user', 'POST'], ['/api/admin/e2e/cleanup', 'POST'], ['/api/admin/e2e/status', 'GET'], ['/api/admin/e2e/age', 'POST']]) {
    assert.equal((await call(path, method)).status, 401, path + ' signed out')
    assert.equal((await call(path, method, { uid: 'u1', admin: false })).status, 403, path + ' non-admin')
  }
  const bad = await call('/api/admin/e2e/seed-user', 'POST', { uid: 'a', admin: true, body: { email: 'someone@gmail.com', password: 'longenoughpass1' } })
  assert.equal(bad.status, 400)
  assert.equal(await handleE2eRoutes({ path: '/api/lots', request: req('GET'), env: {}, now: 1, json, userIdFromRequest: async () => null, isAdmin: async () => false, deps: {} }), null)
})
