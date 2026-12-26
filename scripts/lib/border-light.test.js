// The border under the pointer comes up and goes down (`_map/border-light.ts`).

import test from 'node:test'
import assert from 'node:assert/strict'
import { bundleIsland, scratchDir } from './island-bundle.js'

const { createBorderLight, BORDER_IN_MS, BORDER_OUT_MS } = await import(
  await bundleIsland(scratchDir('border-light'), 'public/islands/_map/border-light.ts', 'border-light.mjs')
)

/** A light over a clock the test moves: `run(ms)` draws a frame every 16. */
const rig = (still = false) => {
  /** @type {((now: number) => void) | null} */
  let due = null
  let now = 0
  globalThis.requestAnimationFrame = (f) => {
    due = f
    return 1
  }
  globalThis.cancelAnimationFrame = () => {
    due = null
  }
  performance.now = () => now
  /** @type {Array<[string, number | null]>} */
  const writes = []
  const light = createBorderLight({ write: (/** @type {string} */ iso, /** @type {number | null} */ v) => writes.push([iso, v]), still: () => still })
  const run = (/** @type {number} */ ms) => {
    for (const end = now + ms; now < end; ) {
      now += 16
      const f = due
      due = null
      f?.(now)
    }
  }
  return { ...light, run, writes, asleep: () => due === null, last: (/** @type {string} */ iso) => writes.findLast(([i]) => i === iso)?.[1] }
}

test('a border fades in, holds without a write, and fades out to nothing', () => {
  const r = rig()
  r.show('TD')
  r.run(48)
  assert.ok(r.last('TD') > 0.2 && r.last('TD') < 0.4, `${r.last('TD')}`)
  r.run(BORDER_IN_MS)
  assert.equal(r.last('TD'), 1)
  const held = r.writes.length
  r.run(500)
  assert.equal(r.writes.length, held, 'a still pointer draws nothing')
  assert.ok(r.asleep())
  r.show(null)
  r.run(BORDER_OUT_MS / 2)
  assert.ok(r.last('TD') > 0.3 && r.last('TD') < 0.7)
  r.run(BORDER_OUT_MS)
  assert.equal(r.last('TD'), null, 'the value is taken away')
  assert.ok(r.asleep())
})

test('a pointer that sweeps across never brings a country all the way up', () => {
  const r = rig()
  for (const iso of ['FR', 'DE', 'PL', 'UA']) {
    r.show(iso)
    r.run(48)
  }
  for (const iso of ['FR', 'DE', 'PL']) {
    const top = Math.max(...r.writes.filter(([i]) => i === iso).map(([, v]) => v ?? 0))
    assert.ok(top < 0.45, `${iso} reached ${top}`)
  }
  r.show('FR')
  r.run(1000)
  assert.equal(r.last('FR'), 1)
  for (const iso of ['DE', 'PL', 'UA']) assert.equal(r.last(iso), null)
})

test('cleared from outside, it is written again; under reduced motion it does not fade', () => {
  const r = rig()
  r.show('TD')
  r.run(400)
  r.writes.length = 0
  r.rewrite()
  assert.deepEqual(r.writes, [['TD', 1]])

  const s = rig(true)
  s.show('TD')
  s.show('SD')
  assert.deepEqual(s.writes, [['TD', 1], ['TD', null], ['SD', 1]])
  assert.ok(s.asleep())
})
