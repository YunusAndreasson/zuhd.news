import assert from 'node:assert/strict'
import test from 'node:test'
import { open, quoted } from './due.mjs'

test('a day is due until it is over, and a month until that month is', () => {
  const day = { precision: 'day', due: '2026-12-31' }
  const month = { precision: 'month', due: '2027-01-31' }
  assert.deepEqual(
    ['2026-12-31', '2027-01-01', '2027-02-01'].map((today) => [open(day, today), open(month, today)]),
    [
      [true, true],
      [false, true],
      [false, false],
    ],
  )
})
test('a quote has to stand in the report', () => {
  const body = 'The court said the trial would open on “12 January” in The Hague.'
  assert.ok(quoted(body, 'the trial would open on "12 January"'))
  assert.ok(!quoted(body, 'the trial would open on 13 January'))
  assert.ok(!quoted(body, 'the trial'))
})
