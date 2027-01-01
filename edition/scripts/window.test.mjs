import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { at, change, completed, convert, median, moved, readOn, span, worthThen } from '../src/lib/window.ts'

const close = (a, b, by = 0.005) => assert.ok(Math.abs(a - b) < by, `${a} is not ${b}`)

test('each kind of quote moves in its own sense', () => {
  close(moved(100, 110), 10)
  // A dollar that buys 110 instead of 100 leaves the currency worth 9.09% less, not 10%.
  close(moved(100, 110, 'inverse'), -9.09)
  assert.equal(moved(40, 60, 'points'), 20)
  assert.equal(moved(4, 4.25, 'points') * 100, 25)
})
test('a company abroad needs a rate for both days', () => {
  assert.equal(worthThen(200, { then: 50, now: 100 }), 100)
  close(worthThen(200, { then: 100, now: 100 }, { then: 10, now: 11 }), 220)
  assert.equal(worthThen(200, { then: 50, now: 100 }, { now: 11 }), null)
})
test('a price still being made is dropped', () => {
  const s = completed(['2026-12-29', '2026-12-30', '2026-12-31'], [1, 2, 3], [true, true, false])
  assert.deepEqual(s, { dates: ['2026-12-29', '2026-12-30'], values: [1, 2] })
})
test('dates without a year are counted back from the last', () => {
  const t = readOn(['30 Dec', '31 Dec', '2 Jan'], '2027-01-02').map((d) =>
    new Date(d).toISOString().slice(0, 10),
  )
  assert.deepEqual(t, ['2026-12-30', '2026-12-31', '2027-01-02'])
})
test('a market in another money moves with its rate, on the days that have both', () => {
  const dates = ['2026-12-23', '2026-12-29', '2026-12-30']
  const shares = convert(
    { dates, values: [100, 101, 102] },
    { dates: [dates[0], dates[2]], values: [1, 1.05] },
  )
  assert.deepEqual(shares.dates, [dates[0], dates[2]])
  // Two per cent up at home is a loss for somebody who counts in dollars.
  close(moved(shares.values[0], shares.values[1]), -2.857)
})
test('the reading beside a change is that of its last day', () => {
  const coin = { dates: ['2026-12-23', '2026-12-30', '2026-12-31'], values: [783, 864.54, 1030] }
  assert.equal(at(coin, '2026-12-30'), 864.54)
})
test('a missing end is a gap, never the nearest reading', () => {
  const s = { dates: ['2026-12-01', '2026-12-09'], values: [1, 2] }
  assert.equal(change(s, { from: '2026-12-02', to: '2026-12-09' }), null)
  assert.equal(change(s, { from: '2026-12-01', to: '2026-12-09' }), 100)
})
test('the week before the new year is compared where most markets traded', () => {
  const { exchanges } = JSON.parse(readFileSync(new URL('./fixtures/markets.json', import.meta.url), 'utf8'))
  const all = exchanges.map((e) => completed(e.dates, e.values, e.completed))
  const week = span(all, 7)
  assert.deepEqual(week, { from: '2026-12-23', to: '2026-12-30' })
  const rows = all
    .map((s, i) => ({ city: exchanges[i].city, by: change(s, week) }))
    .filter((r) => r.by !== null)
  assert.equal(rows.length, 29)
  assert.equal(rows.filter((r) => r.by > 0).length, 20)
  close(median(rows.map((r) => r.by)), 0.53)
  close(rows.find((r) => r.city === 'Istanbul').by, 5.18)
  close(rows.find((r) => r.city === 'Mumbai').by, -1.71)
})
