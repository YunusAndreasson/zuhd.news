import { hash } from 'node:crypto'
import { cached } from './images'
import sharp from 'sharp'
import { MAP } from './size'
import type { frame } from './map'

// Natural Earth's shaded relief with ocean floor, in the public domain, as one
// grey picture of the whole globe. Read once and bent to each map's projection.
const W = 16200
const H = 8100
let relief: Promise<Buffer> | undefined
const load = () => (relief ??= sharp('assets/relief.webp').extractChannel(0).raw().toBuffer())

// Keep the sea flat and the relief faint. Ink, labels and data sit above this wash.
const home = [216, 208, 186]
const away = [237, 234, 226]
const water = [225, 235, 242]

type Frame = ReturnType<typeof frame>
export const paint = (map: Frame) => {
  const spot = [map.projection.scale(), map.projection.translate(), map.projection.rotate(), ...MAP]
  return cached([spot, map.home], () => render(map, ...MAP))
}

// Borders and rivers are fixed at each resolution. Text and markers remain live SVG.
export const composite = async (map: Frame, width: number, rivers: boolean) => {
  const terrain = await paint(map)
  const height = Math.round((width * MAP[1]) / MAP[0])
  const borders = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${MAP.join(' ')}" fill="none" stroke-linejoin="round">
    ${rivers ? `<path d="${map.rivers}" stroke="#7ea9c4" stroke-width="1.6" opacity=".65"/>` : ''}
    <path d="${map.edges}" stroke="#a8a292" stroke-width="1.6" opacity=".8"/>
    <path d="${map.home}" stroke="#4a463a" stroke-width="2.7"/>
  </svg>`
  return cached(['composite', hash('sha256', terrain), borders], () =>
    sharp(terrain)
      .resize(width)
      .composite([{ input: Buffer.from(borders) }])
      .webp({ quality: 86 })
      .toBuffer(),
  )
}

const render = async (map: Frame, width: number, height: number) => {
  const data = await load()
  const mask = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#000"/><path d="${map.land}" fill="#0f0"/><path d="${map.home}" fill="#f00"/><path d="${map.lakes}" fill="#000"/></svg>`,
    ),
  )
    .removeAlpha()
    .raw()
    .toBuffer()
  const read = (x: number, y: number) => data[Math.min(H - 1, Math.max(0, y)) * W + (((x % W) + W) % W)]
  const out = Buffer.alloc(width * height * 3)
  // Mercator keeps longitude and latitude apart, so a row and a column are each worked out once.
  const lngs = Array.from({ length: width }, (_, x) => map.projection.invert!([x, height / 2])![0])
  for (let y = 0; y < height; y++) {
    const lat = map.projection.invert!([width / 2, y])![1]
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3
      const focus = mask[i] / 255
      const other = mask[i + 1] / 255
      const sea = Math.max(0, 1 - focus - other)
      if (sea === 1) {
        out.set(water, i)
        continue
      }
      const lng = lngs[x]
      const [px, py] = [((lng + 180) / 360) * W - 0.5, ((90 - lat) / 180) * H - 0.5]
      const [ix, iy] = [Math.floor(px), Math.floor(py)]
      const [fx, fy] = [px - ix, py - iy]
      const v =
        (read(ix, iy) * (1 - fx) + read(ix + 1, iy) * fx) * (1 - fy) +
        (read(ix, iy + 1) * (1 - fx) + read(ix + 1, iy + 1) * fx) * fy
      const shade = Math.max(-18, Math.min(12, (v - 178) * 0.19))
      for (let k = 0; k < 3; k++) {
        out[i + k] = Math.round((home[k] + shade) * focus + (away[k] + shade * 0.55) * other + water[k] * sea)
      }
    }
  }
  return sharp(out, { raw: { width, height, channels: 3 } })
    .webp({ quality: 80 })
    .toBuffer()
}
