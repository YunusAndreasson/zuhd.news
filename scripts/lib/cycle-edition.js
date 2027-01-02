// The new front page (`edition/`) as the cycle sees it: the switch that turns
// it on, what it needs of this machine, how long it may take, and the state
// that has to outlive the machine.
//
// The edition is made by its own program, `edition/scripts/publish.mjs`, on
// its own Node (26; the cycle runs on 24) and with its own packages. The cycle
// starts `scripts/cycle/edition.js` by name, which starts that. Nothing about
// it may cost the news: every failure here is a line in the log and the build
// the cycle already had.

import { spawn } from 'node:child_process'
import { cpSync, existsSync, linkSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathOf } from './datasets.js'
import { readJson, writeText } from './json-file.js'
import { ROOT } from './paths.js'

// ── The switch ───────────────────────────────────────────────────────

/**
 * The switch: a file in the repository root with one word in it, beside
 * `.cycle-legacy` and, like it, not in git. A file and not a variable in
 * `.env`: turning it needs no secrets file opened, `cat` shows where it
 * stands, and it is read each time it matters, so that turning it off in the
 * middle of a cycle holds for the rest of that cycle.
 */
export const SWITCH = '.cycle-edition'

/**
 * - `off`: no file, or the word. The cycle is exactly what it was before.
 * - `build`: the cycle makes the edition after everything else and deploys nothing of it.
 * - `live`: the edition has the front page.
 * - `unclear`: a file that says something else. Off, and the log says so.
 *
 * @typedef {'off' | 'build' | 'live' | 'unclear'} SwitchState
 */

/** @param {string | null} text the file's contents; null when there is no file @returns {SwitchState} */
export function switchOf(text) {
  const word = text === null ? 'off' : text.trim()
  return word === 'off' || word === 'build' || word === 'live' ? word : 'unclear'
}

/** Where the switch stands now. @param {string} [root] */
export function editionSwitch(root = ROOT) {
  try {
    return switchOf(readFileSync(join(root, SWITCH), 'utf8'))
  } catch {
    return switchOf(null)
  }
}

/** What is deployed while the edition is live: the build with an edition over it. From the repository root. */
export const SITE = '.cache/site'

// ── What it needs of the machine ─────────────────────────────────────

/** @typedef {Record<string, string | undefined>} Env */

/** The first Node that runs the edition. */
const NODE_MAJOR = 26

/**
 * Where a Node for the edition may be, likeliest first: the setting, then the
 * folders mise installs into. Never PATH, which holds the cycle's own.
 *
 * @param {Env} env
 * @returns {string[]}
 */
export function nodePlaces(env) {
  if (env.ZUHD_EDITION_NODE) return [env.ZUHD_EDITION_NODE]
  const installs = join(env.MISE_DATA_DIR || join(env.HOME || '/root', '.local/share/mise'), 'installs/node')
  /** @type {string[]} */
  let found = []
  try {
    found = readdirSync(installs).filter((n) => /^\d+(\.\d+)*$/.test(n) && Number.parseInt(n, 10) >= NODE_MAJOR)
  } catch {
    /* no mise here */
  }
  return found.sort((a, b) => b.localeCompare(a, 'en', { numeric: true })).map((n) => join(installs, n, 'bin/node'))
}

/** @param {Env} env @returns {string | null} */
export const findNode = (env) => nodePlaces(env).find((path) => existsSync(path)) ?? null

/** Chrome, for the edition's speed check. @param {Env} env @returns {string | null} */
export const findChrome = (env) =>
  [env.CHROMIUM, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium'].find((p) => p && existsSync(p)) ?? null

/**
 * The environment the edition is made in. Its steps start `node` by name, so
 * its Node goes first in their PATH, and only in theirs. Astro has Node keep
 * the code it compiled under /tmp, and each build is new code: 50 MB a cycle
 * that no later one reads, for no time won.
 *
 * @param {Env} env
 * @param {string} node
 * @returns {NodeJS.ProcessEnv}
 */
export function editionEnv(env, node) {
  const chrome = findChrome(env)
  return /** @type {NodeJS.ProcessEnv} */ ({ ...env, PATH: `${dirname(node)}:${env.PATH ?? ''}`, NODE_DISABLE_COMPILE_CACHE: '1', ...(chrome ? { CHROMIUM: chrome } : {}) })
}

/**
 * The packages that are not as the lock file has them. Packages for other
 * machines are optional in a lock file and never installed here.
 *
 * @param {any} lock `package-lock.json`
 * @param {any} installed `node_modules/.package-lock.json`, which npm keeps of what it installed
 * @returns {string[]}
 */
export function lockDrift(lock, installed) {
  const has = installed?.packages ?? {}
  return Object.entries(lock?.packages ?? {})
    .filter(([path, want]) => path !== '' && (has[path] ? has[path].version !== want.version : !want.optional))
    .map(([path]) => path.replace(/^.*node_modules\//, ''))
}

// ── Time ─────────────────────────────────────────────────────────────

/** How long systemd lets a cycle run (`TimeoutStartSec` of the unit), unless `ZUHD_UNIT_SECONDS` says another. */
const UNIT_SECONDS = 3600
/** Kept back for what follows the edition: in `live` its deploy, and in both the cycle's record. */
const KEPT_BACK = { build: 120, live: 300 }
/** With less than this left, no edition is begun: the pages alone take some minutes. */
export const LEAST_MINUTES = 8

/** @param {Env} env */
export const unitSeconds = (env) => Number(env.ZUHD_UNIT_SECONDS) || UNIT_SECONDS

/**
 * The whole minutes an edition may take, by what is left of the cycle.
 *
 * @param {'build' | 'live'} state
 * @param {Env} env `ZUHD_RUN_STARTED` is when the cycle began; started by hand, the time begins now
 * @param {number} now
 */
export function minutesLeft(state, env, now) {
  const began = Date.parse(env.ZUHD_RUN_STARTED ?? '')
  const used = Number.isNaN(began) ? 0 : (now - began) / 1000
  return Math.max(0, Math.floor((unitSeconds(env) - used - KEPT_BACK[state]) / 60))
}

// ── What it says of itself ───────────────────────────────────────────

/**
 * What the cycle keeps of an edition: one line in its log, and with that in
 * its record (`lib/cycle-log.js`).
 *
 * - `new`: a new edition was made.
 * - `kept`: it was not, and the last good one stands over the new build.
 * - `failed`: it was not, and there was none to keep.
 *
 * @typedef {object} EditionReport
 * @property {'build' | 'live'} [state] how the switch stood
 * @property {'new' | 'kept' | 'failed'} outcome
 * @property {string | null} why why there is no new one
 * @property {string | null} [edition] ISO, the feed it was made from
 * @property {number} [seconds]
 * @property {{ name: string, seconds: number, ok: boolean }[]} [steps]
 * @property {{ count: number, in: number, out: number, usd: number, steps?: Record<string, number> }} [calls] what it asked of the models, and the dollars by step
 * @property {Record<string, number>} [made]
 * @property {{ lead: string | null, desks: Record<string, { front: number, of: number }> }} [front] the story that leads, and how many of each desk's stories are on the front page
 * @property {string[]} [missing] what it was published without
 */

const MARK = 'Edition report: '

/** @param {EditionReport} report */
export const reportLine = (report) => MARK + JSON.stringify(report)

/** The line that carries a report, for the log's reader. */
export const REPORT_LINE = new RegExp(`^${MARK}(\\{.*\\})$`)

/**
 * The report the edition's program left, cut to what a record keeps; null when
 * there is none from this run.
 *
 * @param {string} path
 * @param {number} since ms, when this run began
 * @returns {EditionReport | null}
 */
export function readReport(path, since) {
  const r = readJson(path, null)
  // A file is stamped a little coarser than the clock.
  if (!r || !['new', 'kept', 'failed'].includes(r.outcome) || statSync(path).mtimeMs < since - 1000) return null
  return {
    outcome: r.outcome,
    why: r.why ? String(r.why).slice(0, 300) : null,
    edition: r.edition ?? null,
    seconds: Math.round(Number(r.seconds) || 0),
    steps: (r.steps ?? []).map((/** @type {any} */ s) => ({ name: String(s.name), seconds: Math.round(Number(s.seconds) || 0), ok: Boolean(s.ok) })),
    calls: r.calls,
    made: r.made,
    ...(r.front ? { front: r.front } : {}),
    missing: (r.missing ?? []).slice(0, 20).map((/** @type {unknown} */ m) => String(m).slice(0, 160)),
  }
}

/** The steps whose output is a list of the files they built. */
const LISTS = new Set(['maps', 'build', 'replaced'])

/**
 * What each step of an edition said for itself: which pictures were refused
 * and why, how many statements were not kept, what could not be read. The file
 * it comes from starts over with every edition, so this is kept beside the
 * cycle's record.
 *
 * @param {string} text `edition-publish.log`
 */
export const stepNotes = (text) =>
  text
    .split(/^(?=== )/m)
    .filter((part) => part.startsWith('== ') && !LISTS.has(part.slice(3).split('\n')[0].trim()))
    .map((part) => (part.length > 6000 ? `${part.slice(0, 6000)}\n…\n` : part))
    .join('')

// ── Running it ───────────────────────────────────────────────────────

/**
 * Start a command and pass on what it prints as it prints it.
 *
 * @param {string[]} argv
 * @param {{ cwd: string, env: NodeJS.ProcessEnv }} opts
 * @returns {Promise<{ status: number, tail: string }>} `tail` is the end of its output
 */
function start(argv, { cwd, env }) {
  return new Promise((resolve) => {
    const child = spawn(argv[0], argv.slice(1), { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let tail = ''
    for (const [from, to] of /** @type {const} */ ([[child.stdout, process.stdout], [child.stderr, process.stderr]])) {
      from.on('data', (chunk) => {
        tail = (tail + chunk).slice(-4000)
        to.write(chunk)
      })
    }
    child.on('error', (err) => resolve({ status: 127, tail: err.message }))
    child.on('close', (status) => resolve({ status: status ?? 1, tail }))
  })
}

/**
 * `edition/scripts/publish.mjs` over the cycle's build, under a deadline.
 *
 * @param {{ root: string, env: Env, node: string, args: string[], seconds: number }} run
 */
const publishEdition = ({ root, env, node, args, seconds }) =>
  start(
    // `timeout` tells the program to stop, and it then ends its own steps; 20 s later it is ended itself.
    ['timeout', '-k', '20', String(seconds), node, 'scripts/publish.mjs', '--over', '../dist', '--out', `../${SITE}`, ...args],
    { cwd: join(root, 'edition'), env: editionEnv(env, node) },
  )

/** Seconds the last good edition may take to go over the new build. It takes ten or so, and the apps are waiting. */
const LAY_SECONDS = 180

/**
 * Lay the last good edition over the build the cycle has just made.
 *
 * @param {{ root?: string, env?: Env, say?: (line: string) => void }} [opts]
 * @returns {Promise<boolean>} whether `SITE` may be deployed in place of `dist`
 */
export async function lay({ root = ROOT, env = process.env, say = console.log } = {}) {
  // Under the second name when a machine stopped while one was being put in place of the other.
  if (!['.edition', '.edition.previous'].some((kept) => existsSync(join(root, SITE + kept)))) {
    say('Edition: there is no good one on this machine yet; the present front page goes out')
    return false
  }
  const node = findNode(env)
  const { status } = node ? await publishEdition({ root, env, node, args: ['--reuse'], seconds: LAY_SECONDS }) : { status: 127 }
  if (status === 0) return true
  say(`WARNING: the last good edition could not go over the new build (${node ? `exit ${status}` : `no Node ${NODE_MAJOR}`}); the present front page goes out`)
  return false
}

// ── The last one seen live and sound ─────────────────────────────────

/** An edition by itself, as `publish.mjs` leaves it beside `SITE`, and the one kept for the day it turns out to be at fault. */
const OWN = `${SITE}.edition`
const GOOD = `${SITE}.edition.good`

/** Whether two folders hold the same edition: its files are the same files, under second names. @param {string} a @param {string} b */
function sameEdition(a, b) {
  const [one, other] = [a, b].map((dir) => statSync(join(dir, 'index.html'), { throwIfNoEntry: false })?.ino)
  return one !== undefined && one === other
}

/**
 * Put a folder in another's place, as second names for the same files: an
 * edition is never written into, so a copy would cost 110 MB and hold nothing
 * the links do not.
 *
 * @param {string} from
 * @param {string} to
 */
function linkFolder(from, to) {
  const next = `${to}.next`
  rmSync(next, { recursive: true, force: true })
  for (const entry of readdirSync(from, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const file = join(entry.parentPath, entry.name)
    const name = join(next, file.slice(from.length))
    mkdirSync(dirname(name), { recursive: true })
    try {
      linkSync(file, name)
    } catch {
      cpSync(file, name)
    }
  }
  rmSync(to, { recursive: true, force: true })
  renameSync(next, to)
}

/**
 * Keep the edition that is out as the one to go back to. Called when the site
 * was opened and its pages were as they should be (`lib/live-check.js`): the
 * one before it, which `publish.mjs` keeps, was perhaps never seen live.
 *
 * @param {string} [root]
 */
export function keepGood(root = ROOT) {
  const [own, good] = [join(root, OWN), join(root, GOOD)]
  if (existsSync(own) && !sameEdition(own, good)) linkFolder(own, good)
}

/**
 * Lay the last edition that was seen live and sound over the build, in place
 * of the one that is out. It stays there for the next cycle's deploys too,
 * until a new one is made.
 *
 * @param {{ root?: string, env?: Env, say?: (line: string) => void }} [opts]
 * @returns {Promise<boolean>} whether `SITE` may be deployed
 */
export async function back({ root = ROOT, env = process.env, say = console.log } = {}) {
  const [own, good] = [join(root, OWN), join(root, GOOD)]
  if (!existsSync(good)) {
    say('Edition: none has been seen live and sound yet; there is none to go back to')
    return false
  }
  if (sameEdition(own, good)) {
    say('Edition: the one that is out is itself the last that was sound; there is none to go back to')
    return false
  }
  linkFolder(good, own)
  return lay({ root, env, say })
}

/**
 * Bring the edition's packages up to a lock file that a pull changed. Not
 * `npm ci`, which would throw away the painted maps kept beside them, and not
 * saved, so that the lock file stays as it was pulled.
 *
 * @param {{ root: string, env: Env, node: string, say: (line: string) => void }} opts
 * @returns {Promise<string | null>} what is wrong, if anything
 */
async function bringPackages({ root, env, node, say }) {
  const edition = join(root, 'edition')
  const drift = () => lockDrift(readJson(join(edition, 'package-lock.json'), {}), readJson(join(edition, 'node_modules/.package-lock.json'), {}))
  const before = drift()
  if (!before.length) return null
  if (!existsSync(join(edition, 'node_modules/.package-lock.json'))) return 'its packages are not installed (edition/RUNBOOK.md)'
  say(`Edition: ${before.length} packages differ from the lock file (${before.slice(0, 5).join(', ')}); installing`)
  await start(['timeout', '300', join(dirname(node), 'npm'), 'install', '--no-save', '--no-audit', '--no-fund'], { cwd: edition, env: editionEnv(env, node) })
  const after = drift()
  return after.length ? `its packages could not be brought up to the lock file (${after.slice(0, 5).join(', ')})` : null
}

/**
 * Make a new edition from the cycle's build, in the time the cycle has left.
 * Says what came of it in one line that the cycle's record is read from.
 *
 * @param {{ root?: string, env?: Env, say?: (line: string) => void, now?: () => number }} [opts]
 * @returns {Promise<boolean>} whether `SITE` may be deployed
 */
export async function make({ root = ROOT, env = process.env, say = console.log, now = Date.now } = {}) {
  const state = editionSwitch(root)
  if (state !== 'build' && state !== 'live') {
    say(`Edition: the switch (${SWITCH}) does not say build or live; none is made`)
    return false
  }
  const began = now()
  const ended = existsSync(join(root, `${SITE}.edition`)) ? 'kept' : 'failed'
  /** @param {string} why */
  const none = (why) => {
    say(reportLine({ state, outcome: ended, why, seconds: Math.round((now() - began) / 1000) }))
    return false
  }

  const node = findNode(env)
  if (!node) return none(`there is no Node ${NODE_MAJOR} on this machine`)
  const wrong = await bringPackages({ root, env, node, say })
  if (wrong) return none(wrong)
  const minutes = minutesLeft(state, env, now())
  if (minutes < LEAST_MINUTES) return none(`only ${minutes} minutes of the cycle were left`)

  say(`Edition: at most ${minutes} minutes`)
  const { status, tail } = await publishEdition({ root, env, node, args: ['--minutes', String(minutes)], seconds: minutes * 60 + 60 })
  const last = tail.trim().split('\n').at(-1)?.slice(0, 300) ?? ''
  const report = readReport(join(root, 'edition/node_modules/.cache/edition-report.json'), began) ?? {
    // It was ended before it could write one, or never began.
    outcome: status !== 0 ? ended : /^WARNING/.test(last) ? 'kept' : 'new',
    why: status === 124 || status === 137 ? `it was stopped after ${minutes + 1} minutes` : status !== 0 || /^WARNING/.test(last) ? last || `exit ${status}` : null,
    seconds: Math.round((now() - began) / 1000),
  }
  say(reportLine({ state, ...report }))
  if (env.ZUHD_RUN_ID) {
    try {
      writeText(join(root, 'logs/runs', env.ZUHD_RUN_ID, 'edition.txt'), stepNotes(readFileSync(join(root, 'edition/node_modules/.cache/edition-publish.log'), 'utf8')))
    } catch {
      // For whoever evaluates the edition, and nothing waits for it.
    }
  }
  return status === 0
}

/** Minutes the picture library is filled for when an edition is out. */
const STOCK_MINUTES = 12

/**
 * Look for pictures the next edition may want. The free libraries answer ten
 * questions a minute, and nobody waits now. It asks no model. As a unit of its
 * own, so that the cycle can end and its record be written; it stops by itself
 * when its minutes are over or an edition begins. It is given no secrets.
 *
 * @param {{ root?: string, env?: Env, say?: (line: string) => void }} [opts]
 * @returns {Promise<boolean>} whether it was started
 */
export async function stock({ root = ROOT, env = process.env, say = console.log } = {}) {
  const state = editionSwitch(root)
  const node = findNode(env)
  if (!node || (state !== 'build' && state !== 'live')) return false
  const given = { HOME: env.HOME, EDITION_LIBRARY: env.EDITION_LIBRARY, EDITION_LIBRARY_MB: env.EDITION_LIBRARY_MB, PATH: editionEnv(env, node).PATH }
  const { status, tail } = await start(
    [
      'systemd-run', '--quiet', '--collect', '--unit=zuhd-edition-stock', `--working-directory=${join(root, 'edition')}`,
      '-p', `RuntimeMaxSec=${(STOCK_MINUTES + 3) * 60}`, '-p', 'MemoryMax=1500M', '-p', 'Nice=15',
      ...Object.entries(given).flatMap(([name, value]) => (value ? [`--setenv=${name}=${value}`] : [])),
      node, 'scripts/stock.mjs', '--minutes', String(STOCK_MINUTES),
    ],
    { cwd: root, env: /** @type {NodeJS.ProcessEnv} */ (env) },
  )
  say(status === 0 ? `Edition: the picture library is filled for ${STOCK_MINUTES} minutes (journalctl -u zuhd-edition-stock)` : `Edition: the picture library was not filled: ${tail.trim().split('\n').at(-1) || `exit ${status}`}`)
  return status === 0
}

// ── What has to outlive the machine ──────────────────────────────────

/** The edition's data, as its steps and its pages read it. */
const DATA = 'edition/src/data/edition'

/**
 * The files there that cost nothing to have again: copies of the cycle's own
 * build, which `pull.mjs` takes anew each time, and the list of reports the
 * pages cite, cut from the archive. Everything else there was written by a
 * model, over days, and is what `save` keeps.
 */
export const COPIES = new Set([
  'feed', 'trends', 'markets', 'companies', 'chokepoints', 'ai-models', 'conflict', 'ipc', 'genocide', 'gdacs', 'analysis',
  'map', 'map-leads', 'records', 'market-signals', 'outbreak', 'volcanoes', 'briefing', 'cited', 'corrections',
])

/** @param {string} path @returns {any} */
function parsed(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return undefined
  }
}

/** @param {string} dir */
const jsonIn = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [])

/**
 * Copy what the models wrote to `content/edition`, which the daily cycle
 * commits: the edition's own folder is rewritten five times a day and is not
 * in git. An empty file never takes the place of a full one.
 *
 * @param {{ from?: string, to?: string }} [dirs]
 * @returns {string[]} the files that changed
 */
export function save({ from = join(ROOT, DATA), to = pathOf('editionState') } = {}) {
  const changed = []
  for (const file of jsonIn(from)) {
    if (COPIES.has(file.replace('.json', ''))) continue
    const data = parsed(join(from, file))
    if (data === undefined || data === null || Object.keys(data).length === 0) continue
    const text = `${JSON.stringify(data)}\n`
    if (existsSync(join(to, file)) && readFileSync(join(to, file), 'utf8') === text) continue
    writeText(join(to, file), text)
    changed.push(file)
  }
  return changed
}

/**
 * Put back what is missing from the edition's own folders: the data from
 * `content/edition`, and the photographs it names from the library or the
 * live site. What is there is left alone.
 *
 * @param {{ from?: string, to?: string, edition?: string, get?: (url: string) => Promise<Response> }} [opts]
 * @returns {Promise<{ files: string[], photos: number, lost: string[] }>}
 */
export async function restore({ from = pathOf('editionState'), edition = join(ROOT, 'edition'), to = join(edition, 'src/data/edition'), get = (url) => fetch(url, { signal: AbortSignal.timeout(20_000) }) } = {}) {
  const files = jsonIn(from).filter((file) => parsed(join(to, file)) === undefined)
  for (const file of files) writeText(join(to, file), readFileSync(join(from, file), 'utf8'))

  const folder = join(edition, 'public/photo')
  mkdirSync(folder, { recursive: true })
  let photos = 0
  const lost = []
  for (const photo of photosMissing(edition)) {
    const kept = join(edition, 'library/files', photo)
    /** @type {Buffer | null} */
    let bytes = existsSync(kept) ? readFileSync(kept) : null
    if (!bytes) {
      const res = await get(`https://zuhd.news/photo/${photo}`).catch(() => null)
      if (res?.ok && (res.headers.get('content-type') ?? '').startsWith('image/')) bytes = Buffer.from(await res.arrayBuffer())
    }
    if (bytes) {
      writeFileSync(join(folder, photo), bytes)
      photos++
    } else lost.push(photo)
  }
  return { files, photos, lost }
}

/** The photographs the stories name that are not on disk. The smaller copies are made again from them. @param {string} edition */
export function photosMissing(edition) {
  /** @type {Record<string, any>} */
  const learn = parsed(join(edition, 'src/data/edition/learn.json')) ?? {}
  return Object.values(learn)
    .map((l) => l?.photo?.file)
    .filter((f) => typeof f === 'string' && /^[\w-]+\.webp$/.test(f) && !existsSync(join(edition, 'public/photo', f)))
}
