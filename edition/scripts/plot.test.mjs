import assert from 'node:assert/strict'
import test from 'node:test'
import { difference } from '../src/lib/format.ts'
import { linePath } from '../src/lib/plot.ts'

test('market growth and rates have different units, including reverse comparisons', () => {
  assert.equal(difference(80, 100, false, false).text, '+25.0%')
  assert.equal(difference(100, 80, false, false).text, '−20.0%')
  assert.equal(difference(4.5, 4.25, true, false).text, '−0.25 points')
  assert.equal(difference(22, 23, true, true).text, '+1 point')
  assert.equal(difference(0, 0, false, false).text, 'No change')
  assert.equal(difference(0, 1, false, false).text, 'N/A')
})
test('rate changes step on the decision date and gaps break the line', () => {
  const x = (i) => i * 2
  const y = (v) => 10 - v
  assert.equal(linePath([2, 4, null, 3], x, y, true), 'M0.00 8.00H2.00L2.00 6.00M6.00 7.00')
  assert.equal(linePath([2, 4], x, y), 'M0.00 8.00L2.00 6.00')
})
