import { hash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, utimesSync, writeFileSync } from 'node:fs'

// Keep the existing map cache when introducing additional image sizes.
const KEEP = 'node_modules/.cache/edition-maps'
export const cached = async (key: unknown[], make: () => Promise<Buffer>) => {
  const path = KEEP + '/' + hash('sha1', JSON.stringify([VERSION, ...key])) + '.webp'
  try {
    const image = readFileSync(path)
    // scripts/publish.mjs throws out what no build has used for a week.
    utimesSync(path, new Date(), new Date())
    return image
  } catch {
    mkdirSync(KEEP, { recursive: true })
    const image = await make()
    // A build that is stopped must not leave half a picture for the next one.
    writeFileSync(path + '.tmp', image)
    renameSync(path + '.tmp', path)
    return image
  }
}

export const webp = (data: Buffer) =>
  new Response(new Uint8Array(data), { headers: { 'content-type': 'image/webp' } })
/** Raise it when the colours or the relief change. */
const VERSION = 5
