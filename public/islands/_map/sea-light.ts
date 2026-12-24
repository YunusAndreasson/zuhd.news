// The light on the sea: day, dusk, night and the graticule.
//
// Under `land`, so it reaches only the water: the land's tone is the metric's
// value, and a wash over it took a country past the terminator down the ramp.
// Night alone moves a sea this dark by a few values in 255, so the lit side is
// lifted as well, and night is mixed toward space's own tone rather than black,
// or the planet's dark half would be darker than the sky behind it.
//
// This was four layers on one source: a polygon for each hemisphere, a blurred
// line laid along the edge between them to stand for dusk, and 17 lines of
// grid. Real twilight could not be cut from polygons that have to span every
// longitude (the sun clears 18° of declination for two months a year). Here it
// is what it is, a function of the sun's height, so dusk is as wide as dusk and
// there is no edge to hide, nor an equinox at which the edge has no shape.

import type { CustomLayerInterface } from 'maplibre-gl'
import { GLOBE_ZOOM, MAP_COLOURS } from './style'
import { createWorldLayer, type Sun } from './world-layer'

/** The tone the lit side is lifted with. A wash, never seen at full strength,
 *  so it stands outside `MAP_COLOURS`, whose tokens are marks a reader names. */
const DAYLIGHT = '#7f9dc4'

/** How far each side is moved toward its tone, once the sun is well up or down. */
export const DAY = 0.055
export const NIGHT = 0.28
/** The sine of 18° below the horizon, where the last of the dusk is gone. */
export const DARK = 0.309
/** Daylight is whole by 6° up. */
const LIT = 0.105

/**
 * Degrees between the grid's lines: twelve meridians and five parallels, which
 * is an atlas's spacing at world scale. Twenty read as a net over the oceans.
 * The meridians stop with Mercator at 85°, or twelve of them meeting would draw
 * a star at each pole.
 *
 * It is there for its curve: meridians that converge are what a sphere looks
 * like at any tone. Solid and quiet, since the dash is the prayer lines'; one
 * width, since a meridian is not more of anything than another; and gone with
 * the sphere, by `GLOBE_ZOOM.plane`, where a grid is a net over a city.
 */
const GRID = { every: 30, width: 1.2, ink: 0.35 } as const

const vec3 = (hex: string) =>
  `vec3(${[1, 3, 5].map((i) => (Number.parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(4)).join(', ')})`

const FRAGMENT = `
uniform float u_grid;
uniform float u_ratio;
// How much of a line ${GRID.every}° apart covers this pixel.
float line(float deg) {
  float off = abs(fract(deg / ${GRID.every}.0 + 0.5) - 0.5) * ${GRID.every}.0;
  return clamp(${(GRID.width / 2).toFixed(2)} * u_ratio + 0.5 - off / max(fwidth(deg), 1e-6), 0.0, 1.0);
}
void main() {
  float day = smoothstep(0.0, ${LIT}, v_day) * ${DAY};
  float night = smoothstep(0.0, ${DARK}, -v_day) * ${NIGHT};
  // Premultiplied; no place has both.
  vec4 light = vec4(${vec3(DAYLIGHT)} * day + ${vec3(MAP_COLOURS.space)} * night, day + night);
  float lat = degrees(2.0 * atan(exp((0.5 - v_uv.y) * 6.2831853)) - 1.5707963);
  float inside = step(1e-5, v_uv.y) * step(v_uv.y, 0.99999);
  float ink = max(line((v_uv.x - 0.5) * 360.0), line(lat)) * inside * u_grid;
  color = light * (1.0 - ink) + vec4(${vec3(MAP_COLOURS.graticule)} * ink, ink);
  // The whole of dusk is five steps of an 8-bit tone, which would draw as five
  // rings. Half a step of grain dissolves them.
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  color.rgb = max(color.rgb + grain / 255.0, 0.0);
}`

/**
 * How far a place is taken toward night, for the sun's height there in degrees.
 * The shader above in TypeScript, for `map-geo.test.js`, whose bundle knip
 * cannot follow.
 * @knipignore
 */
export const nightAt = (height: number) => {
  const t = Math.max(0, Math.min(1, -Math.sin((height * Math.PI) / 180) / DARK))
  return t * t * (3 - 2 * t) * NIGHT
}

/** The grid's ink at a zoom: whole on the globe, none on the plane. */
export const gridInk = (zoom: number) =>
  GRID.ink * Math.max(0, Math.min(1, (GLOBE_ZOOM.plane - zoom) / (GLOBE_ZOOM.plane - GLOBE_ZOOM.sphere)))

export const createSeaLight = (view: { zoom(): number; ratio(): number; sun(): Sun }): CustomLayerInterface =>
  createWorldLayer(
    {
      id: 'sea-light',
      fragment: FRAGMENT,
      prepare(gl, uniform) {
        gl.uniform1f(uniform('u_grid'), gridInk(view.zoom()))
        gl.uniform1f(uniform('u_ratio'), view.ratio())
        gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE)
        return true
      },
    },
    view.sun,
  )
