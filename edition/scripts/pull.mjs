// Take what the newsroom has just published and make it this edition's input.
//
//   node scripts/pull.mjs                      from zuhd.news, for working on the design
//   node scripts/pull.mjs --from ../dist/api   from the build a cycle has just made
//
// The feed is the edition: without a good one this exits 1 and the last
// edition's files stay as they were. Every other dataset is optional. If one is
// missing or malformed its last good copy is kept, and the page prints that
// copy's own date.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { standing } from './last.mjs'

const flag = process.argv.indexOf('--from')
const from = flag > 0 ? process.argv[flag + 1] : process.env.EDITION_API || 'https://zuhd.news/api'
const out = fileURLToPath(new URL('../src/data/edition/', import.meta.url))
mkdirSync(join(out, 'metric'), { recursive: true })

const read = async (path) => {
  if (!/^https?:/.test(from)) return JSON.parse(readFileSync(join(from, path), 'utf8'))
  const res = await fetch(`${from}/${path}`, { signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw Error('HTTP ' + res.status)
  return res.json()
}
const list = (key) => (d) => Array.isArray(d?.[key]) && d[key].length > 0

// What each dataset must hold to replace the copy before it.
const DATASETS = {
  trends: list('indicators'),
  markets: list('exchanges'),
  companies: list('companies'),
  chokepoints: list('chokepoints'),
  'ai-models': list('labs'),
  conflict: list('events'),
  ipc: list('totals'),
  genocide: list('situations'),
  // An empty list is a real answer here: no alerts.
  gdacs: (d) => Array.isArray(d?.alerts),
  analysis: (d) => !!d?.items,
  map: list('points'),
  'map-leads': (d) => !!d?.leads,
  // Official counts the newsroom has charted under a story.
  records: list('records'),
  // Runs and jumps in the markets, with what was happening at the time. None is a real answer.
  'market-signals': (d) => Array.isArray(d?.signals),
  outbreak: (d) => Array.isArray(d?.zones),
  volcanoes: (d) => Array.isArray(d?.volcanoes),
}
const save = (name, data) => {
  const path = join(out, name + '.json')
  writeFileSync(path + '.tmp', JSON.stringify(data))
  renameSync(path + '.tmp', path)
}

const feed = await read('feed.json').catch((error) => ({ error }))
const stories = Object.values(feed.categories ?? {}).flat()
const usable = stories.filter((s) => s.slug && s.title && s.date && s.sentences?.length && s.sources?.length)
if (!usable.length || !Date.parse(feed.generated)) {
  console.error('No usable feed from', from, feed.error?.message ?? '', '— the last edition stands.')
  process.exit(1)
}

const last = (name) => {
  try {
    return JSON.parse(readFileSync(join(out, name + '.json'), 'utf8'))
  } catch {
    return {}
  }
}
const kept = []
/** The day's spoken briefing, kept as the one file the page plays. */
const listen = async () => {
  const root = from.replace(/\/api\/?$/, '')
  const get = async (path) => {
    if (!/^https?:/.test(root)) return readFileSync(join(root, path))
    const res = await fetch(`${root}/${path}`, { signal: AbortSignal.timeout(60_000) })
    if (!res.ok) throw Error('HTTP ' + res.status)
    return Buffer.from(await res.arrayBuffer())
  }
  try {
    const meta = JSON.parse(await get('audio/briefing-meta.json'))
    if (!/^\d{4}-\d\d-\d\d$/.test(meta.date) || !(meta.duration > 0)) throw Error('unexpected shape')
    const file = await get(`audio/briefing-${meta.date}.mp3`)
    const folder = fileURLToPath(new URL('../public/audio/', import.meta.url))
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'briefing.mp3.tmp'), file)
    renameSync(join(folder, 'briefing.mp3.tmp'), join(folder, 'briefing.mp3'))
    save('briefing', { date: meta.date, seconds: meta.duration })
  } catch (error) {
    kept.push(`briefing (${error.message})`)
  }
}
const pull = async (name, good) => {
  try {
    const data = await read(name + '.json')
    if (!good(data)) throw Error('unexpected shape')
    if (name === 'ipc') data.totals = standing(last('ipc').totals, data.totals, new Date(feed.generated))
    save(name, data)
    return data
  } catch (error) {
    kept.push(`${name} (${error.message})`)
    return null
  }
}
await Promise.all([listen(), ...Object.entries(DATASETS).map(([name, good]) => pull(name, good))])
const metrics = JSON.parse(readFileSync(new URL('./metrics.json', import.meta.url), 'utf8'))
await Promise.all(metrics.map((key) => pull('metric/' + key, (d) => !!d?.values && d.total > 0)))

// What the later steps write must be there to build, even if it says nothing yet.
for (const name of [
  'edit',
  'depth',
  'events',
  'charts',
  'question',
  'since',
  'record',
  'mended',
  'cited',
  'corrections',
  'learn',
])
  try {
    JSON.parse(readFileSync(join(out, name + '.json'), 'utf8'))
  } catch {
    save(name, {})
    kept.push(`${name} (was unreadable, starts empty)`)
  }

// The feed goes last: a new feed on disk means the rest is in place.
save('feed', feed)
console.log(
  `Edition ${feed.generated}: ${usable.length} stories.`,
  kept.length ? 'Kept the last copy of: ' + kept.join(', ') : 'Every dataset is new.',
)
