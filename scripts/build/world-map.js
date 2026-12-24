// The flat world: where a subject has been reported from, where a day's
// stories stood, and which countries the news has not been to.
//
// A globe answers "where is this" and shows half of what there is
// (`locator.js`). These pages ask "where has this been", so the whole world is
// on the sheet at once and at its own size: Equal Earth, which keeps areas, so
// that a hundred stories from the Gulf and none from the Sahel are not drawn on
// a map where Greenland is as large as Africa. Antarctica is left off; nothing
// has been datelined there.
//
// The land is one file (`/world.svg`), used as a mask so it takes the page's
// own ink in either scheme, and cached: a thousand pages draw it.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { geoArea, geoEqualEarth, geoPath } from 'd3-geo'
import { feature } from 'topojson-client'
import { ROOT } from '../lib/paths.js'

export const WORLD_W = 1000
export const WORLD_H = 444

/** Fitted by hand to the box above: 83.6°N to 56°S, the date line at both edges. */
const projection = geoEqualEarth().scale(187).translate([500, 248]).precision(0.4)

/**
 * A place on the sheet, in its viewBox units.
 *
 * @param {number} lng
 * @param {number} lat
 * @returns {[number, number]}
 */
export const place = (lng, lat) => {
  const p = projection([lng, lat]) ?? [0, 0]
  return [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]
}

/** A vertex nearer the last one kept than this is dropped, degrees. */
const TOLERANCE = 0.55

/**
 * The 1:110m atlas, thinned arc by arc rather than outline by outline: two
 * countries share the arc between them, so their borders stay one line.
 */
const atlas = (() => {
  let loaded = null
  return () => {
    if (loaded) return loaded
    const topo = JSON.parse(readFileSync(join(ROOT, 'shared', 'data', 'countries-110m.json'), 'utf8'))
    const { scale, translate } = topo.transform
    const arcs = topo.arcs.map((arc) => {
      let [x, y] = [0, 0]
      const points = arc.map(([dx, dy]) => {
        x += dx
        y += dy
        return [x * scale[0] + translate[0], y * scale[1] + translate[1]]
      })
      const kept = [points[0]]
      for (const p of points.slice(1, -1)) {
        const q = kept[kept.length - 1]
        if (Math.hypot((p[0] - q[0]) * Math.cos((p[1] * Math.PI) / 180), p[1] - q[1]) >= TOLERANCE) kept.push(p)
      }
      return [...kept, points[points.length - 1]]
    })
    loaded = { whole: topo, thin: { type: 'Topology', objects: topo.objects, arcs } }
    return loaded
  }
})()

const path = geoPath(projection)

/** Its polygons, one geometry each. */
const polygons = (geometry) =>
  geometry.type === 'Polygon'
    ? [{ type: 'Polygon', coordinates: geometry.coordinates }]
    : geometry.type === 'MultiPolygon'
      ? geometry.coordinates.map((coordinates) => ({ type: 'Polygon', coordinates }))
      : geometry.geometries.flatMap(polygons)

/**
 * A geometry's path, each polygon thinned or, where thinning was too much for
 * it, not. A small country is all short arcs: cut to their ends its outline
 * folds over itself, and on a sphere an outline drawn backwards is everything
 * but the country.
 */
const drawn = (thin, whole) => {
  const full = polygons(whole)
  return polygons(thin)
    .map((p, i) => {
      const outer = new Set(p.coordinates[0].map(String))
      return outer.size < 4 || geoArea(/** @type {any} */ (p)) > 2 * Math.PI ? full[i] : p
    })
    .filter((p) => p.coordinates[0].some(([, lat]) => lat > -60))
    .map((p) => path(/** @type {any} */ (p)) ?? '')
    .join('')
    .replace(/-?\d+(?:\.\d+)?/g, (n) => String(Math.round(Number(n) * 2) / 2))
    // An islet at this scale is bytes and no ink.
    .replace(/M[^MZ]*Z/g, (ring) => (new Set(ring.slice(1, -1).split('L')).size < 3 ? '' : ring))
}

/** The land as a standalone SVG, for the mask. */
export function worldSvg() {
  const { thin, whole } = atlas()
  const land = (topo) => /** @type {any} */ ({
    type: 'GeometryCollection',
    geometries: /** @type {any} */ (feature(topo, topo.objects.land)).features.map((f) => f.geometry),
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WORLD_W} ${WORLD_H}"><path d="${drawn(land(thin), land(whole))}"/></svg>`
}

/**
 * Every country's outline, for a map that shades each one.
 *
 * @returns {{ name: string, d: string }[]} `name` as the atlas has it
 */
export function countryShapes() {
  const { thin, whole } = atlas()
  const full = /** @type {any} */ (feature(whole, whole.objects.countries)).features
  return /** @type {any} */ (feature(thin, thin.objects.countries)).features
    .map((f, i) => ({ name: String(f.properties?.name ?? ''), d: drawn(f.geometry, full[i].geometry) }))
    .filter((c) => c.d)
}

/**
 * Stories gathered by where they stood, most first.
 *
 * @param {import('../lib/archive.js').ArchiveStory[]} stories
 * @param {(location: string) => string | null | undefined} displayLocation
 * @returns {{ x: number, y: number, n: number, name: string }[]}
 */
export function placesOf(stories, displayLocation) {
  /** @type {Map<string, { x: number, y: number, n: number, names: Map<string, number> }>} */
  const at = new Map()
  for (const s of stories) {
    if (s.lat == null || s.lng == null) continue
    const [x, y] = place(s.lng, s.lat)
    // To the nearest three units: a city's stories are filed at two or three
    // coordinates a few kilometres apart, and are one mark.
    const key = `${Math.round(x / 3)},${Math.round(y / 3)}`
    if (!at.has(key)) at.set(key, { x, y, n: 0, names: new Map() })
    const p = at.get(key)
    p.n++
    const name = displayLocation(s.location) || s.location
    if (name) p.names.set(name, (p.names.get(name) ?? 0) + 1)
  }
  return [...at.values()]
    .map(({ x, y, n, names }) => ({ x, y, n, name: [...names].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '' }))
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))
}

/** A mark's radius: its area is its count, from a dot that can be seen. */
const radius = (n) => Math.round(Math.min(32, 4 + 2.6 * Math.sqrt(n - 1)) * 10) / 10

/**
 * The sheet with its marks. Drawn largest first, so a small one beside a
 * capital is on top of it.
 *
 * Its words are in the list beside it, so the drawing is hidden from a reader
 * who cannot see it, rather than read out as forty place names.
 *
 * @param {{ x: number, y: number, n: number, name: string }[]} places
 */
export function worldMapHtml(places) {
  if (!places.length) return ''
  const marks = places
    .map((p) => `<circle cx="${p.x}" cy="${p.y}" r="${radius(p.n)}"><title>${p.name.replace(/[<&]/g, '')}: ${p.n}</title></circle>`)
    .join('')
  return `<div class="world" aria-hidden="true"><svg viewBox="0 0 ${WORLD_W} ${WORLD_H}">${marks}</svg></div>`
}
