import test from 'node:test'
import assert from 'node:assert/strict'
import { scanListingText, norm, priceOf } from '../src/listing-guard.js'

const scan = (title, description = '', extra = {}) => scanListingText({ title, description, category: 'general', ...extra })
const blocked = (title, description, extra) => { const r = scan(title, description, extra); assert.ok(r.hard, `should block: ${title} / ${description}`); return r.hard }
const clean = (title, description, extra) => { const r = scan(title, description, extra); assert.equal(r.hard, null, `should NOT block: ${title} / ${description} -> ${r.hard && r.hard.match}`); return r }

test('normaliser: accents, hyphens, punctuation', () => {
  assert.equal(norm('Hermès Birkin-style!'), 'hermes birkin style')
  assert.equal(norm("Driver's License"), 'drivers license')
  assert.equal(norm('Scale 1:1'), 'scale 1to1')
})

test('firearms, ammo and parts are blocked', () => {
  for (const t of ['Used 9mm pistol', 'Glock 19 slide', 'AR-15 upper receiver', 'Box of ammo, 50 rounds', 'Remington 12 gauge shotgun', 'Rifle scope', 'Hunting rifle', 'Gun holsters for sale', 'Ammunition lot', 'Suppressor tube', 'Smith & Wesson revolver']) blocked(t, '')
  assert.equal(blocked('Gun for sale', 'loaded, with holster').category, 'weapons')
  assert.ok(blocked('Selling a gun', 'barely used, selling fast'))
})

test('gun words that are not guns pass', () => {
  for (const t of ['Gun metal grey leather tote', 'Gunmetal finish bracelet', 'Gun-metal grey watch band', 'Hot glue gun', 'Nerf gun lot', 'Staple gun, works well', 'Water gun set', 'Massage gun, new', 'Top Gun bomber jacket', "Guns N' Roses tour tee", 'Tattoo gun kit', 'Heat gun for crafts', 'Toy gun for costume', 'Rifle Paper Co. planner', 'Surge suppressor power strip', 'Beatles Revolver vinyl LP', 'Pistol grip hair dryer', 'Ammo box style pencil case', 'Mammoth tusk replica statue', 'Hammock stand', 'Cigarette jeans, high rise', 'Tweed blazer', 'Weed whacker', 'Seaweed snack tray', 'Bullet journal, dotted', 'Magic Bullet blender', 'Paint spray gun', 'Pencil grip pistol hair dryer']) clean(t, 'Great condition, minor wear, for sale')
})

test('weapons such as switchblades are blocked, ordinary knives and swords-as-decor are not blocked', () => {
  blocked('Switchblade knife'); blocked('Butterfly knife trainer'); blocked('Brass knuckles'); blocked('Ninja throwing stars set'); blocked('Dynamite sticks'); blocked('Explosives kit')
  clean('Kitchen knife set, Wusthof'); clean('Pocket knife, Swiss Army')
  assert.ok(scan('Katana sword wall display').soft, 'sword is queued, not blocked')
  assert.ok(scan('Pepper spray keychain').soft)
  clean('Explosive Energy pre-workout', 'Explosive power')
})

test('drugs, paraphernalia and prescription meds are blocked', () => {
  for (const t of ['Glass bong', 'Dab rig kit', 'Rolling papers lot', 'Oxycodone pills', 'Adderall 30mg', 'Cocaine (not really a lamp)', 'THC gummies', 'Marijuana grinder', 'Ozempic pens', 'prescription pills for sale', 'Delta 8 cart']) blocked(t, '')
  clean('Prescription sunglasses frame'); clean('Prescription glasses case'); clean('Tweed jacket'); clean('Bongo drums'); clean('Weed barrier fabric'); clean('Methodist hymnal, 1966')
  assert.ok(scan('CBD lotion').soft); assert.ok(scan('Hookah set').soft)
})

test('alcohol, tobacco and vapes', () => {
  blocked('Sealed bottle of bourbon'); blocked('Unopened Hennessy 750ml'); blocked('Vintage 1998 wine, sealed')
  blocked('Disposable vape kit, unused'); blocked('E-cigarette starter'); blocked('Juul pods'); blocked('Pack of cigarettes'); blocked('Box of Cuban cigars', ''); blocked('Loose leaf tobacco 2oz')
  clean('Wine glasses, set of 4'); clean('Wine red velvet dress'); clean('Wine tote bag'); clean('Beer stein, ceramic'); clean('Gin and tonic candle'); clean('Cigarette pants, black'); clean('Cigar box guitar kit'); clean('Tobacco brown leather boots'); clean('Rum raisin scented candle'); clean('Cigar box, wooden'); clean('Crown Royal bag, purple'); clean('Sake set, ceramic cups'); clean('Wine bottle opener'); clean('Bath bomb set')
})

test('recalled items, live animals, adult content, gift cards and personal data', () => {
  blocked('Baby sleeper', 'This is a recalled item from last year'); blocked('Fisher-Price Rock n Play sleeper'); blocked('Crib bumper pads'); blocked('Inclined sleeper')
  clean('Not recalled, checked CPSC site', 'Not recalled'); clean('Car bumper pads for dock')
  blocked('Live puppy, 8 weeks', 'AKC papers'); blocked('Kittens for sale'); blocked('Rehoming my dog')
  clean('Puppy love tee', 'Soft cotton'); clean('Plush stuffed puppy'); clean('Dog collar for sale'); clean('Cat toy set'); clean('Live edge wood slab'); clean('Bird house, wooden')
  blocked('Adult toys, new'); blocked('Used panties'); blocked('Vibrator'); blocked('XXX dvd')
  clean('Nude heels, size 8'); clean('Nude lipstick'); clean('Mens tee XXX-large'); clean('Sexy red dress'); clean('Essex hoodie')
  blocked('$50 Amazon gift card'); blocked('Steam wallet code'); blocked('Promo code for sale')
  clean('Gift card holder, leather'); clean('Gift card box ornament'); clean('Gift wrap set')
  blocked('Fake ID maker', 'novelty'); blocked('SSN lookups'); blocked('Vintage stereo', 'Stolen property, asking cheap')
  blocked('Old binder', 'Includes 123-45-6789 on page 2'); blocked('Binder', 'card 4111 1111 1111 1111')
  clean('Binder', 'order 1234 5678 9012 3456 serial')
})

test('counterfeit and replica wording is blocked, honest wording is not', () => {
  blocked('Rolex replica watch 1:1', 'Looks just like the real one'); blocked('R3pl1ca Chanel bag', 'great condition'); blocked('Louis Vuitton knockoff'); blocked('Gucci AAA quality belt'); blocked('R e p l i c a bag'); blocked('Counterfeit Nike shoes')
  blocked('Gucci-style crossbody bag'); blocked('Inspired by Birkin tote', 'A lookalike everyday bag'); blocked('Dior dupe lip oil'); blocked('Dupe for Chanel bag'); blocked('Looks like Louis Vuitton Neverfull')
  clean('Not a replica, 100% authentic Gucci belt', 'Comes with receipt', { listing_type: 'fixed', starting_bid: 30000 })
  clean('Gucci belt', 'No fakes or replicas here. Authentic.', { listing_type: 'fixed', starting_bid: 30000 })
  clean('Gucci GG belt, style no. 1234', 'Style number 1234', { listing_type: 'fixed', starting_bid: 30000 })
  clean('Boho inspired maxi dress', 'Inspired by the 70s'); clean('Disney inspired tote'); clean('Vintage style dress'); clean('Vintage-inspired necklace')
  clean('Tanzanite ring, AAA grade gemstone', 'natural stone'); clean('Poster, scale 1:1'); clean('Aspect ratio 1:1 print')
  clean('Chicago Bulls replica jersey', 'official licensed'); assert.ok(scan('Chicago Bulls replica jersey').soft, 'replica jersey is queued, not blocked')
  assert.equal(blocked('Replica designer handbag').category, 'counterfeit')
  clean('Chanel No. 5 perfume, authentic', 'with box')
})

test('luxury brand priced far below its floor is flagged, not blocked', () => {
  const fixed = (title, cents, extra = {}) => scan(title, 'Great shape', { listing_type: 'fixed', starting_bid: cents, ...extra })
  const lv = fixed('Louis Vuitton Neverfull MM', 4500)
  assert.equal(lv.hard, null); assert.equal(lv.risks[0].code, 'brand_price'); assert.match(lv.risks[0].reason, /Louis Vuitton/)
  assert.equal(fixed('Gucci Marmont bag', 38000).risks.length, 0)
  assert.equal(fixed('Rolex Submariner', 90000).risks[0].code, 'brand_price')
  assert.equal(fixed('Yeezy 350 V2', 2500).risks.length, 1)
  assert.equal(fixed('Yeezy 350 V2', 9000).risks.length, 0)
  assert.equal(fixed('Nike Air Max', 1500).risks.length, 0, 'brands not on the list are fine')
  assert.equal(fixed('Gucci scarf', 1500, { brand: 'Gucci' }).risks.length, 1)
  // Auctions with a low start are normal; a low buy-now is not.
  assert.equal(scan('Prada nylon bag', '', { listing_type: 'auction', starting_bid: 100 }).risks.length, 0)
  assert.equal(scan('Prada nylon bag', '', { listing_type: 'auction', starting_bid: 100, buy_now_cents: 2500 }).risks.length, 1)
  // Ordinary words that are also brands
  assert.equal(fixed('Supreme pizza cookbook', 500).risks.length, 0)
  assert.equal(fixed('Supreme box logo hoodie', 1500).risks.length, 1)
  assert.equal(fixed('Off-white cotton dress', 1000).risks.length, 0)
  assert.equal(fixed('Off-White Virgil Abloh belt', 1500).risks.length, 1)
  assert.equal(fixed('Michael Jordan jersey', 1500).risks.length, 0)
  assert.equal(fixed('Air Jordan 4 retro', 1500).risks.length, 1)
  assert.equal(fixed('Celine Dion CD', 500).risks.length, 0)
  assert.equal(fixed('Omega 3 fish oil case', 500).risks.length, 0)
  assert.equal(fixed('Item', 1200, { brand: 'Chanel' }).risks.length, 1)
})

test('"no box, no receipt" on a designer listing is flagged', () => {
  const r = scan('Louis Vuitton wallet', 'No box, no receipt. Found it.', { listing_type: 'fixed', starting_bid: 40000 })
  assert.equal(r.hard, null); assert.ok(r.risks.some((x) => x.code === 'auth_doubt'))
  assert.equal(scan('Zara blazer', 'No box, no receipt', { listing_type: 'fixed', starting_bid: 4000 }).risks.length, 0)
  assert.equal(scan('Gucci belt', 'Comes with box and receipt', { listing_type: 'fixed', starting_bid: 40000 }).risks.length, 0)
})

test('priceOf', () => {
  assert.equal(priceOf({ listing_type: 'fixed', starting_bid: 2500 }), 2500)
  assert.equal(priceOf({ listing_type: 'auction', starting_bid: 100 }), null)
  assert.equal(priceOf({ listing_type: 'auction', starting_bid: 100, buy_now_cents: 900 }), 900)
})

test('split-up words only count next to fashion words; replicate is just English', () => {
  blocked('re plica handbag')
  clean('Replicate the look of a designer bag with this tote', 'Soft canvas')
  clean('Replication of antique clock, brass')
})

test('adding harmless words does not hide a banned item', () => {
  blocked('Glock 19 handgun with ammunition', 'Also a Lego Star Wars set, vinyl album, toy and a stuffed puppy')
  blocked('Revolver for sale', 'Smith and Wesson, 6 shot')
  clean('Revolver by The Beatles, vinyl LP')
})
