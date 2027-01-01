import assert from 'node:assert/strict'
import test from 'node:test'
import { publication, schedule } from '../src/lib/publication.ts'
import { onVisit } from '../src/lib/visit.ts'

test('all five releases advance in order, even after a delayed 22 UTC build', () => {
  const starts = ['31T05', '31T10', '31T14', '31T18', '31T22', '01T05'].map(
    (slot) => new Date((slot.startsWith('31') ? '2026-12-' : '2027-01-') + slot + ':00Z'),
  )
  for (const [i, start] of starts.slice(0, -1).entries()) {
    const current = schedule(start)
    const next = starts[i + 1]
    assert.equal(current.next, next.toISOString())
    assert.deepEqual(schedule(new Date(+next - 1)), current)
    assert.equal(schedule(next).serial, current.serial + 1)
  }
})

test('compare publication days in the reader’s time zone, including fractional offsets and daylight changes', () => {
  const made = Date.parse('2026-12-31T10:13Z')
  const earlier = made - 3600000
  assert.equal(publication(made, 'Pacific/Kiritimati')('story', earlier), '31 Dec, 23:13')
  assert.equal(publication(made, 'Asia/Kathmandu')('story', earlier), '14:58')
  assert.equal(publication(made, 'Pacific/Honolulu')('story', made), '00:13')
  const spring = Date.parse('2026-03-08T05:00Z')
  assert.equal(publication(spring, 'America/New_York')('next', spring + 5 * 3600000), '06:00')
})

test('visits follow editions, skip speculative loads and never regress on old pages', (t) => {
  const doc = new EventTarget()
  const data = new Map()
  const storage = { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) }
  for (const [key, value] of Object.entries({ document: doc, localStorage: storage })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() =>
      old ? Object.defineProperty(globalThis, key, old) : Reflect.deleteProperty(globalThis, key),
    )
  }
  const check = (edition, from) => onVisit(edition, (actual) => assert.equal(actual, from))
  check(1, 0)
  check(2, 1)
  check(2, 1)
  doc.prerendering = true
  check(5, 3)
  doc.prerendering = false
  check(3, 2)
  doc.dispatchEvent(new Event('prerenderingchange'))
  check(1, 0)
  check(5, 3)
  storage.setItem('edition-seen', '7')
  check(9, 7)
  storage.setItem('edition-seen', 'damaged')
  check(10, 0)
  check(11, 10)
  storage.getItem = () => {
    throw new Error('disabled')
  }
  check(10, 0)
})
