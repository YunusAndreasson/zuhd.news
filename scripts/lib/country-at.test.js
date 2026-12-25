// Which country a point stands in (`scripts/build/country-at.js`): the boxes it
// asks first must never answer for the shape.

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { geoContains } from 'd3-geo'
import { feature } from 'topojson-client'
import { countryFinder } from '../build/country-at.js'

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
