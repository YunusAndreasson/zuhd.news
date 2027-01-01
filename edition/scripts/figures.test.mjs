import assert from 'node:assert/strict'
import test from 'node:test'
import { around, figured } from './figures.mjs'
import { ordered } from './order.mjs'

test('of a long text the sentences with figures are kept, and the first', () => {
  const text =
    'The bank met in Abuja. Members spoke at length. Inflation rose to 22.3% in May. Nobody clapped. Two thirds of loans failed.'
  assert.equal(
    figured(text),
    'The bank met in Abuja. Inflation rose to 22.3% in May. Two thirds of loans failed.',
  )
  assert.equal(figured(text, 60), 'The bank met in Abuja. Inflation rose to 22.3% in May.')
})
test('the passage around a figure says what it counts', () => {
  const text = `${'a '.repeat(400)}the toll of 534 people ${'b '.repeat(400)}and 12 ships${' c'.repeat(400)}`
  const found = around(text, ['534', '12'], 40)
  assert.match(found, /toll of 534 people/)
  assert.match(found, / \.\.\. .*12 ships/)
  assert.ok(found.length < 200)
})
test('without a front page order of this edition, new and widely reported stories go first', () => {
  const s = (slug, addedAt, eventCoverage) => ({ slug, addedAt, eventCoverage })
  const feed = {
    generated: 'now',
    categories: { a: [s('old', 1, 900), s('new', 9e6, 10)], b: [s('big', 9e6, 300), s('led', 1, 1)] },
  }
  const order = (edit) => ordered(feed, edit).map((x) => x.slug)
  assert.deepEqual(order({ edition: 'before', rank: ['led'] }), ['big', 'new', 'old', 'led'])
  assert.deepEqual(order({ edition: 'now', rank: ['led', 'old'] }), ['led', 'old', 'big', 'new'])
})
