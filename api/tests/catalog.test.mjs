import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeCondition, conditionLabel, conditionAliases, parseMultiParam, splitFilter,
  lotMatchesFilters, extractStructuredSize, COLORS, CONDITIONS,
} from '../src/catalog.js'

test('Vinted-style conditions have five levels and map legacy slugs', () => {
  assert.equal(CONDITIONS.length, 5)
  assert.equal(normalizeCondition('new'), 'new_with_tags')
  assert.equal(normalizeCondition('like-new'), 'very_good')
  assert.equal(normalizeCondition('fair'), 'satisfactory')
  assert.equal(normalizeCondition('Good'), 'good')
  assert.equal(conditionLabel('like-new'), 'Very good')
  assert.ok(conditionAliases('very_good').includes('like-new'))
})

test('parseMultiParam accepts repeated and comma-separated query values', () => {
  const q = new URLSearchParams('condition=good,very_good&color=Black&color=Blue')
  assert.deepEqual(parseMultiParam(q, 'condition'), ['good', 'very_good'])
  assert.deepEqual(parseMultiParam(q, 'color'), ['Black', 'Blue'])
  assert.deepEqual(splitFilter('M,L,XL'), ['M', 'L', 'XL'])
})

test('lotMatchesFilters treats attribute filters as multi-select OR', () => {
  const lot = { category: 'fashion', condition: 'very_good', size: 'M', color: 'Brown', material: 'Leather', brand: 'Unmarked', listing_type: 'fixed', current_bid: 4000, title: 'Leather jacket' }
  assert.equal(lotMatchesFilters(lot, { condition: 'very_good,good' }), true)
  assert.equal(lotMatchesFilters(lot, { condition: 'like-new' }), true) // legacy alias
  assert.equal(lotMatchesFilters(lot, { condition: 'satisfactory' }), false)
  assert.equal(lotMatchesFilters(lot, { size: 'S,M' }), true)
  assert.equal(lotMatchesFilters(lot, { size: 'L' }), false)
  assert.equal(lotMatchesFilters(lot, { color: 'Black,Brown' }), true)
  assert.equal(lotMatchesFilters(lot, { material: 'Leather' }), true)
  assert.equal(lotMatchesFilters(lot, { brand: 'Unm' }), true)
  assert.equal(lotMatchesFilters(lot, { type: 'auction' }), false)
  assert.equal(lotMatchesFilters(lot, { min_price: 5000 }), false)
  assert.equal(lotMatchesFilters(lot, { q: 'jacket' }), true)
})

test('extractStructuredSize reads clothing, shoe and one-size tokens without eating Men\'s', () => {
  assert.equal(extractStructuredSize('fashion', "Men's M — chest 42 in"), 'M')
  assert.equal(extractStructuredSize('fashion', "Women's M / US 8 — bust 40 in"), 'M')
  assert.equal(extractStructuredSize('fashion', 'One size; about 28 × 28 in plus fringe'), 'One size')
  assert.equal(extractStructuredSize('fashion', 'Tagged 30×30; waist 15.5 in flat'), '30')
  assert.equal(extractStructuredSize('fashion', "Men's 40R — chest 40 in"), '40R')
  assert.equal(extractStructuredSize('shoes', "Women's US 8 / EU 38.5; insole 9.5 in"), 'US 8')
  assert.equal(extractStructuredSize('home', 'W 31 × D 32 × H 30 in'), null)
  assert.ok(COLORS.includes('Brown'))
})
