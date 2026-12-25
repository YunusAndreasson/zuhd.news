// Which country a point stands in.
//
// The country pages and the article's globe each asked this with a copy of
// their own, and both walked every coordinate of every country per question.

import { geoContains } from 'd3-geo'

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
