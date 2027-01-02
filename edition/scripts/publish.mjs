// One command from the newsroom's fresh data to a finished edition, which never makes things worse.
//
//   node scripts/publish.mjs                                     from zuhd.news into dist/
//   node scripts/publish.mjs --over ../dist --out ../.cache/site        laid over the present site's build
//   node scripts/publish.mjs --reuse --over ../dist --out ../.cache/site  the last good edition over it, and no new one
//
//   --minutes <n>   the most the whole run may take. Steps get what the build and the checks leave of it.
//   --from <api>    where pull reads; ../dist/api when --over is ../dist
//   --skip-steps    build and check the saved data, without pulling or asking a model
//   --skip-speed    publish without opening the pages on a slow phone first
//   --dry           print the plan and stop
//
// Every step begins as soon as those it names are done. Only pull and build must succeed. Any other step can fail
// or run out of time, and its last good data stands. The result is checked before it takes the place of the
// folder at --out. When anything goes wrong that folder stays as it was and this exits 1. With --over, a failed
// edition must not hold back the apps' data: the last good one goes over the new build, and it exits 0.
//
// A run that makes an edition writes what came of it to node_modules/.cache/edition-report.json. In the folder at
// --out of a run with --over, every file is the very file of the build or of the edition under a second name, so
// that it takes no room: remove or replace files there, but never write into one.
import { spawn } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  globSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statfsSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { take } from './ask.mjs'
import { callsOf, contents, DATA, load, storiesOf, summary } from './report.mjs'

/**
 * @typedef {object} Step
 * @property {string} name
 * @property {number} minutes the most it may take
 * @property {string[]} command
 * @property {string[]} [after] the steps it needs, whatever came of them
 * @property {boolean} [needed] without it there is no edition
 * @property {number} [usual] seconds, to leave room for the proof-reader when time is short
 * @property {boolean} [waits] others wait for it, so it goes first for a place to ask a model
 * @property {boolean} [spare] worth doing while the others are at work, and dropped when they are done
 * @property {boolean} [last] begins when all others are done, and is kept for the end
 */
/** @returns {Step} */
const step = (name, minutes, usual, after, more) => ({
  name,
  minutes,
  usual,
  after,
  command: ['node', `scripts/${name}.mjs`],
  ...more,
})
const ASTRO = ['node_modules/.bin/astro', 'build']
const WAITED = { waits: true }
/**
 * What each step needs. A step that reads a file while another may be writing it is told so in its own head, and
 * publish.test.mjs holds this list against what the steps read and write.
 * @type {Step[]}
 */
export const STEPS = [
  step('pull', 5, 5, [], { needed: true }),
  step('ai', 4, 5, []),
  step('pages', 3, 20, ['pull']),
  step('edit', 10, 35, ['pull'], WAITED),
  step('depth', 10, 60, ['pull'], WAITED),
  step('chart', 8, 60, ['pull']),
  step('learn', 10, 90, ['pull']),
  step('record', 10, 60, ['pull']),
  step('ahead', 10, 60, ['pull']),
  step('since', 8, 45, ['edit'], WAITED),
  step('event', 10, 45, ['edit', 'depth'], WAITED),
  // It mends what the four before it wrote, so nothing that prints from them may be made before it.
  step('proof', 10, 50, ['edit', 'depth', 'event', 'since'], WAITED),
  step('question', 14, 120, ['proof'], WAITED),
  // The pages once for nothing, while the processors are idle: the maps of the new stories are then painted.
  {
    name: 'maps',
    minutes: 15,
    after: ['edit'],
    spare: true,
    command: ['nice', '-n', '15', ...ASTRO],
  },
  step('cited', 3, 5, [], { last: true }),
]
/** No sentence should be printed unread, so those before this one end in time for it. */
const GUARD = 'proof'
/** @type {Step} */
const BUILD = { name: 'build', minutes: 15, needed: true, command: ASTRO }
/** Opens the built pages on a slow phone. Exits 1 over a budget, and 2 where it cannot measure. @type {Step} */
const SPEED = { name: 'speed', minutes: 5, command: ['node', 'scripts/perf.mjs'] }
/** Seconds each part of the end takes on a small server, until it has been timed there. */
const UNTIMED = { build: 150, check: 5, speed: 90, overlay: 20 }
/** The same for a build that has every map still to paint. */
const UNPAINTED = 600
const MAPS = 'edition-maps'
/** Megabytes. An edition writes about 250 while it is made, and the newsroom needs the same disk. */
const LEAST_FREE = 600
// Cloudflare Pages takes no more files than this in one deploy.
const MOST_FILES = 20_000

// The only pages of the present site that an edition may take the place of. Everything else there is
// read by released apps, widgets, feeds or old links, and is copied as it is.
export const REPLACES = [
  /^index\.html$/,
  /^404\.html$/,
  /^(about|contact|privacy)\.html$/,
  /^favicon\.svg$/,
  /^a\/[^/]+\.html$/,
  /^country\/[^/]+\.html$/,
]
// Answered by functions or read by the apps, so an edition may not even add to them.
export const RESERVED =
  /^(api|s|c|e|t|day|basemap|islands|app-preview|\.well-known|functions)\/|^(explore|subjects|get|mcp|globe)\.html$|^(feed|sitemap|news-sitemap)\.xml$|^(robots|llms)\.txt$|^_(headers|redirects|routes\.json|worker\.js)$/
/** Where the present front page is kept, since shared links (/s/{slug}) open a story on its map. */
const GLOBE = 'globe.html'

const files = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => relative(dir, join(f.parentPath, f.name)))
    .sort()

const decode = (text) =>
  text
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(
      /&(quot|apos|lt|gt|nbsp);/g,
      (_, n) => ({ quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' })[n],
    )
    .replaceAll('&amp;', '&')
/** What a reader sees of some HTML, near enough to compare. */
const words = (html) =>
  decode(html.replace(/<(script|style|head)\b.*?<\/\1>/gs, ' ').replace(/<[^>]+>/g, ' '))
    .replaceAll('\u2060', '')
    .replace(/\s+/g, ' ')
    .trim()

/** Everything wrong with a finished edition. With the feed it was made from, every story there needs a page. */
export function inspect(dir, feed) {
  const faults = []
  const page = (path) => {
    const file = join(dir, path)
    return existsSync(file) ? readFileSync(file, 'utf8') : ''
  }
  const front = page('index.html')
  if (!front) return ['there is no front page']
  let headlines = []
  try {
    headlines = JSON.parse(front.match(/<script id="headlines"[^>]*>(.*?)<\/script>/s)[1])
  } catch {}
  const h1 = words(front.match(/<h1\b.*?<\/h1>/s)?.[0] ?? '')
  const lead = words(headlines[0]?.title ?? '')
  if (!lead) faults.push('the front page lists no stories')
  else if (h1 !== lead) faults.push(`the front page leads with "${h1}", not "${lead}"`)

  const slugs = new Set([
    ...headlines.map((s) => s.href.replace(/^\/a\//, '')),
    ...storiesOf(feed).map((s) => s.slug),
  ])
  for (const slug of slugs)
    if (!existsSync(join(dir, 'a', slug + '.html'))) faults.push(`no page for the story ${slug}`)

  for (const file of files(dir)) {
    if (!statSync(join(dir, file)).size) faults.push(`/${file} is an empty file`)
    else if (file.endsWith('.html')) {
      const html = page(file)
      if (!html.includes('</html>') || !/<h1\b/.test(html) || words(html).length < 100)
        faults.push(`/${file} is an empty or unfinished page`)
    } else if (file.endsWith('.json')) {
      try {
        JSON.parse(page(file))
      } catch {
        faults.push(`/${file} is not JSON`)
      }
    } else if (file.endsWith('.xml') && !/<\/(urlset|sitemapindex|feed|rss)>\s*$/.test(page(file)))
      faults.push(`/${file} is an unfinished feed or sitemap`)
  }
  return [
    ...faults,
    ...deadLinks(dir).filter(
      (f) => !/ to \/(feed\.xml|about|privacy|contact|get|mcp|explore|subjects|(day|t|c|e)\/[^,]*),/.test(f),
    ),
  ]
}
/** Addresses on the front page that nothing answers. Above, those which only the present site has are let through. */
function deadLinks(dir) {
  const faults = []
  const front = readFileSync(join(dir, 'index.html'), 'utf8')
  const body = front.replace(/<script\b[^>]*>.*?<\/script>/gs, (s) => s.slice(0, s.indexOf('>') + 1))
  const links = [...body.matchAll(/\s(?:href|src|poster)="(\/(?!\/)[^"]*)"/g)].map((m) => m[1])
  for (const [, set] of body.matchAll(/\ssrcset="([^"]*)"/g))
    links.push(...set.split(', ').map((s) => s.trim().split(' ')[0]))
  for (const link of new Set(links.map((l) => decodeURI(decode(l)).replace(/[?#].*$/, ''))))
    if (!served(dir, link)) faults.push(`the front page links to ${link}, which is not there`)
  return faults
}
/** The file the host answers an address with. */
function served(dir, path) {
  const at = join(dir, path)
  return [at, at.replace(/\/$/, '') + '.html', join(at, 'index.html')].find(
    (f) => existsSync(f) && statSync(f).isFile(),
  )
}

/** Whether an edition can go over this build at all, asked before any work is done. */
function ready(site) {
  for (const file of ['index.html', 'api/feed.json', '_headers'])
    if (!existsSync(join(site, file)))
      throw Error(`${site} is not a finished build of the present site: no ${file}`)
  // The function behind shared links fills in the front page. With an edition there, it would open the wrong one.
  const shared = join(dirname(site), 'functions/s/[slug].js')
  if (existsSync(shared) && !readFileSync(shared, 'utf8').includes(`'/${GLOBE}'`))
    throw Error(`shared links would break: ${shared} must fetch '/${GLOBE}' in place of '/index.html'`)
}
/**
 * Give a file a second name. Both are then one file, which takes no room and no time, and removing or replacing
 * one of them leaves the other. Where the disk cannot do that it is copied.
 */
const link = (from, to) => {
  mkdirSync(dirname(to), { recursive: true })
  try {
    linkSync(from, to)
  } catch (error) {
    if (!['EXDEV', 'EPERM', 'EMLINK', 'ENOTSUP'].includes(error.code)) throw error
    copyFileSync(from, to)
  }
}
/** Lay an edition over the present site, in a new folder. Returns the pages it took the place of. */
function overlay(edition, site, to) {
  const present = files(site)
  const there = new Set(present)
  const pages = files(edition)
  const replaced = pages.filter((file) => there.has(file))
  const barred = pages.filter(
    (file) =>
      RESERVED.test(file) ||
      (there.has(file)
        ? !REPLACES.some((r) => r.test(file))
        : there.has(file.replace(/\.html$/, '/index.html'))),
  )
  if (barred.length) throw Error('the edition would overwrite protected paths: ' + barred.join(', '))
  const gone = new Set(replaced)
  for (const file of pages) link(join(edition, file), join(to, file))
  // Nothing is ever written over: a name that is taken already stops it here.
  for (const file of present) if (!gone.has(file)) link(join(site, file), join(to, file))
  link(join(site, 'index.html'), join(to, GLOBE))
  for (const file of present) {
    if (gone.has(file)) continue
    const [was, is] = [join(site, file), join(to, file)]
    const [a, b] = [statSync(was), statSync(is, { throwIfNoEntry: false })]
    if (!b || (a.ino !== b.ino && !readFileSync(was).equals(readFileSync(is))))
      throw Error('a protected path changed: ' + file)
  }
  const total = files(to).length
  if (total > MOST_FILES) throw Error(`${total} files, and the host takes ${MOST_FILES}`)
  return replaced
}

const clear = (dir) => rmSync(dir, { recursive: true, force: true })
/** Put a finished folder in place, and the one before it at <out>.previous. If that fails halfway, it goes back. */
function swap(next, out) {
  const previous = out + '.previous'
  clear(previous)
  if (existsSync(out)) renameSync(out, previous)
  try {
    renameSync(next, out)
  } catch (error) {
    if (existsSync(previous)) renameSync(previous, out)
    throw error
  }
}

/** Written beside and moved into place, so that nobody reads half of it. */
const write = (path, data) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path + '.tmp', data)
  renameSync(path + '.tmp', path)
}

/**
 * The whole run. Throws when nothing was published.
 * @param {{ root: string, out: string, over?: string, from?: string, steps?: Step[], build?: Step,
 *   speed?: Step | null, minutes?: number, skipSteps?: boolean, reuse?: boolean, dry?: boolean,
 *   log?: (line: string) => void }} options
 */
export async function publish(options) {
  const { root, out, build = BUILD, speed = SPEED, log = console.log } = options
  const over = options.over && resolve(options.over)
  const from = options.from ? resolveApi(options.from) : over && join(over, 'api')
  const next = out + '.next'
  // Laid over the present site, the edition itself is kept beside it, for --reuse.
  const own = over ? out + '.edition' : out
  const steps = options.reuse || options.skipSteps ? [] : (options.steps ?? STEPS)
  const began = Date.now()
  const end = options.minutes ? began + options.minutes * 60_000 : Infinity
  if (options.reuse && !over) throw Error('--reuse needs --over')
  if (over && (out === over || out.startsWith(over + '/') || over.startsWith(out + '/')))
    throw Error('--out and --over must be separate folders')
  if (out === root || root.startsWith(out + '/')) throw Error('--out would replace the project')

  const cache = join(root, 'node_modules/.cache')
  const timings = join(cache, 'edition-times.json')
  const timed = load(timings, {})
  const painted = existsSync(join(cache, MAPS))
  /** Milliseconds to keep for a part of the end: what it took last time here, and half as much again. */
  const room = (name) => 1500 * (timed[name] ?? (name === 'build' && !painted ? UNPAINTED : UNTIMED[name]))
  /** For what the run only notes for itself. A full disk must not keep the last good edition from its place. */
  const quietly = (work) => {
    try {
      return work()
    } catch (error) {
      log(`  ${error.message}`)
    }
  }
  const time = (name, since) => {
    timed[name] = Math.round((Date.now() - since) / 100) / 10
    quietly(() => write(timings, JSON.stringify(timed)))
  }
  /** To lay the last good edition over the build, should the new one fail. */
  const fallback = over && existsSync(own) ? room('check') + room('overlay') : 0
  const finish =
    room('build') +
    room('check') +
    (speed ? room('speed') : 0) +
    (over ? room('overlay') : 0) +
    fallback +
    15_000
  const halt = end - finish

  if (options.dry) {
    for (const s of steps)
      log(
        `${s.name.padEnd(9)}${s.needed ? 'needed' : 'optional'}, ${s.minutes} min, ${s.last ? 'after all others' : s.after?.length ? 'after ' + s.after.join(', ') : 'at once'}`,
      )
    if (options.minutes && steps.length)
      log(`the steps end after ${Math.max(0, (halt - began) / 60_000).toFixed(1)} of ${options.minutes} min`)
    log(options.reuse ? `reuse ${own}` : `${build.name} (needed, ${build.minutes} min) into ${next}`)
    log('check the front page, every story, feeds and links')
    if (speed && !options.reuse)
      log(`${speed.name} (${speed.minutes} min): keep the last one if over a budget`)
    if (over) log(`lay it, or the last good edition if anything failed, over ${over}`)
    log(`put it at ${out}`)
    return
  }

  mkdirSync(cache, { recursive: true })
  const lock = join(cache, 'edition-publish.lock')
  const unlock = take(lock, 360)
  if (!unlock) throw Error(`another run is at work (process ${Number.parseInt(readFileSync(lock, 'utf8'))})`)
  const calls = join(cache, 'edition-calls.jsonl')
  const published = join(cache, 'edition-published.json')
  const report = {
    edition: null,
    began: new Date(began).toISOString(),
    seconds: 0,
    outcome: 'failed',
    why: 'it was ended before it was done',
    steps: [],
    calls: { count: 0, in: 0, out: 0, usd: 0 },
    made: {},
    missing: [],
  }
  /** Nothing is made with --reuse, so the report on the last making stands. */
  const tell = (more) => {
    if (options.reuse) return
    Object.assign(report, more, { seconds: Math.round((Date.now() - began) / 1000) })
    quietly(() => write(join(cache, 'edition-report.json'), JSON.stringify(report, null, 1)))
  }
  tell({})
  const running = new Set()
  /** Whether the steps are over, and what is still at work is dropped. */
  let closed = false
  const clean = () => {
    for (const dir of [next, next + '.edition', next + '.maps']) clear(dir)
  }
  const stop = () => {
    for (const child of running) kill(child)
    tell({ why: 'it was told to stop', calls: callsOf(calls, began).calls })
    clean()
    unlock()
    console.error('Stopped. The last edition stands.')
    process.exit(1)
  }
  process.once('SIGINT', stop).once('SIGTERM', stop)
  const full = join(cache, 'edition-publish.log')
  quietly(() => writeFileSync(full, ''))
  const line = (name, since, outcome) =>
    log(`${name.padEnd(9)}${((Date.now() - since) / 1000).toFixed(1).padStart(7)} s  ${outcome}`)

  /** One step in a process group of its own, so that its time limit also ends what it started. */
  const run = async (
    { name, command, minutes, needed, spare },
    { extra = [], env = {}, by = Infinity } = {},
  ) => {
    const since = Date.now()
    const limit = Math.max(0, Math.min(minutes * 60_000, by - since))
    const { code, text, late } = await new Promise((done) => {
      let text = ''
      let late = false
      const child = spawn(command[0], [...command.slice(1), ...extra], {
        cwd: root,
        detached: true,
        env: { ...process.env, ...env },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      running.add(child)
      const timer = setTimeout(() => ((late = true), kill(child)), limit)
      for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => (text += d))
      child.on('error', (error) => (text += error.message))
      // A process left holding the output would keep "close" waiting, so the group goes when the step does.
      child.on('exit', () => kill(child))
      child.on('close', (code) => (clearTimeout(timer), running.delete(child), done({ code, text, late })))
    })
    quietly(() => writeFileSync(full, `== ${name}\n${text}\n`, { flag: 'a' }))
    const ok = code === 0
    const said = text.trim().split('\n').at(-1).trim().slice(0, 160)
    const how = ok
      ? 'ok'
      : late
        ? `stopped after ${Math.round(limit / 1000)} s`
        : closed
          ? 'ended with the others'
          : 'failed'
    line(name, since, how + (said && !(closed && !ok) ? ': ' + said : ''))
    report.steps.push({
      name,
      seconds: Math.round((Date.now() - since) / 100) / 10,
      // A spare one that is dropped has done what it could.
      ok: ok || !!(spare && closed),
      said: ok ? said : `${how}${said && ': ' + said}`,
    })
    if (ok || !needed) return { code, late, text }
    if (name === build.name) log(text.trim().split('\n').slice(-20).join('\n'))
    throw Error(name + (late ? ' ran out of time' : ' failed'))
  }

  // The last good copy of every data file. Steps write a whole file at once, but one may be stopped or go wrong.
  const good = new Map()
  const mend = () => {
    for (const file of json(root)) {
      const { mtimeMs, size } = statSync(file)
      const stamp = `${mtimeMs} ${size}`
      if (good.get(file)?.stamp === stamp) continue
      try {
        const data = readFileSync(file)
        JSON.parse(data)
        good.set(file, { stamp, data })
      } catch {
        write(file, good.get(file)?.data ?? '{}')
        good.delete(file)
        log(`  ${relative(root, file)} was unreadable, its last copy is back`)
      }
    }
  }
  const usual = (s) => (s.usual ?? 30) * 1000
  /** The usual time from the end of this step to the end of the proof-reader, or 0 if it does not wait for it. */
  const way = (name) =>
    Math.max(
      0,
      ...steps
        .filter((s) => s.after?.includes(name))
        .map((s) => (s.name === GUARD ? usual(s) : way(s.name) && way(s.name) + usual(s))),
    )
  /** When a step has to be done: with the rest, or early enough for the proof-reader, or after its fair share. */
  const due = (s) => {
    const now = Date.now()
    if (s.last) return Math.max(halt, now) + 15_000
    if (s.needed) return Math.max(halt, began + 60_000)
    const rest = way(s.name)
    return rest && halt < Infinity
      ? Math.max(halt - rest, now + ((halt - now) * usual(s)) / (usual(s) + rest))
      : halt
  }
  const told = new Map()
  const one = async (s) => {
    if (closed) return
    const by = due(s)
    // What could only be cut off is not begun.
    if (by - Date.now() < 15_000 && !s.needed && !s.last) {
      if (s.spare) return
      const said = 'not begun, there was no time left'
      line(s.name, Date.now(), said)
      report.steps.push({ name: s.name, seconds: 0, ok: false, said })
      return
    }
    const until = Math.min(by, Date.now() + s.minutes * 60_000)
    const { text } = await run(s, {
      extra: s.name === 'pull' && from ? ['--from', from] : s.spare ? ['--outDir', next + '.maps'] : [],
      by,
      env: {
        // A little less than it has, so that it can save and end by itself.
        EDITION_UNTIL: String(Math.round(until - Math.min(10_000, (until - Date.now()) / 10))),
        EDITION_CALLS_LOG: calls,
        ...(!s.waits && { EDITION_LEAVE: '3' }),
      },
    })
    told.set(s.name, text)
    mend()
  }
  /** Every step as soon as those it needs are done, whatever came of them. */
  const work = async () => {
    mend()
    const begun = new Map()
    const begin = (s) => {
      const first = steps.filter((t) => (s.last ? !t.last && !t.spare : s.after?.includes(t.name)))
      if (!begun.has(s))
        begun.set(
          s,
          Promise.all(first.map(begin)).then(() => one(s)),
        )
      return begun.get(s)
    }
    const all = steps.map(begin)
    for (const s of all) s.catch(() => {})
    try {
      await Promise.all(all.filter((_, i) => !steps[i].spare))
    } finally {
      // Also when a needed one has failed: nothing may be written after this.
      closed = true
      for (const child of running) kill(child)
      await Promise.allSettled(all)
      clear(next + '.maps')
    }
  }

  const old = new Set(
    load(published, {})[own]?.slugs ?? storiesOf(load(join(root, DATA, 'feed.json'), {})).map((s) => s.slug),
  )
  try {
    // A machine that stopped between two renames has no folder in place.
    for (const dir of new Set([out, own]))
      if (!existsSync(dir) && existsSync(dir + '.previous')) renameSync(dir + '.previous', dir)
    clean()
    if (over) ready(over)
    const { bavail, bsize } = statfsSync(cache)
    const free = Math.round((bavail * bsize) / 1e6)
    mkdirSync(dirname(out), { recursive: true })
    const made = over ? next + '.edition' : next
    const pass = (faults) => {
      if (!faults.length) return
      for (const fault of faults.slice(0, 20)) log('  ' + fault)
      throw Error(`the check found ${faults.length} faults`)
    }
    const pages = () => files(made).filter((f) => f.endsWith('.html'))
    const checked = (feed) => {
      const since = Date.now()
      pass(inspect(made, feed))
      line('check', since, `ok: ${pages().length} pages`)
      time('check', since)
    }

    /** A new edition in the staging folder, or an error. */
    const make = async () => {
      if (free < LEAST_FREE) throw Error(`only ${free} MB are free on the disk`)
      await work()
      // The feed as it was when the build began, in case it changes meanwhile.
      const feed = JSON.parse(readFileSync(join(root, DATA, 'feed.json'), 'utf8'))
      const {
        edition = feed.generated ?? null,
        made: has = {},
        front,
        missing = ['a look at what it has'],
      } = quietly(() => contents(root, old)) ?? {}
      const asked = callsOf(calls, began)
      const broken = report.steps
        .filter((s) => !s.ok && !steps.find((t) => t.name === s.name)?.spare)
        .map((s) => `${s.name}: ${s.said}`)
      // Every dataset that pull could not have anew.
      const stale = /Kept the last copy of: (.*)/.exec(told.get('pull') ?? '')
      tell({
        edition,
        made: has,
        front,
        missing: [...missing, ...broken, ...(stale ? [`new data for ${stale[1]}`] : []), ...asked.missing],
        calls: asked.calls,
      })
      // Only an edition laid over the live site may be found by search engines.
      const since = Date.now()
      const by = end - fallback - room('check') - (over ? room('overlay') : 0)
      try {
        await run(build, { extra: ['--outDir', made], env: over ? { EDITION_LIVE: '1' } : {}, by })
        time('build', since)
      } catch (error) {
        // One that was too slow gets more of the next run.
        if (/out of time/.test(error.message)) time('build', since)
        throw error
      }
      checked(feed)
      if (!speed) return
      const unmeasured = (why) => {
        log(`  the speed was not judged: ${why}`)
        report.missing.push(`the speed was not judged: ${why}`)
      }
      // Measured again before an edition is given up for it: the machine may have been busy.
      for (const last of [false, true]) {
        const left = end - fallback - (over ? room('overlay') : 0)
        if (left - Date.now() < 1000 * (timed.speed ?? UNTIMED.speed))
          return unmeasured(
            last ? 'over a budget once, and no time to measure again' : 'there was no time left',
          )
        const since = Date.now()
        const { code, late, text } = await run(speed, { extra: ['--dir', made], by: left })
        if (code < 2 || late) time('speed', since)
        if (code === 0) return
        if (code !== 1 || late) return unmeasured(late ? 'it took too long' : 'it could not be measured')
        if (!last) continue
        for (const row of text.split('\n').filter((l) => l.endsWith('OVER'))) log('  ' + row)
        throw Error('the pages are too slow')
      }
    }
    /** The last good edition in the staging folder. */
    const recall = () => {
      if (!existsSync(own)) throw Error('there is no last good edition at ' + own)
      clear(made)
      for (const file of files(own)) link(join(own, file), join(made, file))
      checked()
    }
    const lay = () => {
      const since = Date.now()
      const replaced = overlay(made, over, next)
      pass(deadLinks(next))
      line('overlay', since, `ok: ${replaced.length} pages replace the present ones`)
      time('overlay', since)
      const single = replaced.filter((f) => !f.includes('/'))
      for (const folder of ['a', 'country']) {
        const inside = replaced.filter((f) => f.startsWith(folder + '/'))
        if (inside.length) single.push(`${folder}/ (${inside.length})`)
      }
      log(`  replaced: ${single.join(', ')}; the old front page is at /${GLOBE.replace('.html', '')}`)
      quietly(() => writeFileSync(full, `== replaced\n${replaced.join('\n')}\n`, { flag: 'a' }))
    }

    let failure
    if (options.reuse) {
      recall()
      lay()
    } else
      try {
        await make()
        if (over) lay()
      } catch (error) {
        if (!over || !existsSync(own)) throw error
        failure = error.message
        log(`No new edition: ${failure}. The last good one goes over the new build.`)
        clear(next)
        recall()
        lay()
      }
    const count = pages().length
    swap(next, out)
    // It is in its place. What goes wrong after this is no reason to call it failed.
    quietly(() => {
      const editions = load(published, {})
      if (failure) {
        const { edition = null, made = {}, missing = [] } = editions[own] ?? {}
        tell({ outcome: 'kept', why: failure, edition, made, missing, calls: callsOf(calls, began).calls })
      } else if (!options.reuse) {
        tell({ outcome: 'new', why: null })
        if (over) swap(made, own)
        const slugs = storiesOf(load(join(root, DATA, 'feed.json'), {})).map((s) => s.slug)
        const { edition, made: has, missing } = report
        write(published, JSON.stringify({ ...editions, [own]: { edition, made: has, missing, slugs } }))
        trim(join(cache, MAPS))
        if (existsSync(calls) && statSync(calls).size > 4e6) renameSync(calls, calls + '.old')
      }
    })
    // The site before this one is the last build with an edition that is kept anyway.
    if (over) quietly(() => clear(out + '.previous'))
    if (!options.reuse) log(summary(report))
    const what = failure || options.reuse ? 'the last good edition again' : 'a new edition'
    log(`Published ${what}, ${count} pages, to ${out} in ${Math.round((Date.now() - began) / 1000)} s.`)
    if (failure) log(`WARNING: there is no new edition: ${failure}.`)
  } catch (error) {
    tell({ outcome: 'failed', why: error.message, calls: callsOf(calls, began).calls })
    throw error
  } finally {
    clean()
    unlock()
    process.off('SIGINT', stop).off('SIGTERM', stop)
  }
}
/** Painted maps no build has used for a week go. */
const trim = (folder) => {
  if (!existsSync(folder)) return
  for (const file of readdirSync(folder)) {
    const path = join(folder, file)
    if (Date.now() - statSync(path).mtimeMs > 7 * 864e5) rmSync(path, { force: true })
  }
}
const json = (root) => globSync(DATA + '/**/*.json', { cwd: root }).map((f) => join(root, f))
const resolveApi = (from) => (/^https?:/.test(from) ? from : resolve(from))
function kill(child) {
  try {
    process.kill(-child.pid, 'SIGKILL')
  } catch {}
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({
      options: {
        out: { type: 'string' },
        over: { type: 'string' },
        from: { type: 'string' },
        'skip-steps': { type: 'boolean' },
        'skip-speed': { type: 'boolean' },
        reuse: { type: 'boolean' },
        minutes: { type: 'string' },
        dry: { type: 'boolean' },
      },
    })
    const minutes = values.minutes === undefined ? undefined : Number(values.minutes)
    if (minutes !== undefined && !(minutes > 0)) throw Error('--minutes needs a number of minutes')
    const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '')
    await publish({
      ...values,
      minutes,
      root,
      out: resolve(values.out ?? join(root, 'dist')),
      skipSteps: values['skip-steps'],
      speed: values['skip-speed'] ? null : undefined,
    })
  } catch (error) {
    console.error(`Not published: ${error.message}. The last edition stands.`)
    process.exit(1)
  }
}
