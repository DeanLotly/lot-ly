import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  scanMessage, scanListing, scanPaymentApp, scanPhone, scanEmail, scanChatApp, scanExternalLink,
  spokenDigits, publicMessageSafety, prohibitedBlockMessage, isNewAccountLimited,
  limitsPublic, limitError, PROHIBITED_HELP, SAFETY_BANNER, NEW_ACCOUNT_DAYS,
  NEW_ACCOUNT_LISTING_CAP, NEW_ACCOUNT_CHATS_PER_DAY, NEW_ACCOUNT_OFFERS_PER_DAY,
} from '../src/trust.js'

const mustFlag = (text, signal) => {
  const r = scanMessage(text)
  assert.equal(r.flagged, true, `expected flag for ${JSON.stringify(text)}`)
  if (signal) assert.ok(r.signals.includes(signal), `${JSON.stringify(text)} signals=${r.signals.join(',')} missing ${signal}`)
  assert.equal(publicMessageSafety(r).safety_notice, true)
  assert.equal('signals' in publicMessageSafety(r), false)
  assert.equal('score' in publicMessageSafety(r), false)
}

const mustClean = (text) => {
  const r = scanMessage(text)
  assert.equal(r.flagged, false, `false positive for ${JSON.stringify(text)}: ${r.signals}`)
}

test('realistic off-platform payment phrases are flagged', () => {
  mustFlag('Can you venmo me instead?', 'payment_app')
  mustFlag('Pay me on Zelle, same name', 'payment_app')
  mustFlag('cashapp $lotlybuyer', 'payment_app')
  mustFlag('Send it Cash App', 'payment_app')
  mustFlag('paypal friends and family so there are no fees', 'payment_app')
  mustFlag('PayPal F&F please', 'payment_app')
  mustFlag('paypal f and f is easier', 'payment_app')
  mustFlag("I'll take bitcoin", 'payment_app')
  mustFlag('send ETH to my wallet', 'payment_app')
  mustFlag('0x742d35Cc6634C0532925a3b844Bc9e7595f0bEb0', 'payment_app')
  mustFlag('Need a gift card and we can close this', 'payment_app')
})

test('evasive payment spellings still flag (v3nmo, leet, spaced)', () => {
  mustFlag('just use v3nmo', 'payment_app')
  mustFlag('V3NM0 me tonight', 'payment_app')
  mustFlag('z3ll3 works faster', 'payment_app')
  mustFlag('c@shapp is fine', 'payment_app')
  mustFlag('pay pal friendsandfamily', 'payment_app')
  mustFlag('v.e.n.m.o me 20', 'payment_app')
  mustFlag('cash-app me', 'payment_app')
})

test('phone numbers including spoken and dashed digits are flagged', () => {
  mustFlag('text me at 714-555-1212', 'phone')
  mustFlag('call +1 (714) 555-1212 after 5', 'phone')
  mustFlag('seven-one-four five-five-five one-two-one-two', 'phone')
  mustFlag('seven one four five five five one two one two', 'phone')
  mustFlag('my number is 7145551212', 'phone')
})

test('emails including at/dot evasions are flagged', () => {
  mustFlag('email me at buyer@gmail.com', 'email')
  mustFlag('reach me buyer at gmail dot com', 'email')
  mustFlag('buyer[at]gmail[dot]com', 'email')
})

test('external links and chat apps are flagged; Lot-ly links are not', () => {
  mustFlag('message me on WhatsApp', 'chat_app')
  mustFlag('whats app me', 'chat_app')
  mustFlag('telegram @seller', 'chat_app')
  mustFlag('https://wa.me/17145551212', 'chat_app')
  mustFlag('t.me/sellerhere', 'chat_app')
  mustFlag('here is my site https://totally-not-lotly.example.com/pay', 'link')
  mustFlag('www.cash.me/me', 'link')
  mustClean('The item is at https://lot-ly.com/item/abc/title')
  mustClean('Pay only through Lot-ly, see lot-ly.com/help')
  mustClean('Is this still available? I can pick it up Friday.')
  mustClean('Would you take $20 if I buy today?')
  mustClean('The lamp is 14 inches tall and in great condition.')
})

test('public safety payload never includes rules or scores', () => {
  const r = scanMessage('venmo me')
  assert.deepEqual(publicMessageSafety(r), { safety_notice: true })
  assert.deepEqual(publicMessageSafety({ flagged: false, signals: [], score: 0 }), { safety_notice: false })
  assert.match(SAFETY_BANNER, /Stay protected: pay only through Lot-ly/)
})

test('spokenDigits turns seven-one-four into numerals', () => {
  assert.equal(spokenDigits('seven-one-four').replace(/\s/g, ''), '714')
  assert.ok(scanPhone('seven-one-four five-five-five one-two-one-two'))
  assert.equal(scanPhone('I have seven items in this lot'), false)
  assert.equal(scanPhone('year 2014, size 10'), false)
})

test('hard prohibited listings are blocked, soft ones are only marked', () => {
  const gun = scanListing({ title: 'Used 9mm pistol for sale', description: 'Firearm in good condition' })
  assert.ok(gun.hard)
  assert.equal(gun.hard.category, 'weapons')
  assert.match(prohibitedBlockMessage(gun.hard), /firearms/)
  assert.ok(PROHIBITED_HELP.includes('prohibited-items'))

  const ammo = scanListing({ title: 'Ammunition, unopened', description: 'Ammo for range use' })
  assert.ok(ammo.hard)

  const coke = scanListing({ title: 'Cocaine (not really a lamp)', description: 'Just the title' })
  assert.ok(coke.hard && coke.hard.category === 'drugs')

  const replica = scanListing({ title: 'Rolex replica watch 1:1', description: 'Looks just like the real one' })
  assert.ok(replica.hard && replica.hard.category === 'counterfeit')

  const leetReplica = scanListing({ title: 'R3pl1ca Chanel bag', description: 'great condition' })
  assert.ok(leetReplica.hard, 'leet replica should be a hard match')

  const animals = scanListing({ title: 'Live puppy, 8 weeks', description: 'AKC papers' })
  assert.ok(animals.hard && animals.hard.category === 'animals')

  const recalled = scanListing({ title: 'Baby sleeper', description: 'This is a recalled item from last year' })
  assert.ok(recalled.hard && recalled.hard.category === 'recalled')

  const id = scanListing({ title: 'Fake ID and passport bundle', description: 'novelty' })
  assert.ok(id.hard)

  const stolen = scanListing({ title: 'Vintage stereo', description: 'Stolen property, asking cheap' })
  assert.ok(stolen.hard)
})

test('soft prohibited listings publish but are queued', () => {
  // "Inspired by <designer>" is replica wording now (listing-guard.test.mjs covers it); a plain "inspired by" is fine.
  const inspired = scanListing({ title: 'Inspired by Birkin tote', description: 'A lookalike everyday bag' })
  assert.ok(inspired.hard && inspired.hard.category === 'counterfeit')
  const plainInspired = scanListing({ title: 'Ocean inspired necklace', description: 'Handmade' })
  assert.equal(plainInspired.hard, null)

  const vape = scanListing({ title: 'Disposable vape kit, unused', description: 'Mint' })
  assert.ok(vape.hard && vape.hard.category === 'tobacco')

  const sword = scanListing({ title: 'Decorative katana sword', description: 'Wall display only' })
  assert.equal(sword.hard, null)
  assert.ok(sword.soft)

  const clean = scanListing({ title: 'Vintage oak desk lamp', description: 'Works great, minor scuffs' })
  assert.equal(clean.hard, null)
  assert.equal(clean.soft, null)
})

test('plain "gun" in a phrase like "staple gun" is not a hard weapon match', () => {
  const staple = scanListing({ title: 'Vintage staple gun', description: 'Works well for upholstery' })
  assert.equal(staple.hard, null)
})

test('new-account caps lift only when the account is old enough and has a sale', () => {
  const now = 1_700_000_000
  const young = { created_at: now - 2 * 86400 }
  const old = { created_at: now - 10 * 86400 }
  assert.equal(isNewAccountLimited(young, 5, now), true, 'young accounts stay limited even with sales')
  assert.equal(isNewAccountLimited(old, 0, now), true, 'older accounts with 0 sales stay limited')
  assert.equal(isNewAccountLimited(old, 1, now), false)
  assert.equal(NEW_ACCOUNT_DAYS, 7)
  assert.equal(NEW_ACCOUNT_LISTING_CAP, 10)
  assert.equal(NEW_ACCOUNT_CHATS_PER_DAY, 8)
  assert.equal(NEW_ACCOUNT_OFFERS_PER_DAY, 10)
  const pub = limitsPublic({ limited: true, listings_used: 3, chats_used: 1, offers_used: 0 })
  assert.equal(pub.new_account, true)
  assert.equal(pub.listings.cap, 10)
  assert.ok(!('score' in pub))
  const lifted = limitsPublic({ limited: false })
  assert.deepEqual(lifted, { new_account: false })
  assert.match(limitError('listing', 10, 10), /10 active/)
  assert.match(limitError('chat', 8, 8), /8 new conversations/)
})

test("numbers like 11 never trip the 1:1 replica rule, but real replicas still do", () => {
  for (const title of ["iPhone 11 case", "Size 11 Nike shoes", "Vintage 2011 lamp", "Air Jordan 11 Retro"]) {
    assert.equal(scanListing({ title, description: "Good condition, pickup only." }).hard, null, title);
  }
  for (const title of ["Nike Dunk 1:1 replica", "Nike Dunk 1:1", "re plica handbag", "knock-off bag"]) {
    assert.equal(scanListing({ title, description: "Great price." }).hard.category, "counterfeit", title);
  }
});
