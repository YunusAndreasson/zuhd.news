import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from './paths.js'

// The country and article renderers share their rasterizer with each other
// and their globe with Instagram. Invalidate all three on a shared edit.
export function cardVersions(read = file => readFileSync(join(ROOT, file))) {
  const hash = createHash('sha256')
  const add = (file) => {
    const bytes = read(file)
    hash.update(file).update(String(bytes.length)).update(':').update(bytes)
  }
  for (const file of [
    'scripts/lib/og-image.js', 'scripts/lib/share-palette.js', 'scripts/lib/html.js',
    'shared/data/countries-110m.json', 'package-lock.json',
    ...['Regular', 'SemiBold', 'Bold'].map(weight => `scripts/assets/fonts/SourceSans3-${weight}.ttf`),
  ]) add(file)
  const og = hash.copy().digest('hex').slice(0, 16)
  for (const file of ['ig-image', 'font-metrics', 'article']) add(`scripts/lib/${file}.js`)
  return { og, ig: hash.digest('hex').slice(0, 16) }
}

export const CARD_VERSION = cardVersions()
