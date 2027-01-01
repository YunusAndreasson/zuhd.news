import assert from 'node:assert/strict'
import test from 'node:test'
import { standing } from './last.mjs'

const sudan = { iso2: 'SD', vintage: 'Jan 2026', p3plus: 19 }
const yemen = { iso2: 'YE', vintage: 'Apr 2026', p3plus: 5 }
const codes = (list) => list.map((t) => t.iso2)

test('a country whose assessment is a year old is not dropped', () => {
  assert.deepEqual(codes(standing([sudan, yemen], [yemen], new Date('2027-01-01'))), ['YE', 'SD'])
})
test('a newer assessment takes its place, and after two years it goes', () => {
  const next = { ...sudan, vintage: 'Feb 2027' }
  assert.deepEqual(standing([sudan], [next], new Date('2027-03-01')), [next])
  assert.deepEqual(standing([sudan], [yemen], new Date('2028-01-01')), [yemen])
  assert.deepEqual(standing(undefined, [yemen], new Date('2027-01-01')), [yemen])
})
