// Where a story has been.
//
// A beacon says where a story is today. Two stories in five have been somewhere
// else first: a strike reported from Sanaa, then the port at Ras Isa, then
// Jeddah, then Jazan. The card lists those days under "The story so far"; this
// draws the same rows on the ground they happened on, in the order they did.
//
// One line, faint where it starts and full where the open story stands, so the
// way it runs needs no arrowhead. In the story's own category colour, since it
// is that story, and with its days written at the stops, which is what ties a
// stop to its row in the card.

import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import { type At, along, arc, bearingTo } from './great-circle'
import { labelSize, MAP_COLOURS } from './style'

/** A day in the story's thread, and where it was told from. */
export interface Stop {
  at: At
  /** `2 Apr`. */
  day: string
  /** The story the card is about. */
  here?: boolean | undefined
}

export interface StoryPath {
  /** Draw a story's stops, oldest first, or nothing for `null`. */
  show(stops: Stop[] | null, colour: string): void
  destroy(): void
}

/**
 * Two datelines nearer than this are one place: Kyiv and its suburb, or a
 * capital and its country's centroid. About 110 km.
 */
export const SAME_PLACE = 1
/** A vertex every so many degrees, close enough to lie on the sphere. */
const STEP = 2
const DRAW_MS = 900

const PATH = 'story-path'
const STOPS = 'story-path-stops'

/** The story's places in order, each once for as long as it stays there. */
export function legsOf(stops: Stop[]): Stop[] {
  const out: Stop[] = []
  for (const s of stops) {
    const last = out.at(-1)
    if (!last || arc(last.at, s.at) > SAME_PLACE) out.push(s)
    // The day it is told from there now, and that it is the open story's.
    else out[out.length - 1] = { ...last, day: s.here ? s.day : last.day, here: last.here || s.here }
  }
  return out
}

/**
 * The line through them, along great circles. Longitudes run on past 180
 * rather than jump, or a leg over the Pacific would be drawn back across Asia.
 */
export function lineThrough(legs: Stop[]): At[] {
  const line: At[] = []
  const push = ([lng, lat]: At) => {
    const last = line.at(-1)
    let x = lng
    if (last) x += Math.round((last[0] - lng) / 360) * 360
    line.push([x, lat])
  }
  for (let i = 0; i < legs.length; i++) {
    const to = legs[i].at
    if (i) {
      const from = legs[i - 1].at
      const deg = arc(from, to)
      const theta = bearingTo(from, to)
      for (let d = STEP; d < deg - STEP / 2; d += STEP) push(along(from, theta, d))
    }
    push(to)
  }
  return line
}

const rgba = (hex: string, a: number) => {
  const n = Number.parseInt(hex.slice(1), 16)
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${a})`
}

/** The line's ink as far as `t` of its length, and nothing past it. */
const inkTo = (colour: string, t: number): ExpressionSpecification => {
  const at = Math.max(0.001, Math.min(1, t))
  const full = ['interpolate', ['linear'], ['line-progress'], 0, rgba(colour, 0.25), 1, rgba(colour, 0.95)]
  return (at >= 1 ? full : ['step', ['line-progress'], rgba(colour, 0.25 + 0.7 * at), at, rgba(colour, 0)]) as ExpressionSpecification
}

export function createStoryPath(map: MapLibreMap, opts: { before: string; daysBefore: string; still(): boolean }): StoryPath {
  const empty = { type: 'FeatureCollection' as const, features: [] }
  // `lineMetrics` is what lets the line fade along its length.
  map.addSource(PATH, { type: 'geojson', data: empty, lineMetrics: true })
  map.addSource(STOPS, { type: 'geojson', data: empty })
  map.addLayer(
    {
      id: PATH,
      type: 'line',
      source: PATH,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 1.4, 5, 2.2] },
    },
    opts.before,
  )
  map.addLayer(
    {
      id: STOPS,
      type: 'circle',
      source: STOPS,
      // The open story has its own beacon and its own ring.
      filter: ['!', ['has', 'here']],
      paint: {
        'circle-radius': 3.5,
        'circle-color': MAP_COLOURS.space,
        'circle-stroke-width': 1.5,
      },
    },
    opts.before,
  )
  map.addLayer({
    id: `${STOPS}-days`,
    type: 'symbol',
    source: STOPS,
    filter: ['!', ['has', 'here']],
    layout: {
      'text-field': ['get', 'day'],
      'text-font': ['Source Sans 3 Regular'],
      'text-size': labelSize('day'),
      'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
      'text-radial-offset': 0.6,
      'text-padding': 2,
    },
    paint: {
      'text-color': MAP_COLOURS.label,
      'text-halo-color': MAP_COLOURS.labelHalo,
      'text-halo-width': 1.4,
    },
  }, opts.daysBefore)
  // That ring is a circle, and names are placed as if circles were not there:
  // a stop near the open story wrote its day underneath it. Two letters the
  // ring's size, never drawn, stand in for it where names are placed.
  map.addLayer(
    {
      id: `${STOPS}-ring`,
      type: 'symbol',
      source: STOPS,
      filter: ['has', 'here'],
      layout: { 'text-field': 'OO', 'text-font': ['Source Sans 3 Regular'], 'text-size': 24, 'text-allow-overlap': true },
      paint: { 'text-opacity': 0 },
    },
    opts.daysBefore,
  )

  const LAYERS = [PATH, STOPS, `${STOPS}-days`, `${STOPS}-ring`]
  /** Drawn only with something in them: a layer of an empty source still has
   *  every tile's mask cut for it, in both passes of every frame. */
  const visible = (on: boolean) => {
    for (const id of LAYERS) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none')
  }
  visible(false)

  let frame = 0
  let shown = ''
  const set = (id: string, features: GeoJSON.Feature[]) =>
    map.getSource<GeoJSONSource>(id)?.setData({ type: 'FeatureCollection', features })

  const clear = () => {
    cancelAnimationFrame(frame)
    if (!shown) return
    shown = ''
    visible(false)
  }

  return {
    show(stops, colour) {
      const legs = stops ? legsOf(stops) : []
      if (legs.length < 2) return clear()
      const key = legs.map((s) => `${s.at}${s.day}`).join()
      // The card tells of the same story again as its parts arrive.
      if (key === shown) return
      cancelAnimationFrame(frame)
      shown = key
      visible(true)
      set(PATH, [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: lineThrough(legs) } }])
      set(
        STOPS,
        legs.map((s) => ({
          type: 'Feature',
          properties: s.here ? { here: true } : { day: s.day },
          geometry: { type: 'Point', coordinates: s.at },
        })),
      )
      map.setPaintProperty(STOPS, 'circle-stroke-color', colour)
      const ink = (t: number) => map.setPaintProperty(PATH, 'line-gradient', inkTo(colour, t))
      if (opts.still()) return ink(1)
      // Once, from its first day to today: the one thing a still line cannot
      // say is which end came first.
      const start = performance.now()
      const step = (now: number) => {
        const t = Math.min(1, Math.max(0, now - start) / DRAW_MS)
        ink(1 - (1 - t) ** 3)
        if (t < 1) frame = requestAnimationFrame(step)
      }
      ink(0)
      frame = requestAnimationFrame(step)
    },
    destroy: () => cancelAnimationFrame(frame),
  }
}
