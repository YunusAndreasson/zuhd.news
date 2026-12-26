// The open story's country in the corner of the map (`_map/story-country.ts`).

import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { bundleIsland, scratchDir } from './island-bundle.js'

const { window } = new JSDOM('<!doctype html><body></body>')
globalThis.document = window.document
globalThis.window = /** @type {any} */ (window)

const { createStoryCountry } = await import(
  await bundleIsland(scratchDir('story-country'), 'public/islands/_map/story-country.ts', 'story-country.mjs')
)

const settle = () => new Promise((resolve) => setTimeout(resolve))

/** @param {(iso: string) => Promise<any>} [figures] */
const box = (figures) => {
  /** @type {string[]} */
  const asked = []
  const block = createStoryCountry({
    nameOf: (/** @type {string} */ iso) => ({ TT: 'Trinidad and Tobago', CU: 'Cuba', PK: 'Pakistan' })[iso] ?? iso,
    figuresOf: async (/** @type {string} */ iso) => {
      asked.push(iso)
      if (figures) return figures(iso)
      const list = document.createElement('ul')
      list.textContent = iso
      return list
    },
  })
  return { ...block, asked, rows: () => block.element.querySelector('.map-story-country-rows').textContent }
}

test('one country is a heading, and closing the story puts the block away', async () => {
  const b = box()
  assert.equal(b.element.hidden, true)
  b.show('a', ['PK'])
  await settle()
  assert.equal(b.element.hidden, false)
  assert.equal(b.element.querySelector('.map-story-country-name').textContent, 'Pakistan')
  assert.equal(b.element.querySelectorAll('button').length, 0)
  assert.equal(b.rows(), 'PK')
  b.show(null, [])
  assert.equal(b.element.hidden, true)
  assert.equal(b.rows(), '')
})

test('several are a choice, kept while the story loads and dropped with it', async () => {
  const b = box()
  b.show('a', ['TT', 'CU'])
  await settle()
  const [tt, cu] = b.element.querySelectorAll('button')
  assert.equal(tt.getAttribute('aria-pressed'), 'true')
  cu.click()
  await settle()
  assert.equal(b.rows(), 'CU')
  // The island tells it again once the story has loaded.
  b.show('a', ['TT', 'CU'])
  await settle()
  assert.equal(b.rows(), 'CU')
  assert.equal(cu.getAttribute('aria-pressed'), 'true')
  b.show('b', ['PK'])
  await settle()
  assert.equal(b.rows(), 'PK')
})

test('a slow answer for one country never lands under another', async () => {
  /** @type {Record<string, (v: any) => void>} */
  const waiting = {}
  const b = box((iso) => new Promise((resolve) => (waiting[iso] = resolve)))
  const list = (/** @type {string} */ text) => Object.assign(document.createElement('ul'), { textContent: text })
  b.show('a', ['TT'])
  b.show('b', ['PK'])
  waiting.PK(list('PK'))
  await settle()
  waiting.TT(list('TT'))
  await settle()
  assert.equal(b.rows(), 'PK')
})
