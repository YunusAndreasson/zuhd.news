// Keep the standalone image address available to existing readers.
import sharp from 'sharp'
import { webp } from '../../lib/images'
import { worldMap } from '../../lib/geo'
import { WORLD } from '../../lib/size'

export const GET = async () => {
  const [w, h] = WORLD
  const { ball, shapes } = worldMap(w, h)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 2}" height="${h * 2}" viewBox="0 0 ${w} ${h}">
    <path d="${ball}" fill="#e1ebf2"/>
    <path d="${shapes.map((c) => c.d).join('')}" fill="#e2e0d9" stroke="#a8a292" stroke-width=".7"/>
  </svg>`
  return webp(await sharp(Buffer.from(svg)).webp().toBuffer())
}
