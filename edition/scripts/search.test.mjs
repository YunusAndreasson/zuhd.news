import assert from 'node:assert/strict'
import test from 'node:test'
import { find, prepare } from '../src/lib/search.ts'

const stories = [
  { title: 'What the minister said', text: 'A report from Brazil on copper and shipping.' },
  { title: 'Copper exports rise', location: 'Brasília', text: 'Ports in Brazil are expanding.' },
  { title: 'AI labs open', text: 'New work in the US.' },
  { title: 'AI’s next step', text: 'More research is on the way.' },
].map((s, i) => ({ href: '/a/' + i, location: '', date: '2 Jan', desk: 'Economy', ...s }))
const index = prepare(stories)
const search = (query) => find(index, query).stories.map((s) => s.title)

test('headlines outrank mentions, while ties and an empty query retain the edition order', () => {
  assert.deepEqual(search('copper'), ['Copper exports rise', 'What the minister said'])
  assert.deepEqual(
    search(''),
    stories.map((s) => s.title),
  )
  assert.deepEqual(search('ai'), ['AI labs open', 'AI’s next step'])
  assert.deepEqual(search('U.S.'), ['AI labs open'])
})

test('all words must match across headline, place, desk, date or full text', () => {
  assert.deepEqual(search('BRASILIA economy Jan expanding'), ['Copper exports rise'])
  assert.deepEqual(search('copper shipping'), ['What the minister said'])
  assert.deepEqual(search('AI shipping'), [])
  assert.deepEqual(search('.*[]'), [])
})

test('a word is found from its start, never from the middle of another', () => {
  const index = prepare(
    ['Boiled eggs', 'Oilfield fire', 'Court seizes $475 million', 'They call it ‘oil country’'].map(
      (title, i) => ({ href: '/b/' + i, location: '', date: '2 Jan', desk: 'Economy', title }),
    ),
  )
  const titles = (query) => find(index, query).stories.map((s) => s.title)
  assert.deepEqual(titles('oil'), ['Oilfield fire', 'They call it ‘oil country’'])
  assert.deepEqual(titles('475'), ['Court seizes $475 million'])
  assert.deepEqual(titles('$475 court'), ['Court seizes $475 million'])
})
