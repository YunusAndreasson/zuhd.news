// Run: node --test scripts/lib/token-plan.test.js
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { OUTLET_GROUPS } from './desk-feed.js'
import { CYCLE_HOURS, LEAST, MOST, SEARCHES, allowance, cyclesLeft, hoursToCover, leavesGap, planOf } from './token-plan.js'

const at = (/** @type {string} */ iso) => Date.parse(iso)

test('the cycles left in a month are counted with this one', () => {
  assert.equal(cyclesLeft(at('2027-01-01T05:02:00Z')), 155)
  assert.equal(cyclesLeft(at('2027-01-02T18:02:00Z')), 147)
  assert.equal(cyclesLeft(at('2027-01-31T22:02:00Z')), 1)
  assert.equal(cyclesLeft(at('2027-02-28T18:02:00Z')), 2)
  assert.equal(cyclesLeft(at('2027-12-31T23:30:00Z')), 1)
})

test('a cycle takes its share of the month, within the owner\'s limit', () => {
  const start = at('2027-01-01T05:02:00Z')
  assert.equal(MOST, 30)
  assert.equal(allowance({ used: 0, of: 5000 }, start), 30)
  assert.equal(allowance({ used: 1500, of: 5000 }, start), 21)
  assert.equal(allowance({ used: 4990, of: 5000 }, start), LEAST)
  assert.equal(allowance(null, start), LEAST)
  assert.equal(allowance({ used: Number.NaN, of: 5000 }, start), LEAST)
})

test('a month of cycles at their full allowance leaves the month\'s tokens over', () => {
  for (const [year, month] of [[2027, 0], [2027, 1], [2027, 3]]) {
    let used = 0
    for (let day = 1; new Date(Date.UTC(year, month, day)).getUTCMonth() === month; day++) {
      for (const h of CYCLE_HOURS) used += allowance({ used, of: 5000 }, Date.UTC(year, month, day, h, 2))
    }
    assert.ok(used <= 4900, `${year}-${month + 1}: ${used}`)
  }
})

test('what is over after the searches goes to each use in turn, and adds up', () => {
  for (let n = LEAST; n <= MOST; n++) {
    const { looks, panels, pages } = planOf(n)
    assert.equal(SEARCHES + looks + panels + pages, n)
  }
  assert.deepEqual(planOf(MOST), { looks: 6, panels: 3, pages: 4 })
  assert.deepEqual(planOf(LEAST), { looks: 1, panels: 0, pages: 0 })
})

// Each `queryArticles(` and `soft(` in the fetcher is a token, and the groups are one each.
test('the searches the plan counts are those the fetcher makes', () => {
  const script = readFileSync(new URL('../fetch-news-api.js', import.meta.url), 'utf8')
  const count = (/** @type {RegExp} */ re) => script.match(re)?.length ?? 0
  const events = count(/apiPost\('event\/getEvents'/g)
  const plain = count(/(?<!function )\bqueryArticles\((?!params)/g)
  const desks = count(/\bsoft\('/g)
  assert.deepEqual([events, plain, desks, Object.keys(OUTLET_GROUPS).length], [1, 4, 3, 5])
  assert.equal(events * 5 + plain + desks + Object.keys(OUTLET_GROUPS).length, SEARCHES)
})

test('a search is read on when its full page does not reach the cycle before', () => {
  const now = at('2027-01-02T14:02:00Z')
  assert.ok(Math.abs(hoursToCover(now) - 4.03) < 0.01)
  assert.ok(Math.abs(hoursToCover(at('2027-01-02T05:02:00Z')) - 7.03) < 0.01)
  const page = (/** @type {number} */ n, /** @type {string} */ last) => Array.from({ length: n }, () => ({ dateTime: last }))
  assert.equal(leavesGap(page(100, '2027-01-02T12:00:00Z'), now), true)
  assert.equal(leavesGap(page(100, '2027-01-02T09:00:00Z'), now), false)
  assert.equal(leavesGap(page(99, '2027-01-02T12:00:00Z'), now), false)
  assert.equal(leavesGap([], now), false)
})
