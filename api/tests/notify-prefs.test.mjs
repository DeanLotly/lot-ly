import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  defaultMatrix, parseStoredPrefs, applyPrefPatch, channelEnabled,
  isLockedType, inQuietHours, nextQuietEnd, minutesInTimeZone,
  groupNotifications, lotPhotoAlt, normalizeImageAlts, DIGEST_TYPES,
} from '../../shared/notify-prefs.js'

const noonUtc = Date.UTC(2026, 11, 5, 12, 0, 0) / 1000 // 6:00 AM America/Chicago

test('default matrix enables in-app everywhere and locks safety on', () => {
  const m = defaultMatrix()
  assert.equal(m.offers.in_app, true)
  assert.equal(m.offers.email_instant, true)
  assert.equal(m.offers.email_digest, false)
  assert.equal(m.saved_searches.email_digest, true)
  assert.equal(m.saved_searches.email_instant, false)
  assert.equal(m.follows.email_digest, true)
  assert.equal(m.safety.in_app, true)
  assert.equal(m.safety.email_instant, true)
  assert.ok(isLockedType('safety_warning'))
  assert.equal(isLockedType('offer_received'), false)
})

test('legacy per-type false turns the category off, but safety stays on', () => {
  const parsed = parseStoredPrefs({ offer_received: false, offer_accepted: false, safety_warning: false })
  assert.equal(parsed.matrix.offers.in_app, false)
  assert.equal(parsed.matrix.offers.email_instant, false)
  assert.equal(parsed.matrix.safety.in_app, true)
  assert.equal(parsed.matrix.safety.email_instant, true)
  assert.equal(channelEnabled(parsed, 'safety_warning', 'in_app'), true)
  assert.equal(channelEnabled(parsed, 'offer_received', 'in_app'), false)
})

test('applyPrefPatch cannot disable a locked category', () => {
  const next = applyPrefPatch({}, {
    matrix: { safety: { in_app: false, email_digest: false, email_instant: false }, offers: { email_instant: false } },
  })
  assert.equal(next.matrix.safety.in_app, true)
  assert.equal(next.matrix.safety.email_instant, true)
  assert.equal(next.matrix.offers.email_instant, false)
  assert.equal(next.matrix.offers.in_app, true)
})

test('quiet hours wrap midnight in America/Chicago', () => {
  const quiet = { enabled: true, start: '22:00', end: '08:00', tz: 'America/Chicago' }
  assert.equal(minutesInTimeZone(noonUtc, 'America/Chicago'), 6 * 60) // 06:00
  assert.equal(inQuietHours(noonUtc, quiet), true) // 06:00 is quiet
  assert.equal(inQuietHours(noonUtc, { ...quiet, enabled: false }), false)
  const eightAm = Date.UTC(2026, 11, 5, 14, 0, 0) / 1000 // 08:00 Chicago
  assert.equal(inQuietHours(eightAm, quiet), false)
  const tenPm = Date.UTC(2026, 11, 5, 4, 0, 0) / 1000 // 22:00 previous evening Chicago on Dec 4
  assert.equal(inQuietHours(tenPm, quiet), true)
  const end = nextQuietEnd(noonUtc, quiet)
  assert.equal(inQuietHours(end, quiet), false)
  assert.ok(end > noonUtc)
  assert.ok(end - noonUtc <= 3 * 3600)
})

test('groupNotifications buckets by local day and tags the category', () => {
  const now = noonUtc
  const items = [
    { id: '1', type: 'offer_received', title: 'Offer', created_at: now - 3600 },
    { id: '2', type: 'new_message', title: 'Hi', created_at: now - 20 * 3600 },
  ]
  const groups = groupNotifications(items, now, 'America/Chicago')
  assert.equal(groups[0].label, 'Today')
  assert.equal(groups[0].items[0].category, 'offers')
  assert.ok(groups.some((g) => g.label === 'Yesterday' || g.items.some((i) => i.id === '2')))
})

test('lotPhotoAlt uses the seller alt, then the title', () => {
  const lot = { title: 'Wool coat', image_alts: JSON.stringify(['Close-up of the collar', '']) }
  assert.equal(lotPhotoAlt(lot, 0), 'Close-up of the collar (Wool coat)')
  assert.equal(lotPhotoAlt(lot, 1), 'Wool coat')
  assert.equal(lotPhotoAlt({ title: 'Lamp' }, 0), 'Lamp')
  const packed = normalizeImageAlts('a,b', ['  Alt A  ', 'x'.repeat(300)])
  const parsed = JSON.parse(packed)
  assert.equal(parsed[0], 'Alt A')
  assert.equal(parsed[1].length, 200)
})

test('DIGEST_TYPES are not instant-emailed by default', () => {
  const m = defaultMatrix()
  assert.ok(DIGEST_TYPES.has('saved_search_match'))
  assert.equal(channelEnabled({ matrix: m }, 'saved_search_match', 'email_digest'), true)
  assert.equal(channelEnabled({ matrix: m }, 'saved_search_match', 'email_instant'), false)
})
