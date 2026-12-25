// Natural Earth geometry, turned into the GeoJSON sources MapLibre draws.
//
// The map engine renders real cartography — filled countries, coastlines,
// borders and place labels — from data we host ourselves. No tile provider, no
// API key, no third-party request: the CSP stays `default-src 'none'`.
//
// This file used to also emit a quantized, delta-encoded coastline for the
// hand-rolled canvas map that MapLibre replaced. That encoder was still being
// imported by the SSG after the switch but never called, and the endpoint it
// fed (`/api/basemap.json`) had stopped being written — so it was deleted
// rather than left to look load-bearing.

import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeBasemapTiles } from './basemap-tiles.js'
import { loadShared } from './shared-ts.js'

/**
 * Cache key for the basemap, stamped into every URL the map fetches it from.
 *
 * `/basemap/*` is served with `max-age=86400` because Natural Earth geometry
 * does not change between deploys — but *our treatment of it* does, and when it
 * does the reader keeps the old copy for a day. That is not academic: the map
 * kept printing "Tel Aviv" and "Jerusalem" for a full day after the build
 * started emitting "Yafa" and "Al-Quds", and no amount of reloading fixed it,
 * because a reload re-requests a URL the browser is entitled to answer from
 * disk. Hashing what goes into the basemap gives a URL that changes exactly
 * when its inputs do, which is what makes a long cache safe.
 * @param {string} root
 */
export function basemapVersion(root) {
  const inputs = [
    // Tile slicing and PBF encoding are part of the bytes the map caches.
    join(root, 'package-lock.json'),
    join(root, 'scripts', 'build', 'basemap.js'),
    join(root, 'scripts', 'build', 'basemap-tiles.js'),
    join(root, 'shared', 'place-names.ts'),
    join(root, 'shared', 'countries', 'iso.ts'),
    join(root, 'shared', 'data', 'countries-110m.json'),
    join(root, 'shared', 'data', 'countries-50m.json'),
    join(root, 'shared', 'data', 'countries-10m.json'),
    join(root, 'shared', 'data', 'places-50m.geojson'),
    join(root, 'shared', 'data', 'capitals-50m.json'),
    // Every file the basemap is built from belongs here, or the layer it feeds
    // is the one that goes stale for a day with no way for a reader to force it.
    join(root, 'shared', 'data', 'lakes-50m.json'),
    join(root, 'shared', 'data', 'rivers-50m.json'),
    join(root, 'shared', 'data', 'seas-50m.json'),
    join(root, 'shared', 'data', 'bathymetry-10m.geojson'),
    join(root, 'shared', 'data', 'regions-50m.geojson'),
    join(root, 'public', 'basemap', 'relief-2k.webp'),
    join(root, 'public', 'basemap', 'relief-4k.webp'),
  ]
  const h = createHash('sha256')
  for (const f of inputs) if (existsSync(f)) h.update(readFileSync(f))
  return h.digest('hex').slice(0, 10)
}

/**
 * The codes the basemap has a country for, so what a metric can shade. Israel
 * has none of its own: it is drawn inside Palestine (`mergePalestine`).
 * @param {string} root
 */
export async function drawnCountryCodes(root) {
  const { codeFromTopojsonName } = await loadShared('countries/iso.ts')
  const atlas = JSON.parse(readFileSync(join(root, 'shared', 'data', 'countries-10m.json'), 'utf8'))
  const names = atlas.objects.countries.geometries.map((/** @type {any} */ g) => g.properties?.name)
  return new Set(names.filter((/** @type {string} */ n) => n && n !== 'Israel').map(codeFromTopojsonName).filter(Boolean))
}

/**
 * Makes a ring's longitudes continuous across the antimeridian.
 *
 * Russia's main ring and Antarctica's coast are single rings that cross 180°,
 * so consecutive vertices jump from +179 to -179. A flat renderer joins those
 * literally and sweeps a band right across the map — the stripe that showed at
 * ~60-70°N. Carrying a ±360 offset keeps the ring continuous (Russia simply
 * runs past 180 to 190), which MapLibre renders correctly with world copies.
 */
export const unwrap = (ring) => {
  if (ring.length < 2) return ring
  let offset = 0
  const out = [ring[0]]
  for (let i = 1; i < ring.length; i++) {
    const prev = ring[i - 1][0] + offset
    let lng = ring[i][0] + offset
    if (lng - prev > 180) offset -= 360
    else if (prev - lng > 180) offset += 360
    lng = ring[i][0] + offset
    out.push([lng, ring[i][1]])
  }
  return out
}

/**
 * Closes a ring that encircles a pole.
 *
 * Antarctica's coastline is one ring that wraps the whole globe; with no
 * vertices at the pole itself there is no closed area to fill, so it renders as
 * nothing. Walking the ring out to -90 and back closes the shape.
 */
export const closePolar = (ring) => {
  if (ring.length < 4) return ring
  let mn = Infinity
  let mx = -Infinity
  let southmost = 90
  for (const [x, y] of ring) {
    if (x < mn) mn = x
    if (x > mx) mx = x
    if (y < southmost) southmost = y
  }
  if (mx - mn < 350 || southmost > -60) return ring
  // Drop the duplicate closing vertex before routing via the pole, or the ring
  // closes early and the added points form a separate degenerate sliver.
  const first = ring[0]
  const lastIdx = ring.length - 1
  const open =
    ring[lastIdx][0] === first[0] && ring[lastIdx][1] === first[1] ? ring.slice(0, -1) : ring
  const tail = open[open.length - 1]
  return [...open, [tail[0], -90], [first[0], -90], first]
}

/**
 * A polygon's rings as lines, without the edges `closePolar` added at the pole.
 *
 * @param {import('geojson').Geometry} g
 * @returns {import('geojson').MultiLineString}
 */
export const coastOf = (g) => {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []
  const lines = []
  for (const poly of polys) {
    for (const ring of poly) {
      // Split where the ring runs along the pole, so the two ends stay apart.
      let run = []
      for (const pt of ring) {
        if (pt[1] <= -89.999) {
          if (run.length > 1) lines.push(run)
          run = []
        } else run.push(pt)
      }
      if (run.length > 1) lines.push(run)
    }
  }
  return { type: 'MultiLineString', coordinates: lines }
}

/**
 * Douglas–Peucker on an open chain. Tolerance is in degrees.
 */
const simplifyChain = (pts, tol) => {
  if (pts.length < 3) return pts
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack = [[0, pts.length - 1]]
  while (stack.length) {
    const [s, e] = stack.pop()
    if (e - s < 2) continue
    const [x1, y1] = pts[s]
    const [x2, y2] = pts[e]
    const dx = x2 - x1
    const dy = y2 - y1
    const den = Math.hypot(dx, dy)
    let far = -1
    let best = tol
    for (let i = s + 1; i < e; i++) {
      const [x, y] = pts[i]
      const d =
        den === 0
          ? Math.hypot(x - x1, y - y1)
          : Math.abs(dy * x - dx * y + x2 * y1 - y2 * x1) / den
      if (d > best) {
        best = d
        far = i
      }
    }
    if (far > 0) {
      keep[far] = 1
      stack.push([s, far], [far, e])
    }
  }
  return pts.filter((_, i) => keep[i])
}

/**
 * Simplifies a ring, closed or open.
 *
 * A closed ring starts and ends on the same vertex, so the line Douglas–Peucker
 * measures against has zero length and *every* point sits exactly on it — run
 * naively, the whole coastline collapses to two points and no error is raised.
 * Splitting at the vertex farthest from the start gives two open chains with
 * real baselines, which is what the algorithm expects.
 */
export const simplifyRing = (ring, tol) => {
  if (!tol || ring.length < 5) return ring
  const last = ring.length - 1
  const closed = ring[0][0] === ring[last][0] && ring[0][1] === ring[last][1]
  if (!closed) return simplifyChain(ring, tol)

  const open = ring.slice(0, -1)
  let far = 0
  let best = -1
  for (let i = 1; i < open.length; i++) {
    const d = Math.hypot(open[i][0] - open[0][0], open[i][1] - open[0][1])
    if (d > best) {
      best = d
      far = i
    }
  }
  const head = simplifyChain(open.slice(0, far + 1), tol)
  const tail = simplifyChain(open.slice(far), tol)
  const out = [...head, ...tail.slice(1)]
  out.push(out[0])
  // A ring that simplified below a triangle has no area left to draw.
  return out.length >= 4 ? out : ring
}

/** Rounds coordinates to ~11m, drops NE's redundant precision, and optionally
 *  thins vertices that carry no shape at the zooms the tier is used at. */
export const thin = (geometry, dp = 4, tol = 0) => {
  const r = (n) => Math.round(n * 10 ** dp) / 10 ** dp
  const ring = (pts) =>
    simplifyRing(closePolar(unwrap(pts)), tol).map(([x, y]) => [r(x), r(y)])
  const walk = (c, depth) => (depth === 0 ? ring(c) : c.map((x) => walk(x, depth - 1)))
  const depth = { Polygon: 1, MultiPolygon: 2, LineString: 0, MultiLineString: 1 }[geometry.type]
  return {
    type: geometry.type,
    coordinates: depth === undefined ? geometry.coordinates : walk(geometry.coordinates, depth),
  }
}

/**
 * One label point per country, at the centroid of its largest polygon.
 *
 * Labelling the polygon source directly makes MapLibre place a label per
 * *part* — Canada rendered twelve times, once per island. Picking the largest
 * ring also keeps France's label in France rather than out at an overseas
 * territory.
 */
async function countryLabelPoints(fc) {
  const { geoArea, geoCentroid } = await import('d3-geo')
  // Natural Earth ships cartographer's abbreviations ("Dem. Rep. Congo",
  // "W. Sahara", "Fr. S. Antarctic Lands") and some names a country no longer
  // uses for itself. The app has corrected these at its display layer for a
  // while; the map was still printing the raw ones.
  const { displayCountryName } = await loadShared('place-names.ts')
  return {
    type: /** @type {const} */ ('FeatureCollection'),
    features: fc.features
      .map((f) => {
        const polys =
          f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
        let best = null
        let bestArea = -1
        for (const poly of polys) {
          const area = geoArea({ type: 'Polygon', coordinates: poly })
          if (area > bestArea) {
            bestArea = area
            best = poly
          }
        }
        if (!best) return null
        const [lng, lat] = geoCentroid({ type: 'Polygon', coordinates: best })
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null
        return {
          type: 'Feature',
          properties: {
            name: displayCountryName(f.properties?.name ?? '') ?? '',
            area: Math.round(bestArea * 1e6) / 1e6,
          },
          geometry: { type: 'Point', coordinates: [Math.round(lng * 1e3) / 1e3, Math.round(lat * 1e3) / 1e3] },
        }
      })
      .filter(Boolean),
  }
}

/**
 * Draws historic Palestine as one territory.
 *
 * Natural Earth splits the area into an "Israel" polygon and a "Palestine" one
 * covering only the West Bank and Gaza. This publication's cartography treats
 * historic Palestine as a whole — the same position the app already takes when
 * it routes Yafa, Hayfa and Al-Quds to Palestine, and when it prints those
 * cities under their own names. The basemap was the last surface still drawing
 * it the other way, so a story datelined Al-Quds sat inside a polygon labelled
 * Israel.
 *
 * `merge` works on the topology rather than on rendered rings, so the shared
 * arc between the two is dissolved rather than drawn twice — one outline, no
 * seam down the middle. Everything else about the feature (its label, its ISO2,
 * so its click target) follows from being one feature.
 */
const mergePalestine = (topo, merge) => {
  const geoms = topo.objects.countries.geometries
  const parts = geoms.filter((g) => g.properties?.name === 'Israel' || g.properties?.name === 'Palestine')
  if (parts.length < 2) return null
  return {
    type: 'Feature',
    properties: { name: 'Palestine' },
    geometry: merge(topo, parts),
  }
}

export async function buildMapSources(root) {
  const { feature, merge } = await import('topojson-client')
  // Natural Earth carries only a display name, but the country profile is
  // routed by ISO 3166-1 alpha-2 (`/api/country/{ISO2}.json`). Resolving it
  // here — with the same lookup the country pages are generated from, so the
  // two can never disagree — is what makes a land polygon clickable.
  const { codeFromTopojsonName } = await loadShared('countries/iso.ts')

  // ── Two tiers, and neither is 1:110m ──────────────────────────────────────
  //
  // 110m is not a rounded 50m. Its generalisation removes real geography:
  // whole inlets, peninsulas and islands are gone rather than approximated, and
  // the moment the frontier line became readable, the coarseness was the thing
  // it was drawing.
  //
  // 1:10m is what the map draws, cut into tiles by `basemap-tiles.js`, which
  // simplifies each zoom to its pixels. 1:50m places the country names.
  const tier = (file, dp, tol = 0) => {
    const topo = JSON.parse(readFileSync(join(root, 'shared', 'data', file), 'utf8'))
    const fc = /** @type {import('geojson').FeatureCollection} */ (/** @type {unknown} */ (feature(topo, topo.objects.countries)))

    const palestine = mergePalestine(topo, merge)
    if (palestine) {
      const kept = fc.features.filter(
        (f) => f.properties?.name !== 'Israel' && f.properties?.name !== 'Palestine',
      )
      fc.features = /** @type {import('geojson').Feature[]} */ ([...kept, palestine])
    }

    return {
      type: 'FeatureCollection',
      features: fc.features.map((f) => {
        const name = f.properties?.name ?? ''
        const iso2 = codeFromTopojsonName(name)
        return {
          type: 'Feature',
          // `id` is what `setFeatureState` addresses, and MapLibre requires it
          // to be a number or a string that parses as one — so the hover state
          // rides on the feature index rather than the code.
          properties: iso2 ? { name, iso2 } : { name },
            geometry: thin(f.geometry, dp, tol),
        }
      }),
    }
  }

  const countries = tier('countries-50m.json', 3)
  // The polygons ship only `iso2`: the hover, the ground metric and the card
  // all key on it, and the names come from `country-labels`, built from the
  // 1:50m tier with its names.
  //
  // Antarctica, which has no code, ships `pole`. Past 85°S the globe stretches
  // a tile's edge to the pole: the no-data hatch became a pinwheel there, and
  // `borders`, stroking the polygon, drew the closure `closePolar` walks along
  // the pole as a ring at 85°S. So both leave it out, and its coast is a line
  // in a tile layer of its own (`coast`), where no fill can triangulate it.
  const keyed = (fc) => ({
    ...fc,
    features: fc.features.map((f) => ({
      ...f,
      properties: f.properties?.iso2
        ? { iso2: f.properties.iso2 }
        : f.properties?.name === 'Antarctica'
          ? { pole: 1 }
          : {},
    })),
  })
  const countriesUltra = keyed(tier('countries-10m.json', 3, 0.003))
  return {
    // Natural Earth 1:10m. 255 countries against 50m's 240 — the difference
    // is mostly islands and a coastline with real inlets rather than a
    // smoothed outline. Coordinates keep 3 decimals (~110 m), and 0.003°
    // (≈ 330 m) of simplification is about one pixel at zoom 9, `maxZoom`.
    countriesUltra,
    coast: {
      type: /** @type {const} */ ('FeatureCollection'),
      features: countriesUltra.features
        .filter((f) => f.properties.pole)
        .map((f) => ({ type: 'Feature', properties: {}, geometry: coastOf(f.geometry) })),
    },
    depth: depthBands(root),
    countryLabels: await countryLabelPoints(countries),
    places: await placeLabels(root),
    lakes: await lakePolygons(root, feature),
    rivers: await riverLines(root, feature),
    seas: seaLabels(root),
    regions: JSON.parse(readFileSync(join(root, 'shared', 'data', 'regions-50m.geojson'), 'utf8')),
  }
}

/**
 * The sea floor, as nested depth bands (`bathymetry.mjs` writes the file).
 *
 * Each band is the area deeper than its `d`, so a deeper one lies inside a
 * shallower one and draws over it. The shelf, coast to 200 m, is no band: it
 * is the map's background, painted in its tone.
 */
function depthBands(root) {
  return /** @type {import('geojson').FeatureCollection} */ (
    JSON.parse(readFileSync(join(root, 'shared', 'data', 'bathymetry-10m.geojson'), 'utf8'))
  )
}

/**
 * Inland water, as area.
 *
 * `area` is carried per lake for the same reason `country-labels` carries it:
 * 412 lakes at 1:50m is mostly specks, and a world view speckled with ponds is
 * noise rather than geography. The layer steps its minimum by zoom, so the
 * Caspian, the Great Lakes, Victoria and Baikal are there from the start and
 * the rest arrive as the camera earns them.
 *
 * 91 of the 412 have no name and are kept anyway — a lake is drawn for its
 * shape, not its label, and this layer prints no text at all.
 */
async function lakePolygons(root, feature) {
  const { geoArea } = await import('d3-geo')
  const topo = JSON.parse(readFileSync(join(root, 'shared', 'data', 'lakes-50m.json'), 'utf8'))
  const fc = feature(topo, topo.objects.lakes)
  return {
    type: /** @type {const} */ ('FeatureCollection'),
    features: fc.features
      .filter((f) => f.geometry)
      .map((f) => ({
        type: 'Feature',
        properties: {
          area: Math.round(geoArea(f.geometry) * 1e6) / 1e6,
        },
        // 3 decimals (~110 m) matches the country tiers: sub-pixel at every
        // zoom this layer is drawn at.
        geometry: thin(f.geometry, 3),
      })),
  }
}

/**
 * Rivers, as lines.
 *
 * `scalerank` is Natural Earth's own significance grading — 27 rank-1 rivers
 * (Nile, Amazonas, Mississippi, Chang Jiang, Lena) against 69 at rank 5 — and
 * it is the whole density control: without it the world view is a net of
 * threads over every continent, which is the "cluster glow" mistake set in
 * hairlines. It ships as `r` to keep the property short in a payload that is
 * mostly coordinates.
 */
async function riverLines(root, feature) {
  const topo = JSON.parse(readFileSync(join(root, 'shared', 'data', 'rivers-50m.json'), 'utf8'))
  const fc = feature(topo, topo.objects.rivers)
  return {
    type: /** @type {const} */ ('FeatureCollection'),
    // One of the 256 carries a `null` geometry — a Natural Earth record with
    // attributes and no line. `feature()` passes it through as a Feature with
    // `geometry: null`, which `thin` reads straight into a crash.
    features: fc.features
      .filter((f) => f.geometry)
      .map((f) => ({
        type: 'Feature',
        properties: { r: f.properties?.scalerank ?? 5 },
        geometry: thin(f.geometry, 3),
      })),
  }
}

/**
 * Marine labels — 54 points, and the cheapest thing in `shared/data/` by two
 * orders of magnitude (1 KB gzipped against the basemap's 547 KB).
 *
 * The map draws eleven chokepoints — Hormuz, Bab el-Mandeb, Suez, Malacca,
 * Bosporus, Gibraltar, Kerch — and every one of them sat in water the basemap
 * left as anonymous black. This names it. Being labels rather than geometry,
 * it adds no line family to a map that has already had to ration lines.
 *
 * The file ships lat/lng/rank/kind rather than GeoJSON, so it is converted
 * here. `rank` is Natural Earth's significance (22 major bodies, 32 minor) and
 * becomes the zoom gate, exactly as `area` does for country labels.
 *
 * The names are printed as Natural Earth has them, which is a decision and not
 * an oversight for two of them: **Persian Gulf** and **Sea of Japan** are both
 * live disputes (against Arabian Gulf and East Sea). Neither is renamed, on
 * this site's own stated precedent — "Western Sahara stays as it is: that *is*
 * the UN's term" — because these are likewise the UN and IHO terms, where each
 * alternative is one party's claim. That is a different case from Palestine,
 * where the site follows a UN determination rather than departing from one.
 * `map-geo.test.js` pins both names so the decision cannot drift silently in
 * either direction.
 */
function seaLabels(root) {
  const raw = JSON.parse(readFileSync(join(root, 'shared', 'data', 'seas-50m.json'), 'utf8'))
  return {
    type: /** @type {const} */ ('FeatureCollection'),
    features: Object.values(raw).map((s) => ({
      type: 'Feature',
      properties: { name: s.name, rank: s.rank, kind: s.kind },
      geometry: {
        type: 'Point',
        coordinates: [Math.round(s.lng * 1e3) / 1e3, Math.round(s.lat * 1e3) / 1e3],
      },
    })),
  }
}

/**
 * City and town labels, under their own names.
 *
 * The article layer has shown locations in historic Palestine under their
 * original Arabic names for a while, but the basemap underneath was drawn from
 * Natural Earth untouched — so a story datelined Al-Quds sat on a label reading
 * "Jerusalem", and the map contradicted the article printed on top of it. Same
 * table, same rule, applied to the ground as well as to the stories.
 */
async function placeLabels(root) {
  const { displayLocation } = await loadShared('place-names.ts')
  const fc = JSON.parse(
    readFileSync(join(root, 'shared', 'data', 'places-50m.geojson'), 'utf8'),
  )

  // National capitals, flagged as `ncap`.
  //
  // The `cap` property already on these features is Natural Earth's *admin*
  // capital flag — it is set on 796 of 1251 places, Mumbai and Ekaterinburg
  // among them, so it marks provincial seats as readily as national ones and
  // says almost nothing when two thirds of the map carries it. `capitals-50m`
  // is the 194-entry national list, and every one of its names is present here.
  //
  // Matched on name *and* proximity: capital names are not unique across the
  // world, and a name-only join would promote the wrong San José.
  const capitals = JSON.parse(
    readFileSync(join(root, 'shared', 'data', 'capitals-50m.json'), 'utf8'),
  )
  const byName = new Map()
  for (const cap of Object.values(capitals)) {
    if (!byName.has(cap.name)) byName.set(cap.name, [])
    byName.get(cap.name).push(cap)
  }
  const isCapital = (name, lng, lat) => {
    const candidates = byName.get(name)
    if (!candidates) return false
    // 0.5° ≈ 55 km — comfortably wider than the disagreement between two
    // gazetteers about where a city centre is, far narrower than the gap
    // between two cities that merely share a name.
    return candidates.some((c) => Math.abs(c.lat - lat) < 0.5 && Math.abs(c.lng - lng) < 0.5)
  }

  return {
    ...fc,
    features: fc.features.map((f) => {
      const [lng, lat] = f.geometry?.coordinates ?? []
      // Test against the *source* name — `capitals-50m` is untranslated
      // Natural Earth, so matching after displayLocation() would drop Al-Quds.
      const ncap = isCapital(f.properties?.n, lng, lat) ? 1 : 0
      return {
        ...f,
        // What `place-dots` and `place-labels` read. Natural Earth's country
        // (`c`) and admin-seat flag (`cap`) are dropped here.
        properties: {
          n: displayLocation(f.properties?.n) ?? f.properties?.n,
          r: f.properties?.r,
          p: f.properties?.p,
          ncap,
        },
      }
    }),
  }
}

/**
 * Everything under `dist/basemap/` that is cut from Natural Earth.
 *
 * Kept by `basemapVersion`, the key a reader's browser caches it by: the same
 * inputs give the same 1,365 tiles, and cutting them took 3.5 s of every cycle.
 *
 * @param {{ root: string, version: string, outDir: string, cacheDir: string }} opts
 * @returns {Promise<string>} what was written, for the build's log
 */
export async function writeBasemap({ root, version, outDir, cacheDir }) {
  const kept = join(cacheDir, version)
  let what = 'kept from the last build'
  if (!existsSync(kept)) {
    // Beside its place and renamed into it, so a build cut short leaves no half.
    const making = `${kept}.part`
    rmSync(cacheDir, { recursive: true, force: true })
    mkdirSync(making, { recursive: true })
    const { countriesUltra, coast, depth, countryLabels, places, lakes, rivers, seas, regions } = await buildMapSources(root)
    // Country, sea and region names, one file and one map source (`names`):
    // each source costs the map its own tile selection every frame.
    const tagged = (fc, set) => fc.features.map((f) => ({ ...f, properties: { ...f.properties, set } }))
    const names = { type: 'FeatureCollection', features: [...tagged(countryLabels, 'country'), ...tagged(seas, 'sea'), ...tagged(regions, 'region')] }
    const sizes = Object.entries({ places, names }).map(([name, data]) => {
      const text = JSON.stringify(data)
      writeFileSync(join(making, `${name}.geojson`), text)
      return `${data.features.length} ${name} ${Math.round(Buffer.byteLength(text) / 1024)}KB`
    })
    const tiles = writeBasemapTiles({ countries: countriesUltra, depth, coast, lakes, rivers }, join(making, 'tiles'))
    renameSync(making, kept)
    what = [`${tiles.files} tiles ${Math.round(tiles.bytes / 1024)}KB`, ...sizes].join(', ')
  }
  cpSync(kept, outDir, { recursive: true })
  return what
}
