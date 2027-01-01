// Which countries a country touches, read from the borders of the map itself.
import { geoCentroid, geoDistance } from 'd3-geo'
import { neighbors } from 'topojson-client'
import fine from '../../../shared/data/countries-50m.json'
import { readCountries, type World } from './geo'
import { region } from './regions'
import { pages, peopleIn } from './world'

const shapes = readCountries(fine)
const touching = neighbors((fine as unknown as World).objects.countries.geometries)
const centres = shapes
  .filter((c) => c.cc && pages.includes(c.cc))
  .map((c) => ({ cc: c.cc!, at: geoCentroid(c.shape) }))

/** Those with a land border, or the nearest four where there is none. Its own region and the largest come first. */
export const neighbours = (cc: string) => {
  const beside = new Set(shapes.flatMap((s, i) => (s.cc === cc ? touching[i].map((n) => shapes[n].cc) : [])))
  const land = pages.filter((p) => p !== cc && beside.has(p))
  if (land.length) {
    const own = (c: string) => Number(region(c) === region(cc))
    return { land: true, list: land.sort((a, b) => own(b) - own(a) || peopleIn(b) - peopleIn(a)) }
  }
  const here = centres.find((c) => c.cc === cc)?.at
  const away = (at: [number, number]) => geoDistance(here!, at)
  const near = here ? centres.filter((c) => c.cc !== cc).sort((a, b) => away(a.at) - away(b.at)) : []
  return { land: false, list: near.slice(0, 4).map((c) => c.cc) }
}
