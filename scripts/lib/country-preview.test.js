// The country sheet an article's prose opens.

import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { bundleIsland, scratchDir } from './island-bundle.js'

const bundlePath = await bundleIsland(scratchDir('country-preview'), 'public/islands/country-preview.ts', 'cp.mjs')

const SUDAN = {
  iso2: 'SD',
  name: 'Sudan',
  flag: '🇸🇩',
  region: 'Africa',
  metaLine: 'Khartoum · 50M',
  highlights: [{ label: 'HDI', value: '0.516', rank: 170, total: 193 }, { label: 'GDP', value: '$51.7B', rank: null, total: 0 }],
  coverage: [{ slug: 'a-story', title: 'Rice “Handout” <b>Kills</b>', dateFormatted: '24 December', category: 'politics' }],
}
const settle = () => new Promise((r) => setTimeout(r, 10))

const setup = async (answer) => {
  const { window } = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://zuhd.news/a/x' })
  const proto = window.HTMLDialogElement.prototype
  proto.showModal = function () { this.setAttribute('open', '') }
  proto.close = function () {
    if (!this.hasAttribute('open')) return
    this.removeAttribute('open')
    this.dispatchEvent(new window.Event('close'))
  }
  const asked = []
  Object.assign(globalThis, {
    window,
    document: window.document,
    fetch: async (url) => {
      asked.push(url)
      return answer(url)
    },
  })
  const { mount } = await import(`${bundlePath}?${Math.random()}`)
  const press = (props) => {
    const container = window.document.createElement('div')
    window.document.body.append(container)
    return mount(container, props)
  }
  return { window, asked, press, body: window.document.body }
}
const ok = (data) => ({ ok: true, json: async () => data })

test('it states the country, its ranks and its stories, each as text', async () => {
  const { asked, press, body } = await setup(() => ok(SUDAN))
  press({ iso: 'SD', href: '/country/SD' })
  assert.equal(body.querySelector('dialog').getAttribute('aria-label'), 'Country preview')
  assert.match(body.textContent, /Loading/)
  await settle()
  assert.deepEqual(asked, ['/api/country/SD.json'])
  assert.equal(body.querySelector('h2').textContent, 'Sudan')
  assert.equal(body.querySelector('dialog').getAttribute('aria-labelledby'), body.querySelector('h2').id)
  assert.deepEqual(
    [...body.querySelectorAll('.country-preview-metric')].map((row) => [...row.children].map((c) => c.textContent)),
    // The rank as the map and the page print it, and none where there is none.
    [['HDI', '0.516', '', '170 / 193'], ['GDP', '$51.7B', '']],
  )
  const story = body.querySelector('.country-preview-coverage-row')
  assert.equal(story.getAttribute('href'), '/a/a-story')
  assert.match(story.textContent, /Rice “Handout” <b>Kills<\/b>/)
  assert.equal(body.querySelector('.country-preview-full-link').getAttribute('href'), '/country/SD')
})

test('a second country replaces the first, and a shut sheet leaves nothing behind', async () => {
  const { window, press, body } = await setup(() => ok(SUDAN))
  press({ iso: 'SD' })
  press({ iso: 'TD' })
  await settle()
  assert.equal(body.querySelectorAll('dialog').length, 1)
  assert.equal(body.children.length, 1)
  const dialog = body.querySelector('dialog')
  dialog.querySelector('h2').dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  assert.equal(body.children.length, 1, 'a press inside the sheet keeps it')
  dialog.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
  assert.equal(body.children.length, 0)
})

test('a country that cannot be fetched says so', async () => {
  const { press, body } = await setup(() => ({ ok: false, status: 404 }))
  press({ iso: 'SD' })
  await settle()
  assert.match(body.textContent, /Couldn’t load country preview/)
})

test('it opens on what stands out, in words, where the payload says so', async () => {
  const standouts = [{ key: 'fertilityRate', label: 'fertility rate', value: '4.3', year: 2024, note: '15th highest of 168' }]
  const { press, body } = await setup(() => ok({ ...SUDAN, standouts }))
  press({ iso: 'SD', href: '/country/SD' })
  await settle()
  assert.deepEqual(
    [...body.querySelectorAll('.country-preview-metric')].map((row) => [...row.children].map((c) => c.textContent)),
    [['Fertility rate', '4.3', '2024', '15th highest of 168']],
  )
})
