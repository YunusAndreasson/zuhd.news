import { geoBounds, geoContains, geoEqualEarth, geoPath } from 'd3-geo'
import { feature } from 'topojson-client'
import type { GeometryCollection, Topology } from 'topojson-specification'
import { codeFromTopojsonName } from '../../../shared/countries/iso'
import fine from '../../../shared/data/countries-50m.json'
import coarse from '../../../shared/data/countries-110m.json'

export type World = Topology<{ countries: GeometryCollection<{ name: string }> }>
export const readCountries = (data: unknown) => {
  const world = data as World
  return feature(world, world.objects.countries).features.map((f) => ({
    shape: f,
    name: f.properties.name,
    cc: codeFromTopojsonName(f.properties.name),
    bounds: geoBounds(f),
  }))
}
const land = readCountries(fine)
const world = readCountries(coarse)

const inside = ([[w, s], [e, n]]: ReturnType<typeof geoBounds>, lng: number, lat: number) =>
  lat >= s && lat <= n && (w <= e ? lng >= w && lng <= e : lng >= w || lng <= e)
const seen = new Map<string, string | undefined>()
/** The country a point is in, or the one a few kilometres away: a port's dateline often falls in the water. */
export const countryAt = (lng: number, lat: number) => {
  const key = lng + ',' + lat
  if (seen.has(key)) return seen.get(key)
  const at = (x: number, y: number) =>
    land.find((c) => c.cc && inside(c.bounds, x, y) && geoContains(c.shape, [x, y]))?.cc
  let cc = at(lng, lat)
  for (const r of [0.15, 0.4])
    for (const [dx, dy] of [
      [r, 0],
      [-r, 0],
      [0, r],
      [0, -r],
      [r, r],
      [-r, r],
      [r, -r],
      [-r, -r],
    ])
      cc ??= at(lng + dx, lat + dy)
  seen.set(key, cc)
  return cc
}

export const worldMap = (width: number, height: number) => {
  const projection = geoEqualEarth().fitExtent(
    [
      [4, 4],
      [width - 4, height - 4],
    ],
    { type: 'Sphere' },
  )
  const path = geoPath(projection).digits(1)
  const shapes = world.map(({ cc, name, shape }) => ({ cc, name, d: path(shape) ?? '' }))
  return {
    ball: path({ type: 'Sphere' })!,
    shapes,
    point: (lng: number, lat: number) => projection([lng, lat]) ?? [-99, -99],
  }
}
