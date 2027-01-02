import assert from 'node:assert/strict'
import test from 'node:test'
import { difference, scaleLabel } from '../src/lib/format.ts'
import { figurePlace, linePath } from '../src/lib/plot.ts'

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
test('a figure stays by its own point, off the axis and inside the drawing', () => {
  const drawing = { right: 346, base: 220, size: 15 }
  assert.deepEqual(figurePlace({ x: 0, y: 199 }, '27', { ...drawing, high: false }), { x: 9, y: 216 })
  assert.deepEqual(figurePlace({ x: 170, y: 40 }, '$117.64', { ...drawing, high: true }), { x: 170, y: 31 })
  const low = { x: 86, y: 210, before: 90, after: 205 }
  assert.deepEqual(figurePlace(low, '4%', { ...drawing, high: false }), { x: 95, y: 201 }, 'over a low point near zero')
  assert.equal(figurePlace({ ...low, after: 90, before: 205 }, '4%', { ...drawing, high: false }).x, 77)
  assert.equal(figurePlace({ x: 340, y: 40 }, '4', { ...drawing, high: true }).x, 340)
})
test('beside a line a reading is short and keeps its unit', () => {
  assert.deepEqual(['67 in 100', '$90.33 a barrel', '52%', '27'].map(scaleLabel), ['67%', '$90.33', '52%', '27'])
})
