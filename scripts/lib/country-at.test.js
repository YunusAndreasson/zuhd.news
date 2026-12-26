// Which country a point stands in (`scripts/build/country-at.js`): the boxes it
// asks first must never answer for the shape.

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { geoContains } from 'd3-geo'
import { feature } from 'topojson-client'
import { countryFinder, placeFinders, storyCountries } from '../build/country-at.js'

const topo = JSON.parse(readFileSync(new URL('../../shared/data/countries-110m.json', import.meta.url), 'utf8'))
const { features } = /** @type {any} */ (feature(topo, topo.objects.countries))

test('it answers as the whole walk does, over the globe', () => {
  const at = countryFinder(features)
  const slow = (lng, lat) => features.find((f) => geoContains(f, [lng, lat]))?.properties.name
  let land = 0
  for (let lat = -80; lat <= 80; lat += 10) {
    for (let lng = -178; lng < 180; lng += 11) {
      const name = at(lng, lat)?.properties.name
      assert.equal(name, slow(lng, lat), `${lng},${lat}`)
      if (name) land++
    }
  }
  assert.ok(land > 100, `${land} points on land`)
})

test('the sea is no country, and a point is asked about once', () => {
  let walks = 0
  const [chad] = features.filter((f) => f.properties.name === 'Chad')
  const counted = { ...chad, geometry: { ...chad.geometry } }
  const at = countryFinder([counted, { type: 'Feature', properties: {}, get geometry() { walks++; return null } }])
  assert.equal(at(-30, 0), null)
  assert.equal(at(18, 15), counted)
  assert.equal(at(18, 15), counted)
  assert.equal(walks, 1, 'a feature with no shape is dropped once, when the finder is made')
})

test('a dateline is asked of both outlines', () => {
  const { nameAt } = placeFinders()
  assert.equal(nameAt(31.5, 34.47), 'Palestine', 'Gaza, too small for 1:110m')
  assert.equal(nameAt(33.89, 35.5), 'Lebanon', 'Beirut, at sea at 1:50m')
  assert.equal(nameAt(0, -30), undefined)
})

test('a story opens on the country it happened in, then the ones it names', () => {
  assert.deepEqual(storyCountries(['IL'], 'PS'), ['PS', 'IL'], 'Gaza is never tagged as a country')
  assert.deepEqual(storyCountries(['US', 'IR'], 'IR'), ['IR', 'US'])
  assert.deepEqual(storyCountries([], 'US'), ['US'])
  assert.deepEqual(storyCountries(['SD'], null), ['SD'], 'a dateline at sea')
  assert.deepEqual(storyCountries([], null), [])
  assert.deepEqual(storyCountries(['US', 'CN', 'JP', 'KR'], 'TW'), ['TW', 'US', 'CN'])
})

test('Brussels and Geneva are where the EU and the UN sit', () => {
  assert.deepEqual(storyCountries(['UA', 'HU'], 'BE'), ['UA', 'HU'])
  assert.deepEqual(storyCountries(['UA', 'BE'], 'BE'), ['BE', 'UA'])
  assert.deepEqual(storyCountries([], 'CH'), ['CH'])
})
