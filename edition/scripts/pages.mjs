// What the outlets behind the new stories wrote, read once for the steps that need it.
//
//   node scripts/pages.mjs
//
// The newsroom leaves what it read for the same stories in ../.cache/source-pages (scripts/lib/source-pages.js),
// and that is looked at first. Two steps read the pages, side by side and while this one is still at work, so a
// page that is not there is fetched by whoever asks first and the others wait for it. It is kept for two days, also
// when it could not be read, so no outlet is asked twice by one edition. The steps call `outlets` in archive.mjs.
// Exits 0 whatever the outlets answer.
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { take, until } from './ask.mjs'

const KEPT =
  process.env.EDITION_PAGES ||
  fileURLToPath(new URL('../node_modules/.cache/edition-pages/', import.meta.url))
/** The newsroom's own copies, in the same form and under the same names. Read and never written here. */
const OURS =
  process.env.EDITION_SOURCES || fileURLToPath(new URL('../../.cache/source-pages/', import.meta.url))
const HOURS = 48
/** Characters. The newsroom's copies run to 7,500, and a question with a dozen of those would be too long to put. */
const LONGEST = 5000
/** How many pages one process has under way. Reading one takes the processor: on a slow server, of 21 pages 16
 * came through with three at once, 9 with twelve, since the rest ran out of time while they waited their turn. */
const AT_ONCE = 3
/** After this long the page is asked for again rather than waited for. */
const PATIENCE = 40_000
const name = (url) => createHash('sha1').update(url).digest('hex') + '.json'
const copy = (folder, url) => {
  try {
    return JSON.parse(readFileSync(join(folder, name(url)), 'utf8'))
  } catch {
    return null
  }
}
/** What is held of a page: the longest text there is, null if it could not be read lately, undefined if nobody tried. */
const held = (url) => {
  const mine = copy(KEPT, url)
  // A page that could not be read is tried again by the next edition.
  const fresh = Date.now() - mine?.at < (mine?.text ? HOURS : 2) * 3.6e6
  const texts = [copy(OURS, url)?.text, fresh && mine.text].filter((t) => typeof t === 'string' && t)
  const best = texts.sort((a, b) => b.length - a.length)[0]
  return best?.slice(0, LONGEST) ?? (fresh ? null : undefined)
}

let busy = 0
/** The words of one page, or null if it cannot be read. */
export async function page(url, read = fetched) {
  const path = join(KEPT, name(url))
  let locked = 0
  let give = null
  for (;;) {
    const had = held(url)
    if (had !== undefined) return had
    if (busy < AT_ONCE) {
      mkdirSync(KEPT, { recursive: true })
      give = take(path + '.lock', 1)
      locked ||= Date.now()
      if (give || Date.now() - locked > PATIENCE) break
    }
    if (Date.now() > until() - 2000) return null
    await wait(100 + Math.random() * 100)
  }
  busy++
  try {
    // It may have come between the look and the lock.
    const had = held(url)
    if (had !== undefined) return had
    const text = await read(url).catch(() => null)
    try {
      const own = `${path}.${process.pid}`
      writeFileSync(own, JSON.stringify({ url, at: Date.now(), text }))
      renameSync(own, path)
    } catch (error) {
      console.error('  page not kept:', error.message)
    }
    return text
  } finally {
    busy--
    give?.()
  }
}
/** The reader brings a whole browser's document model, so it is loaded only by a step that has a page to read. */
const fetched = async (url) => {
  const { fetchSourceText } = await import('../../scripts/lib/fetch-source-text.js')
  return fetchSourceText(url)
}

if (import.meta.main) {
  const json = (name, or) => {
    try {
      return JSON.parse(readFileSync(new URL(`../src/data/edition/${name}.json`, import.meta.url), 'utf8'))
    } catch {
      return or
    }
  }
  const depth = json('depth', {})
  const charts = json('charts', {})
  const urls = Object.values(json('feed', { categories: {} }).categories)
    .flat()
    .filter((s) => !depth[s.slug]?.standing || !charts[s.slug])
    .flatMap((s) => s.sources.filter((o) => o.url).slice(0, 4))
    .map((o) => o.url)
  const all = [...new Set(urls)]
  const texts = await Promise.all(all.map((url) => page(url).catch(() => null)))
  try {
    for (const file of readdirSync(KEPT))
      if (Date.now() - statSync(join(KEPT, file)).mtimeMs > HOURS * 3.6e6) rmSync(join(KEPT, file))
  } catch {}
  console.log(`Pages: ${texts.filter(Boolean).length} of ${all.length} could be read.`)
  // A connection that was given up on must not hold the edition back.
  process.exit(0)
}
