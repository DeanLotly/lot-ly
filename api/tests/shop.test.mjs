import test from 'node:test'
import assert from 'node:assert/strict'
import { memberSinceLabel, lastActiveLabel, responseTimeLabel, median, cityOnly } from '../../shared/shop.js'

test('member since uses month and year', () => {
  // 15 March 2025 12:00 UTC
  assert.equal(memberSinceLabel(1742036400), 'Member since March 2025')
  assert.equal(memberSinceLabel(0), '')
})

test('last active buckets match the shop header copy', () => {
  const now = 1_800_000_000
  assert.equal(lastActiveLabel(now - 3600, now), 'Active today')
  assert.equal(lastActiveLabel(now - 24 * 3600, now), 'Active yesterday')
  assert.equal(lastActiveLabel(now - 3 * 86400, now), 'Active this week')
  assert.equal(lastActiveLabel(now - 20 * 86400, now), 'Active this month')
  assert.equal(lastActiveLabel(now - 80 * 86400, now), '')
  assert.equal(lastActiveLabel(null, now), '')
})

test('response time labels come from a median in seconds', () => {
  assert.equal(responseTimeLabel(20 * 60), 'Usually replies in under an hour')
  assert.equal(responseTimeLabel(3 * 3600), 'Usually replies in a few hours')
  assert.equal(responseTimeLabel(20 * 3600), 'Usually replies within a day')
  assert.equal(responseTimeLabel(3 * 86400), 'Usually replies in a few days')
  assert.equal(median([10, 30, 20]), 20)
  assert.equal(median([10, 20, 30, 40]), 25)
  assert.equal(median([]), null)
})

test('cityOnly keeps a city name and rejects street addresses', () => {
  assert.equal(cityOnly('  Austin  '), 'Austin')
  assert.equal(cityOnly("St. John's"), "St. John's")
  assert.equal(cityOnly('1 Test St'), '')
  assert.equal(cityOnly('Austin, TX 78701'), '')
  assert.equal(cityOnly(''), '')
})
