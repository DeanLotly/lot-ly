import test from 'node:test'
import assert from 'node:assert/strict'
import { isLatestQuote } from '../shared/cart-quote.js'

test('an older cart quote is ignored so a stale empty cart cannot replace the merged cart', () => {
  assert.equal(isLatestQuote(1, 2), false)
  assert.equal(isLatestQuote(2, 2), true)
})
