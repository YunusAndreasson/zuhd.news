// Which country a point stands in.
//
// The country pages and the article's globe each asked this with a copy of
// their own, and both walked every coordinate of every country per question.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { geoContains } from 'd3-geo'
import { feature } from 'topojson-client'
import { ROOT } from '../lib/paths.js'

const boxOf = (coordinates) => {
  /** @type {[number, number, number, number]} */
  const box = [Infinity, Infinity, -Infinity, -Infinity]
  const walk = (c) => {
    if (typeof c[0] !== 'number') return c.forEach(walk)
    box[0] = Math.min(box[0], c[0])
    box[1] = Math.min(box[1], c[1])
    box[2] = Math.max(box[2], c[0])
    box[3] = Math.max(box[3], c[1])
  }
  walk(coordinates)
  return box
}

const holds = ([x0, y0, x1, y1], lng, lat, pad = 0) =>
  lng >= x0 - pad && lng <= x1 + pad && lat >= y0 - pad && lat <= y1 + pad

/** `geoContains` joins two corners by a great circle, which leaves their box. */
const BULGE = 3

/**
 * @param {any[]} features countries, asked in this order
 * @returns {(lng: number, lat: number) => any} the feature the point is in, or null
 */
export function countryFinder(features) {
  const countries = features
    .filter((f) => f.geometry)
    .map((feature) => {
      const { type, coordinates } = feature.geometry
      return {
        feature,
        box: boxOf(coordinates),
        polygons: (type === 'Polygon' ? [coordinates] : coordinates).map((rings) => ({
          polygon: { type: 'Polygon', coordinates: rings },
          box: boxOf(rings),
        })),
      }
    })
  const find = (lng, lat) =>
    countries.find(
      (c) =>
        holds(c.box, lng, lat) &&
        c.polygons.some((p) => holds(p.box, lng, lat, BULGE) && geoContains(p.polygon, [lng, lat])),
    )?.feature ?? null
  // Datelines repeat: a fortnight's 870 stories stand at 390 points.
  const asked = new Map()
  return (lng, lat) => {
    const key = `${lng},${lat}`
    if (!asked.has(key)) asked.set(key, find(lng, lat))
    return asked.get(key)
  }
}

let outlines = null
/**
 * The two outlines a dateline is asked of, read once a build.
 *
 * 1:50m first: at 1:110m Gaza is too small to be a polygon, Geneva is in France
 * and Singapore in Malaysia. 1:110m after it, because 1:50m's coast leaves
 * Beirut and fourteen US datelines at sea.
 */
export const placeFinders = () => {
  if (outlines) return outlines
  const finder = (/** @type {string} */ scale) => {
    const topo = JSON.parse(readFileSync(join(ROOT, 'shared', 'data', `countries-${scale}.json`), 'utf8'))
    return countryFinder(/** @type {any} */ (feature(topo, topo.objects.countries)).features)
  }
  const at50 = finder('50m')
  const at110 = finder('110m')
  outlines = {
    at50,
    /** @returns {string | undefined} the name the outlines give the country */
    nameAt: (/** @type {number} */ lat, /** @type {number} */ lng) =>
      at50(lng, lat)?.properties?.name ?? at110(lng, lat)?.properties?.name,
  }
  return outlines
}

/** Where the EU and the UN sit: a dateline here is an institution's and not the country's. */
const SEATS = new Set(['BE', 'CH'])

/**
 * The countries a story is about, the one to show first in front.
 *
 * The country it happened in leads, named or not: the prose tags the others
 * and says `Gaza`, `Ningbo` or `Taganrog` for its own, so the tags alone gave
 * a cold night in Gaza Israel's figures. The countries it names follow, in its
 * order. A dateline in Brussels or Geneva leads only a story that names the
 * country, or names none.
 *
 * @param {string[]} named ISO2 codes, in the order the prose tags them
 * @param {string | null | undefined} home the country its dateline is in
 * @param {number} [max]
 */
export const storyCountries = (named, home, max = 3) => {
  const leads = home && (!SEATS.has(home) || !named.length || named.includes(home)) ? [home] : []
  return [...new Set([...leads, ...named])].slice(0, max)
}
