// The basemap's vector tiles (`scripts/build/basemap-tiles.js`), the countries
// and the sea floor, against what the map asks of them
// (`public/islands/_map/style.ts`).
//
// Nothing in a browser reports a tile set that is not there: MapLibre reads a
// missing tile as empty, a wrong `source-layer` as no features and a missing
// `iso2` as a country that never takes the metric's tone. Each is an ocean
// where land should be, with no error.

import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { featureFilter } from '@maplibre/maplibre-gl-style-spec'
import { basemapVersion, buildMapSources, drawnCountryCodes, writeBasemap } from '../build/basemap.js'
import { buildCountryMetrics } from '../build/country-metrics.js'
import {
  COUNTRY_TILE_LAYER,
  COUNTRY_TILE_MAX_ZOOM,
  DEPTH_TILE_LAYER,
  COAST_TILE_LAYER,
  LAKE_TILE_LAYER,
  RIVER_TILE_LAYER,
  writeBasemapTiles,
} from '../build/basemap-tiles.js'
import { bundleIsland, scratchDir } from './island-bundle.js'

const ROOT = new URL('../..', import.meta.url).pathname
const dir = scratchDir('basemap-tiles')
const out = join(dir, 'tiles')
const { countriesUltra, coast, depth, lakes, rivers } = await buildMapSources(ROOT)
const written = writeBasemapTiles({ countries: countriesUltra, depth, coast, lakes, rivers }, out)
// The countries alone, which leave the open sea with nothing to draw.
const landOnly = join(dir, 'land-only')
writeBasemapTiles({ countries: countriesUltra }, landOnly)
const style = await import(await bundleIsland(dir, 'public/islands/_map/style.ts', 'style.mjs'))

/** The Web Mercator tile holding a point. */
const tileAt = (z, lng, lat) => {
  const r = (lat * Math.PI) / 180
  return [
    Math.floor(((lng + 180) / 360) * 2 ** z),
    Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z),
  ]
}
const read = (z, x, y, root = out) => readFileSync(join(root, String(z), String(x), `${y}.pbf`))
const layerOf = (buf, name = COUNTRY_TILE_LAYER) => new VectorTile(new PbfReader(buf)).layers[name]

test('a tile-generator dependency update changes the basemap cache key', () => {
  const root = scratchDir('basemap-version')
  const lock = join(root, 'package-lock.json')
  const setGenerator = (version) => writeFileSync(lock, JSON.stringify({
    packages: { 'node_modules/@maplibre/geojson-vt': { version } },
  }))
  setGenerator('6.3.1')
  const before = basemapVersion(root)
  setGenerator('7.0.1')
  assert.notEqual(basemapVersion(root), before)
})

test('every tile up to the top zoom is written, an empty one as an empty file', () => {
  let expected = 0
  for (let z = 0; z <= COUNTRY_TILE_MAX_ZOOM; z++) {
    for (let x = 0; x < 2 ** z; x++) {
      for (let y = 0; y < 2 ** z; y++) {
        expected++
        assert.ok(existsSync(join(out, String(z), String(x), `${y}.pbf`)), `${z}/${x}/${y} is missing`)
      }
    }
  }
  assert.equal(written.files, expected)
  // The South Pacific at 140°W 45°S: with no sea floor, nothing to draw and
  // still a file; with it, the deep sea and no land.
  const [x, y] = tileAt(COUNTRY_TILE_MAX_ZOOM, -140, -45)
  assert.equal(read(COUNTRY_TILE_MAX_ZOOM, x, y, landOnly).length, 0)
  const tile = read(COUNTRY_TILE_MAX_ZOOM, x, y)
  assert.equal(layerOf(tile), undefined, 'land in the South Pacific')
  assert.ok(layerOf(tile, DEPTH_TILE_LAYER)?.length, 'the open sea has no depth')
})

test('the sea floor nests, from the shelf edge down to the trenches', () => {
  const layer = layerOf(read(0, 0, 0), DEPTH_TILE_LAYER)
  const bands = new Set(Array.from({ length: layer.length }, (_, i) => layer.feature(i).properties.d))
  assert.deepEqual([...bands].map(Number).sort((a, b) => a - b), [200, 2000, 4000, 6000])
  // The Mariana Trench, at 11.35°N 142.2°E, is under 6000 m by the top zoom.
  const [x, y] = tileAt(COUNTRY_TILE_MAX_ZOOM, 142.2, 11.35)
  const deep = layerOf(read(COUNTRY_TILE_MAX_ZOOM, x, y), DEPTH_TILE_LAYER)
  const there = new Set(Array.from({ length: deep.length }, (_, i) => deep.feature(i).properties.d))
  assert.ok(there.has(6000), `the Mariana Trench's tile holds ${[...there]}`)
})

test('the style asks for the tiles the build writes', () => {
  const src = style.buildStyle('v1').sources.countries
  assert.equal(src.type, 'vector')
  assert.equal(src.maxzoom, COUNTRY_TILE_MAX_ZOOM)
  assert.equal(src.promoteId, 'iso2')
  assert.match(src.tiles[0], /^\/basemap\/tiles\/\{z\}\/\{x\}\/\{y\}\.pbf\?v=v1$/)
  assert.equal(style.COUNTRY_TILES.maxzoom, COUNTRY_TILE_MAX_ZOOM)
  assert.equal(style.COUNTRY_TILES.layer, COUNTRY_TILE_LAYER)
  assert.equal(style.COUNTRY_TILES.depthLayer, DEPTH_TILE_LAYER)
  assert.equal(style.COUNTRY_TILES.coastLayer, COAST_TILE_LAYER)
  for (const layer of style.buildStyle().layers) {
    if (layer.source !== 'countries') continue
    const want = { depth: DEPTH_TILE_LAYER, 'pole-coast': COAST_TILE_LAYER, lakes: LAKE_TILE_LAYER, rivers: RIVER_TILE_LAYER }[layer.id] ?? COUNTRY_TILE_LAYER
    assert.equal(layer['source-layer'], want, layer.id)
  }
})

test('the world tile carries every country the coastline has, keyed by iso2', () => {
  const layer = layerOf(read(0, 0, 0))
  assert.ok(layer, `the world tile has no '${COUNTRY_TILE_LAYER}' layer`)
  const codes = new Set()
  for (let i = 0; i < layer.length; i++) {
    const iso2 = layer.feature(i).properties.iso2
    if (iso2) codes.add(iso2)
  }
  const expected = new Set(countriesUltra.features.map((f) => f.properties?.iso2).filter(Boolean))
  assert.deepEqual([...expected].filter((c) => !codes.has(c)), [], 'missing from the world tile')
})

test('Antarctica is a polygon in `countries` and its coast a line in `coast`', () => {
  // Past 85°S the globe stretches a tile's edge to the pole: stroked as a
  // polygon, the closure along the pole drew a ring there, and a line in
  // `countries` was triangulated by `land` into the Weddell Sea.
  const types = (name) => {
    const layer = layerOf(read(0, 0, 0), name)
    const seen = new Set()
    for (let i = 0; i < (layer?.length ?? 0); i++) {
      const f = layer.feature(i)
      if (name === COAST_TILE_LAYER || f.properties.pole) seen.add(f.type)
    }
    return [...seen]
  }
  assert.deepEqual(types(COUNTRY_TILE_LAYER), [3], 'Antarctica is not a pole-marked polygon')
  assert.deepEqual(types(COAST_TILE_LAYER), [2], 'the coast layer is not lines')
})

/** Every feature of one tile layer at one zoom, as the properties the style reads. */
const tagsAt = (z, name) => {
  const all = []
  for (let x = 0; x < 2 ** z; x++) {
    for (let y = 0; y < 2 ** z; y++) {
      const buf = read(z, x, y)
      const layer = buf.length ? layerOf(buf, name) : undefined
      for (let i = 0; i < (layer?.length ?? 0); i++) all.push(layer.feature(i).properties)
    }
  }
  return all
}

test('a tile holds every lake and river the style draws at its zoom, and no other', () => {
  for (const { id, source, key } of [{ id: 'lakes', source: lakes, key: 'area' }, { id: 'rivers', source: rivers, key: 'r' }]) {
    const { filter } = featureFilter(style.buildStyle().layers.find((l) => l.id === id).filter, `${id}.filter`)
    for (let z = 0; z < COUNTRY_TILE_MAX_ZOOM; z++) {
      const drawn = new Set(
        source.features.filter((f) => filter({ zoom: z }, { type: 'Polygon', properties: f.properties })).map((f) => f.properties[key]),
      )
      const held = new Set(tagsAt(z, id).map((p) => p[key]))
      assert.deepEqual([...held].filter((v) => !drawn.has(v)), [], `${id} at z${z}: carried and never drawn`)
      // The world tiles drop what is under a pixel there, so only the top
      // zoom, which the deepest view is drawn from, owes every one of them.
    }
    const top = new Set(tagsAt(COUNTRY_TILE_MAX_ZOOM, id).map((p) => p[key]))
    assert.deepEqual(source.features.filter((f) => !top.has(f.properties[key])), [], `${id} missing at the top zoom`)
  }
})

test('the world view gets the lakes and rivers that are geography, not every pond', () => {
  // The first gate admitted 110 lakes, dozens of them Canadian reservoirs under
  // a pixel across, which speckled the Shield; ungated, the rivers are a net of
  // hairlines over every continent.
  const big = new Set(tagsAt(2, LAKE_TILE_LAYER).map((p) => p.area))
  assert.ok(big.size >= 12 && big.size <= 30, `${big.size} lakes at world zoom, expected the ~20 that are geography`)
  const first = rivers.features.filter((f) => f.properties.r <= 1)
  assert.ok(first.length >= 15 && first.length <= 40, `${first.length} rivers at world zoom, expected the ~27 ranked first`)
  // Lake Victoria (1°S 33°E) and the Nile at Luxor (25.7°N 32.6°E), by where they are.
  const has = (z, lng, lat, name) => layerOf(read(z, ...tileAt(z, lng, lat)), name)?.length > 0
  assert.ok(has(2, 33, -1, LAKE_TILE_LAYER), 'the world view lost Lake Victoria')
  assert.ok(has(3, 32.6, 25.7, RIVER_TILE_LAYER), 'the world view lost the Nile')
  for (const f of [...lakes.features, ...rivers.features]) assert.ok(f.geometry?.coordinates?.length, 'a water feature has no geometry')
})

test('a small state is drawn by the top zoom', () => {
  // Bahrain, at about 26°N 50.5°E.
  const z = COUNTRY_TILE_MAX_ZOOM
  const [x, y] = tileAt(z, 50.5, 26)
  const layer = layerOf(read(z, x, y))
  const codes = new Set(Array.from({ length: layer?.length ?? 0 }, (_, i) => layer.feature(i).properties.iso2))
  assert.ok(codes.has('BH'), `Bahrain is not in ${z}/${x}/${y}`)
})

test('a metric counts the countries the map can shade, out of the ones it draws', async () => {
  const layer = layerOf(read(0, 0, 0))
  const drawn = await drawnCountryCodes(ROOT)
  const onMap = new Set()
  for (let i = 0; i < layer.length; i++) if (layer.feature(i).properties.iso2) onMap.add(layer.feature(i).properties.iso2)
  assert.deepEqual([...drawn].sort(), [...onMap].sort())

  const distDir = mkdtempSync(join(tmpdir(), 'metrics-'))
  await buildCountryMetrics({ distDir, drawn })
  const population = JSON.parse(readFileSync(join(distDir, 'api', 'metric', 'population.json'), 'utf8'))
  assert.equal(population.drawn, onMap.size)
  assert.equal(population.shaded, Object.keys(population.values).filter((c) => onMap.has(c)).length)
  rmSync(distDir, { recursive: true })
})

test('a basemap made once is copied until something it is made of changes', async () => {
  const at = mkdtempSync(join(tmpdir(), 'basemap-'))
  const cacheDir = join(at, 'cache')
  mkdirSync(join(cacheDir, 'v1'), { recursive: true })
  writeFileSync(join(cacheDir, 'v1', 'names.geojson'), 'kept')
  await writeBasemap({ root: ROOT, version: 'v1', outDir: join(at, 'out'), cacheDir })
  assert.equal(readFileSync(join(at, 'out', 'names.geojson'), 'utf8'), 'kept')
  rmSync(at, { recursive: true })
})
