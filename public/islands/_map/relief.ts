// The slopes of the land: relief under the borders and the names.
//
// The land's tone is the metric's value, so nothing may be painted on it that
// reads as another value, and for as long as this map has had a metric its
// mountains were only names. What a slope can do without saying a number is
// move the tone it stands on by a ratio, as light on a wall does: the wall's
// paint is the same paint.
//
// The picture (`scripts/build/relief.py`) is one grey square, the world in
// Mercator, where 128 is flat ground. The layer is drawn with the GPU's own
// `2 × source × destination`, so flat ground multiplies by one: every plain and
// all of the sea keep the tone they had, to the bit, and a slope keeps its
// country's hue. The picture is balanced as it is cut, so light and shade
// cancel over a country and even Nepal averages the tone it was given.
//
// MapLibre can do the blending itself (`raster-layer-blend: 'overlay'`), and
// this does not ask it to: its blend modes render the layer to a second canvas
// and copy the first one, on every frame. That was the price that took
// MapLibre's atmosphere off this map.

import type { CustomLayerInterface } from 'maplibre-gl'
import { createWorldLayer, type Sun } from './world-layer'

/** How far a slope moves the tone under it. Light and shade weigh the same, or
 *  the picture's balance (`RADIUS` in `relief.py`) would be undone here. */
export const DEPTH = 2
/**
 * A slope fainter than this is flat. It is above what the picture's own
 * compression does to a plain, which is what keeps the sea exact.
 */
export const QUIET = 0.014

/** Where the relief goes: by z6.5 one of its texels is 12 px wide. */
const FADE = { from: 4.5, to: 6.5 } as const
/**
 * The larger picture, 266 KB, is fetched once the camera is close enough to
 * show it, in the screen's own pixels: here one texel of the small one is a
 * pixel and a half. At one pixel per point a 1440-wide window opens short of
 * that and looks the same without it; a 1920 one opens past it, and at 2.9 the
 * small picture has lost a quarter of Tibet's detail.
 */
const NEAR_ZOOM = 2.2
const NEAR_ZOOM_DEVICE = 2.6
const showsLarge = (z: number) => z >= NEAR_ZOOM && z + Math.log2(devicePixelRatio || 1) >= NEAR_ZOOM_DEVICE

const FRAGMENT = `
uniform sampler2D u_relief;
uniform float u_strength;
void main() {
  float slope = texture(u_relief, v_uv).r - 128.0 / 255.0;
  slope = sign(slope) * max(abs(slope) - ${QUIET.toFixed(4)}, 0.0);
  // Low sun rakes the ground and night softens it: the terminator crosses the
  // land in how deep its shadows are, never in how light it is.
  float raking = exp(-pow((v_day - 0.08) / 0.2, 2.0));
  float sun = mix(0.75, 1.0, smoothstep(-0.1, 0.12, v_day)) + 0.35 * raking;
  color = vec4(vec3(0.5 + slope * ${DEPTH.toFixed(2)} * u_strength * sun), 1.0);
}`

/**
 * What a grey of the picture multiplies its ground by, in full day. The shader
 * above in TypeScript, for `map-geo.test.js`, whose bundle knip cannot follow.
 * @knipignore
 */
export const reliefFactor = (grey: number, strength = 1) => {
  const s = (grey - 128) / 255
  const slope = Math.sign(s) * Math.max(Math.abs(s) - QUIET, 0)
  return Math.max(0, Math.min(1, 0.5 + slope * DEPTH * strength)) * 2
}

/**
 * Full on the globe, gone where the picture runs out. A little deeper far out,
 * where the smaller picture has averaged its slopes away.
 */
export const reliefStrength = (zoom: number) =>
  Math.max(0, Math.min(1, (FADE.to - zoom) / (FADE.to - FADE.from))) * (1.35 - 0.12 * Math.min(3, Math.max(0, zoom)))

interface ReliefOptions {
  /** The two pictures' addresses. */
  small: string
  large: string
  zoom(): number
  sun(): Sun
  /** Ask the map for a frame. */
  repaint(): void
}

export function createRelief({ small, large, zoom, sun, repaint }: ReliefOptions): CustomLayerInterface {
  let texture: WebGLTexture | null = null
  /** Decoded and waiting for the next frame, when the context is ours to use. */
  let waiting: ImageBitmap | null = null
  let askedLarge = false
  /** The layer is on a map; a picture that lands after it has left is let go. */
  let live = false

  const fetchPicture = async (url: string) => {
    try {
      const res = await fetch(url)
      if (!res.ok) return
      const bitmap = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
      if (!live) return bitmap.close()
      waiting?.close()
      waiting = bitmap
      repaint()
    } catch {
      // The land without its slopes is the map as it always was.
    }
  }

  const upload = (gl: WebGL2RenderingContext, bitmap: ImageBitmap) => {
    texture ??= gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, bitmap)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    // The ground near the limb is seen edge-on, where plain mipmaps smear it.
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic')
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4)
    bitmap.close()
  }

  return createWorldLayer(
    {
      id: 'relief',
      fragment: FRAGMENT,
      add() {
        live = true
        texture = null
        askedLarge = false
        void fetchPicture(small)
      },
      prepare(gl, uniform) {
        const z = zoom()
        const strength = reliefStrength(z)
        if (strength <= 0) return false
        gl.activeTexture(gl.TEXTURE0)
        if (waiting) {
          upload(gl, waiting)
          waiting = null
        }
        if (!texture) return false
        if (!askedLarge && showsLarge(z)) {
          askedLarge = true
          void fetchPicture(large)
        }
        gl.bindTexture(gl.TEXTURE_2D, texture)
        gl.uniform1i(uniform('u_relief'), 0)
        gl.uniform1f(uniform('u_strength'), strength)
        // 2 × source × destination, and the canvas's own alpha left alone.
        gl.blendFuncSeparate(gl.DST_COLOR, gl.SRC_COLOR, gl.ZERO, gl.ONE)
        return true
      },
      remove(gl) {
        live = false
        gl.deleteTexture(texture)
        texture = null
        waiting?.close()
        waiting = null
      },
    },
    sun,
  )
}
