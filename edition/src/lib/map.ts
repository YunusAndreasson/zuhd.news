import { geoArea, geoBounds, geoContains, geoDistance, geoMercator, geoMercatorRaw, geoPath } from 'd3-geo'
import type { FeatureCollection, Geometry, Point, LineString } from 'geojson'
import { feature, mesh } from 'topojson-client'
import type { GeometryCollection, Topology } from 'topojson-specification'
import borders from '../../../shared/data/countries-10m.json'
import lakeData from '../../../shared/data/lakes-50m.json'
import riverData from '../../../shared/data/rivers-50m.json'
import placeData from '../../../shared/data/places-50m.geojson?raw'
import seas from '../../../shared/data/seas-50m.json'
import { conflict } from './context'
import { countryAt, readCountries, type World } from './geo'
import { ranked, story, type Event, type Story } from './edition'
import { measure, straits } from './measures'
import { country, facts } from './regions'

// The map beside a story: real terrain, framed around every place the text
// names, so it shows how those places lie to one another.
const world = borders as unknown as World
// A ring wound the wrong way covers the globe but for the country it means, so those are left out.
const lands = readCountries(world).filter(({ shape }) => geoArea(shape) < 6)
const nations = new Set(lands.map((l) => l.name))
// The file draws who holds the ground. Crimea is Ukraine's in law, by the UN General Assembly's
// resolution 68/262, so it is drawn there; the caption of a map that shows it says who holds it.
const holds = (ring: Line) => geoContains({ type: 'Polygon', coordinates: [ring] }, [34.2, 45.3])
const [russia, ukraine] = ['RU', 'UA'].map((cc) => lands.find((l) => l.cc === cc)?.shape.geometry)
if (russia?.type === 'MultiPolygon' && ukraine?.type === 'MultiPolygon') {
  const i = russia.coordinates.findIndex((p) => holds(p[0]))
  if (
    i >= 0 &&
    russia.coordinates[i].length &&
    geoArea({ type: 'Polygon', coordinates: russia.coordinates[i] }) < 0.002
  )
    ukraine.coordinates.push(...russia.coordinates.splice(i, 1))
}
// Drawing the world for every map takes a second each, so each piece keeps its own box and
// a map draws only the pieces near its frame.
type Box = [number, number, number, number]
type Line = LineString['coordinates']
const boxOf = (points: Line): Box => {
  const box: Box = [180, 90, -180, -90]
  for (const [x, y] of points) {
    if (x < box[0]) box[0] = x
    if (y < box[1]) box[1] = y
    if (x > box[2]) box[2] = x
    if (y > box[3]) box[3] = y
  }
  return box
}
const linesOf = (g: Geometry | null): Line[] =>
  g?.type === 'MultiLineString'
    ? g.coordinates
    : g?.type === 'LineString'
      ? [g.coordinates]
      : g?.type === 'GeometryCollection'
        ? g.geometries.flatMap(linesOf)
        : []
const partsOf = (g: Geometry | null): Line[][] =>
  g?.type === 'MultiPolygon' ? g.coordinates : g?.type === 'Polygon' ? [g.coordinates] : []
const boxed = (lines: Line[]) => lines.map((line) => ({ line, box: boxOf(line) }))
const pieces = lands.map((l) => partsOf(l.shape.geometry).map((part) => ({ part, box: boxOf(part[0]) })))
const edges = boxed(linesOf(mesh(world, world.objects.countries, (a, b) => a !== b)))
const whole = (data: unknown) => {
  const t = data as Topology
  return feature(t, Object.values(t.objects)[0] as GeometryCollection)
}
const lakes = whole(lakeData)
  .features.flatMap((f) => partsOf(f.geometry))
  .map((part) => ({ part, box: boxOf(part[0]) }))
const rivers = boxed(whole(riverData).features.flatMap((f) => linesOf(f.geometry)))

interface Place {
  name: string
  lng: number
  lat: number
  size: number
}
const places: FeatureCollection<Point, { n: string; p: number }> = JSON.parse(placeData)
const cities: Place[] = places.features
  .map((f) => ({
    name: f.properties.n,
    size: f.properties.p,
    lng: f.geometry.coordinates[0],
    lat: f.geometry.coordinates[1],
  }))
  .sort((a, b) => b.size - a.size)
// Places news speaks of that are not cities.
const known: [string, number, number][] = [
  ['Donbas', 38.2, 48.3],
  ['Crimea', 34.2, 45.2],
  ['Kursk', 36.19, 51.73],
  ['Gaza', 34.4, 31.42],
  ['West Bank', 35.25, 32],
  ['Golan', 35.8, 33],
  ['Balochistan', 65.5, 28.2],
  ['Khyber Pakhtunkhwa', 71.3, 34.6],
  ['Kashmir', 75.5, 34],
  ['Darfur', 24.5, 13.5],
  ['Tigray', 38.8, 13.9],
  ['Kivu', 28.8, -2.5],
  ['Xinjiang', 85, 42],
  ['Tibet', 88.5, 31.5],
  ['Rakhine', 93.6, 20.1],
  ['Jizan', 42.56, 16.89],
  ['Abha', 42.5, 18.22],
  ['Jeddah', 39.19, 21.49],
  ['Falklands', -59.3, -51.8],
  ['Greenland', -42, 70],
  ['Kaliningrad', 20.5, 54.71],
  ['Kherson', 32.62, 46.64],
  ['Idlib', 36.63, 35.93],
]
const rad = Math.PI / 180
type Location = Pick<Place, 'lng' | 'lat'>
const apart = (a: Location, b: Location) => geoDistance([a.lng, a.lat], [b.lng, b.lat]) * 6371
const candidates = cities.filter((c) => c.size > 60000 && c.name.length > 3 && !nations.has(c.name))
const says = (text: string, name: string) =>
  text.includes(name) && new RegExp(`(^|[^\\p{L}-])${RegExp.escape(name)}(?![\\p{L}-])`, 'u').test(text)

/** Places the story names, near enough to share a map with its dateline. */
const placesByStory = new WeakMap<Story, Place[]>()
const named = (s: Story) =>
  placesByStory.getOrInsertComputed(s, () => {
    const here = { name: s.location ?? country(s.cc!), lng: s.lng!, lat: s.lat!, size: 0 }
    const found = [here]
    const text = s.body.join(' ')
    const add = (p: Place) => {
      if (
        found.length < 6 &&
        says(text, p.name) &&
        !found.some((f) => f.name === p.name || apart(f, p) < 45) &&
        apart(p, here) < 3600
      )
        found.push(p)
    }
    for (const [name, lng, lat] of known) add({ name, lng, lat, size: 0 })
    for (const c of straits)
      add({
        name: c.name.replace(/^Strait of | (Strait|Canal)$/g, ''),
        lng: c.lng,
        lat: c.lat,
        size: 0,
      })
    for (const c of candidates) {
      if (found.length === 6) break
      add(c)
    }
    return found
  })
const fighting = /\b(strikes?|missiles?|attack|killed|drones?|war|shell|truce|ceasefire|militants?|violen)/i

/** A dateline in a real place that a map says something about. A capital standing for its government is not one. */
export const mapped = (s: Story) => {
  if (s.lat == null || s.lng == null || !s.cc || s.desk === 'tech') return false
  const vague = s.location === country(s.cc) || nations.has(s.location ?? '')
  const seat = same(s.location ?? '', facts(s.cc)?.capital)
  if (s.desk === 'science') return !vague && !cities.some((c) => apart(c, { lng: s.lng!, lat: s.lat! }) < 40)
  return (!vague && !seat) || named(s).length > 1
}

/** The story that leads is shown where it happened even so, when it has nothing else to show. */
export const placed = (s: Story) => mapped(s) || (s === ranked[0] && s.lat != null && s.lng != null && !!s.cc)

interface Label {
  name: string
  x: number
  y: number
  size: number
  anchor: 'start' | 'end' | 'middle'
  kind: 'here' | 'named' | 'city' | 'land' | 'sea'
}
/** `small` is for a card: the same view, with larger names and only the ones the story needs. */
interface View {
  cc: string
  points: Place[]
  /** Mark where people were lately killed in fighting. */
  deaths: boolean
  /** Fit this box and not just the points. */
  box?: Box
  /** How much of the top and of the bottom the page crops, where no name may stand. */
  crop?: number
}
export const storyView = (s: Story): View => ({
  cc: s.cc!,
  points: named(s),
  deaths: s.desk === 'politics' && fighting.test(s.text),
})
const shipping = /\b(ships?|shipping|tankers?|strait|hormuz|canal)\b/i
/** An event: where its stories are, those of today first. */
export const eventView = (event: Event): View | null => {
  const spots: Place[] = []
  let cc = ''
  for (const s of event.now.map(story)) {
    if (s?.lat == null || s.lng == null || !s.cc) continue
    cc ||= s.cc
    for (const p of named(s))
      if (spots.length < 9 && !spots.some((q) => q.name === p.name || apart(q, p) < 60)) spots.push(p)
  }
  const near = spots.filter((p) => apart(p, spots[0]) < 2000)
  // A matter of ships is told around its strait, both shores and the way in and out, not around the
  // capitals that speak of it.
  const water = shipping.test(event.name)
  const strait = water && straits.find((c) => spots.some((p) => apart(p, c) < 60))
  if (strait) {
    const { lng, lat } = strait
    const by = spots.filter((p) => apart(p, strait) < 700)
    return { cc, points: by, deaths: false, box: [lng - 6, lat - 2.6, lng + 5, lat + 2.4], crop: 96 }
  }
  // Where people were killed on land says nothing about ships at sea.
  return near.length ? { cc, points: near, deaths: !water, crop: 96 } : null
}
const bare = (name = '') =>
  name
    .normalize('NFD')
    .replace(/[^a-z]/gi, '')
    .toLowerCase()
/** Washington is filed as Washington, D.C. */
const city = (name: string) => bare(name.replace(/, D\.?C\.?$/, ''))
const same = (a: string, b?: string | null) => !!b && city(a) === city(b)
/** A country with its capital, framed on its largest piece of land. */
const countryViews = new Map<string, View | null>()
export const countryView = (cc: string) =>
  countryViews.getOrInsertComputed(cc, () => {
    const home = lands.find((l) => l.cc === cc)
    if (!home) return null
    const parts = partsOf(home.shape.geometry)
    const main = parts
      .map((coordinates) => ({ type: 'Polygon' as const, coordinates }))
      .reduce((a, b) => (geoArea(b) > geoArea(a) ? b : a))
    const [[w, south], [e, north]] = geoBounds(main)
    const capital = facts(cc)?.capital
    const seat = cities.find((c) => same(c.name, capital) && geoContains(home.shape, [c.lng, c.lat]))
    const box: View['box'] = [w, south, e < w ? e + 360 : e, north]
    return { cc, points: seat ? [seat] : [], deaths: true, box }
  })
const drawn = new Map<string, ReturnType<typeof draw>>()
export const frame = (view: View, width: number, height: number, small = false) => {
  const key = JSON.stringify([view, width, height, small])
  return drawn.getOrInsertComputed(key, () => draw(view, width, height, small))
}
const draw = (view: View, width: number, height: number, small: boolean) => {
  const { points, box } = view
  const home = lands.find((l) => l.cc === view.cc)
  const [lngs, lats] = [points.map((p) => p.lng), points.map((p) => p.lat)]
  const [w, e] = box ? [box[0], box[2]] : [Math.min(...lngs), Math.max(...lngs)]
  const [n, m] = box ? [Math.min(80, box[3]), box[1]] : [Math.max(...lats), Math.min(...lats)]
  // Never closer than the terrain is sharp, and closer in for a small country.
  const [[hw, hs], [he, hn]] = home?.bounds ?? [
    [0, 0],
    [20, 20],
  ]
  const least = box ? 7 : Math.min(20, Math.max(9, (he > hw ? Math.max(he - hw, hn - hs) : 20) * 1.25))
  const projection = geoMercator().rotate([-(w + e) / 2, 0])
  const merc = (lat: number) => geoMercatorRaw(0, lat * rad)[1] / rad
  const span = Math.max(
    least / Math.max(0.4, Math.cos(((n + m) / 2) * rad)),
    (e - w) * (box ? 1.12 : 1.55),
    (merc(n) - merc(m)) * (box ? 1.1 : 1.7) * (width / height),
  )
  const scale = width / (span * rad)
  const midY = (merc(n) + merc(m)) / 2
  projection
    .scale(scale)
    .translate([width / 2, height / 2 + midY * rad * scale])
    .clipExtent([
      [-4, -4],
      [width + 4, height + 4],
    ])
  const path = geoPath(projection).digits(1)
  const at = (p: Location) => projection([p.lng, p.lat])!
  const south = projection.invert!([width / 2, height + 4])![1]
  const north = projection.invert!([width / 2, -4])![1]
  const near = ({ box: [x0, y0, x1, y1] }: { box: Box }) =>
    y1 > south &&
    y0 < north &&
    [-360, 0, 360].some((t) => x1 + t > (w + e) / 2 - span / 2 - 1 && x0 + t < (w + e) / 2 + span / 2 + 1)
  const lines = (all: { line: Line; box: Box }[]) =>
    path({ type: 'MultiLineString', coordinates: all.filter(near).map((l) => l.line) }) ?? ''
  // Small cards already have borders in their WebP. Only the labels need projecting.
  const shapes = small
    ? []
    : lands
        .map((l, i) => {
          const shape = {
            type: 'MultiPolygon' as const,
            coordinates: pieces[i].filter(near).map((p) => p.part),
          }
          return shape.coordinates.length
            ? {
                shape,
                cc: l.cc,
                name: l.name,
                d: path(shape) ?? '',
                area: path.area(shape),
                mid: path.centroid(shape),
              }
            : null
        })
        .filter((l) => l !== null)
        .filter((l) => l.d && l.area > 0)

  // Labels in order of worth; one that would touch another is not drawn.
  const crop = view.crop ?? 6
  const boxes: Box[] = []
  const labels: Label[] = []
  const put = (
    name: string,
    kind: Label['kind'],
    x: number,
    y: number,
    size: number,
    dot: boolean,
    inside?: (x: number, y: number) => boolean,
  ) => {
    const long = name.length * size * 0.6
    const gap = small ? 38 : kind === 'city' ? 14 : 24
    const tries: [number, number, Label['anchor']][] = dot
      ? [
          [x + gap, y + size * 0.35, 'start'],
          [x - gap, y + size * 0.35, 'end'],
          [x, y - gap - 4, 'middle'],
          [x, y + size + gap, 'middle'],
        ]
      : [
          [x, y, 'middle'],
          [x, y - size * 2, 'middle'],
          [x, y + size * 2, 'middle'],
        ]
    for (const [tx, ty, anchor] of tries) {
      const left = anchor === 'start' ? tx : anchor === 'end' ? tx - long : tx - long / 2
      const box: Box = [left - 5, ty - size, left + long + 5, ty + 6]
      const edge = small ? 112 : 6 // A card crops the sides.
      if (box[0] < edge || box[2] > width - edge || box[1] < crop || box[3] > height - crop) continue
      if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue
      if (inside && ![left, left + long / 2, left + long].every((px) => inside(px, ty - size * 0.4))) continue
      boxes.push(box)
      labels.push({ name, kind, anchor, size, x: Math.round(tx), y: Math.round(ty) })
      return true
    }
    return false
  }
  const spots = points.slice(0, small ? 3 : 6).map((p) => ({ ...p, at: at(p) }))
  for (const p of spots) boxes.push([p.at[0] - 9, p.at[1] - 9, p.at[0] + 9, p.at[1] + 9])
  spots.forEach((p, i) =>
    put(
      p.name,
      i ? 'named' : 'here',
      p.at[0],
      p.at[1],
      Math.min(small ? 80 : i ? 46 : 54, (small ? 760 : 1120) / (p.name.length * 0.6)),
      true,
    ),
  )

  // Fighting recorded lately, when that is what the story is about, and only in the countries it is about.
  const about = new Set([view.cc, ...points.map((p) => countryAt(p.lng, p.lat))])
  const deaths = view.deaths
    ? conflict.events
        .filter((c) => c.fatalities > 0 && about.has(countryAt(c.lng, c.lat)))
        .map((c) => {
          const [x, y] = at(c)
          return { x, y, radius: 5 + Math.sqrt(c.fatalities) * 4 }
        })
        .filter((c) => c.x > 0 && c.x < width && c.y > 0 && c.y < height)
    : []
  const towns: { x: number; y: number }[] = []
  if (!small) {
    // Keep contextual names off the data, and within the country they identify.
    if (deaths.length > 2)
      for (const { x, y, radius } of deaths) {
        boxes.push([x - radius, y - radius, x + radius, y + radius])
      }
    for (const l of [...shapes].sort((a, b) => b.area - a.area))
      if (l.area > (width * height) / 90 && !(box && l.cc === view.cc))
        put(l.cc ? country(l.cc) : l.name, 'land', l.mid[0], l.mid[1], 44, false, (x, y) =>
          geoContains(l.shape, projection.invert!([x, y])!),
        )
    for (const c of cities) {
      if (towns.length >= 5) break
      const [x, y] = at(c)
      if (
        x < 30 ||
        x > width - 30 ||
        y < crop + 24 ||
        y > height - crop - 24 ||
        spots.some((p) => Math.hypot(p.at[0] - x, p.at[1] - y) < 40) ||
        boxes.some((b) => x + 8 > b[0] && x - 8 < b[2] && y + 8 > b[1] && y - 8 < b[3])
      )
        continue
      if (put(c.name, 'city', x, y, 26, true)) towns.push({ x, y })
    }
    for (const w of seas) {
      const [x, y] = at(w)
      if (x > 60 && x < width - 60 && y > 40 && y < height - 30) put(w.name, 'sea', x, y, 26, false)
    }
  }
  return {
    projection,
    home: shapes.find((l) => l.cc === view.cc)?.d ?? '',
    land: shapes.map((l) => l.d).join(''),
    edges: small ? '' : lines(edges),
    lakes: small
      ? ''
      : (path({ type: 'MultiPolygon', coordinates: lakes.filter(near).map((l) => l.part) }) ?? ''),
    rivers: small ? '' : lines(rivers),
    labels,
    towns,
    spots,
    deaths: deaths.length > 2 ? deaths : [],
  }
}

/** What opens a story: a map, the series it is about, or nothing when neither would add to it. */
export const opening = (s: Story): 'map' | 'chart' | 'none' =>
  mapped(s) ? 'map' : measure(s.chart) ? 'chart' : 'none'
