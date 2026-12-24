// A layer that is one sheet over the whole planet, coloured by a function of
// place: where the light falls on the sea, how the land slopes.
//
// A MapLibre source is tiles, and tiles are paid for per frame: a draw call a
// tile and layer, and, each time the drawing moves from one source to another,
// every tile's stencil mask cut again in both passes. Half the draw calls of a
// frame were masks. A thing that is a formula has no need of tiles, so this
// hands MapLibre one mesh, once, and a fragment shader; it costs one draw call,
// and as it cuts no stencil the source under it goes on above it.

import type { CustomLayerInterface, CustomRenderMethodInput } from 'maplibre-gl'

type GL = WebGL2RenderingContext
/** Finds a uniform by its name. */
export type Uniform = (name: string) => WebGLUniformLocation | null

export interface WorldLayer {
  id: string
  /**
   * The colour at a place. It has `v_uv` (the world in Mercator, 0 to 1, y
   * down), `v_day` (the sine of the sun's height) and `color` to write to.
   */
  fragment: string
  /** The context is new: make what belongs to it. */
  add?(gl: GL): void
  /**
   * Set the uniforms and the blending; false draws nothing. Called inside the
   * frame, so a texture bound here is bound for the draw.
   */
  prepare(gl: GL, uniform: Uniform): boolean
  remove?(gl: GL): void
}

export interface Sun {
  lat: number
  lng: number
}

/** Tile 0/0/0 in MapLibre's own units is the whole Mercator square. */
const EXTENT = 8192
const WORLD = { wrap: 0, canonical: { z: 0, x: 0, y: 0 } }
/** 3.75° a cell: a chord that long leaves the sphere by a twentieth of a pixel. */
const CELLS = 96

const vertexSource = (shader: CustomRenderMethodInput['shaderData']) => `#version 300 es
${shader.vertexShaderPrelude}
${shader.define}
in vec2 a_pos;
uniform vec3 u_sun;
out highp vec2 v_uv;
out highp float v_day;
void main() {
  gl_Position = projectTile(a_pos, a_pos);
  // The poles are two rows of vertices past the square's edges.
  v_uv = vec2(a_pos.x / ${EXTENT}.0, clamp(a_pos.y / ${EXTENT}.0, 0.0, 1.0));
  float lng = (v_uv.x - 0.5) * 2.0 * PI;
  float t = exp((0.5 - v_uv.y) * 2.0 * PI);
  vec3 up = vec3(vec2(cos(lng), sin(lng)) * 2.0 * t, t * t - 1.0) / (t * t + 1.0);
  if (a_pos.y < -32767.5) up = vec3(0.0, 0.0, 1.0);
  if (a_pos.y > 32766.5) up = vec3(0.0, 0.0, -1.0);
  v_day = dot(up, u_sun);
}`

const RAD = Math.PI / 180

/**
 * The square as a grid, with a row beyond each edge drawn up to its pole:
 * MapLibre's projection takes these two values of y to mean the poles.
 */
const grid = () => {
  const rows = [-32768, ...Array.from({ length: CELLS + 1 }, (_, y) => (y / CELLS) * EXTENT), 32767]
  const side = CELLS + 1
  const vertices = new Int16Array(rows.flatMap((y) => Array.from({ length: side }, (_, x) => [(x / CELLS) * EXTENT, y]).flat()))
  const faces: number[] = []
  for (let y = 0; y < rows.length - 1; y++) {
    for (let x = 0; x < CELLS; x++) {
      const a = y * side + x
      faces.push(a, a + side, a + 1, a + 1, a + side, a + side + 1)
    }
  }
  return { vertices, indices: new Uint16Array(faces) }
}

export function createWorldLayer(spec: WorldLayer, sun: () => Sun): CustomLayerInterface {
  let vertices: WebGLBuffer | null = null
  let indices: WebGLBuffer | null = null
  let vao: WebGLVertexArrayObject | null = null
  let count = 0
  /** One program per projection: the globe's shader is not the plane's. */
  let programs = new Map<string, { program: WebGLProgram; at: Uniform } | null>()

  const programFor = (gl: GL, shader: CustomRenderMethodInput['shaderData']) => {
    const known = programs.get(shader.variantName)
    if (known !== undefined) return known
    const program = gl.createProgram()
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertexSource(shader)],
      [gl.FRAGMENT_SHADER, `#version 300 es\nprecision highp float;\nin vec2 v_uv;\nin float v_day;\nout vec4 color;\n${spec.fragment}`],
    ] as const) {
      const s = gl.createShader(type)
      if (!s) continue
      gl.shaderSource(s, source)
      gl.compileShader(s)
      gl.attachShader(program, s)
      gl.deleteShader(s)
    }
    // One layout for every program, so one vertex array serves them all.
    gl.bindAttribLocation(program, 0, 'a_pos')
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      // The map without this layer is still the map. Said once, not per frame.
      if (!gl.isContextLost()) console.warn(`[map] ${spec.id} shader`, gl.getProgramInfoLog(program))
      programs.set(shader.variantName, null)
      return null
    }
    const places = new Map<string, WebGLUniformLocation | null>()
    const at: Uniform = (name) => {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name))
      return places.get(name) ?? null
    }
    const made = { program, at }
    programs.set(shader.variantName, made)
    return made
  }

  return {
    id: spec.id,
    type: 'custom',
    renderingMode: '2d',

    // Also after a lost context, when everything made before it is gone.
    onAdd(_map, context) {
      const gl = context as GL
      programs = new Map()
      const mesh = grid()
      count = mesh.indices.length
      vao = gl.createVertexArray()
      gl.bindVertexArray(vao)
      vertices = gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER, vertices)
      gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW)
      gl.enableVertexAttribArray(0)
      gl.vertexAttribPointer(0, 2, gl.SHORT, false, 0, 0)
      indices = gl.createBuffer()
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW)
      gl.bindVertexArray(null)
      spec.add?.(gl)
    },

    render(context, args) {
      const gl = context as GL
      const made = programFor(gl, args.shaderData)
      if (!made) return
      const { program, at } = made
      gl.useProgram(program)
      gl.enable(gl.BLEND)
      if (!spec.prepare(gl, at)) return
      const p = args.getProjectionData({ tileID: WORLD, applyGlobeMatrix: true })
      gl.uniformMatrix4fv(at('u_projection_matrix'), false, p.mainMatrix)
      gl.uniformMatrix4fv(at('u_projection_fallback_matrix'), false, p.fallbackMatrix)
      gl.uniform4f(at('u_projection_tile_mercator_coords'), ...p.tileMercatorCoords)
      gl.uniform4f(at('u_projection_clipping_plane'), ...p.clippingPlane)
      gl.uniform1f(at('u_projection_transition'), p.projectionTransition)
      const { lat, lng } = sun()
      const c = Math.cos(lat * RAD)
      gl.uniform3f(at('u_sun'), c * Math.cos(lng * RAD), c * Math.sin(lng * RAD), Math.sin(lat * RAD))
      gl.bindVertexArray(vao)
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0)
      gl.bindVertexArray(null)
    },

    onRemove(_map, context) {
      const gl = context as GL
      for (const made of programs.values()) if (made) gl.deleteProgram(made.program)
      programs.clear()
      gl.deleteBuffer(vertices)
      gl.deleteBuffer(indices)
      gl.deleteVertexArray(vao)
      spec.remove?.(gl)
    },
  }
}
