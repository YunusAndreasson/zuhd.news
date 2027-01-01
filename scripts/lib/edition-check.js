// What this machine still lacks before the cycle can make the new edition, in
// plain words. `node scripts/cycle/edition.js check` prints it. It reads and
// asks, and changes nothing.

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statfsSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { LEAST_MINUTES, SITE, SWITCH, editionSwitch, findChrome, findNode, lockDrift, minutesLeft, nodePlaces, photosMissing, unitSeconds } from './cycle-edition.js'
import { readJson } from './json-file.js'
import { ROOT } from './paths.js'

/** @typedef {{ ok: boolean | null, what: string, said: string }} Finding `ok` is null for what is only worth knowing */

const MB = 1024 * 1024
/** Megabytes each part takes, as measured on 2027-01-01. */
const SIZES = { node: 200, packages: 475, library: 124, photos: 14, dist: 290, edition: 110 }
/** Megabytes that should still be free with everything in place: the logs, the archive and the next months. */
const SPARE = 1000

/**
 * The megabytes still to be written before an edition has been made and
 * deployed: what is not there yet, and the edition while it is made, beside
 * the last good one. The site as deployed is the files of `dist` under second
 * names and takes no room by itself, but it holds on to the last build's when
 * the next one is made.
 *
 * @param {{ node: boolean, packages: boolean, library: boolean, photos: boolean, site: boolean, own: boolean }} there
 */
export function diskNeeded({ node, packages, library, photos, site, own }) {
  return (
    (node ? 0 : SIZES.node) + (packages ? 0 : SIZES.packages) + (library ? 0 : SIZES.library) + (photos ? 0 : SIZES.photos) +
    (site ? 0 : SIZES.dist) + (own ? 1 : 2) * SIZES.edition
  )
}

/** `1h 30min`, as systemd prints a span, in seconds; null for what has no end. @param {string} text */
export function spanSeconds(text) {
  const unit = /** @type {Record<string, number>} */ ({ d: 86_400, h: 3600, min: 60, s: 1 })
  const parts = [...text.matchAll(/(\d+)(d|h|min|s)\b/g)]
  return parts.length ? parts.reduce((sum, [, n, u]) => sum + Number(n) * unit[u], 0) : null
}

/** What a command prints, or null. @param {string[]} argv @param {string} [cwd] */
function ask(argv, cwd) {
  try {
    return execFileSync(argv[0], argv.slice(1), { cwd, encoding: 'utf8', timeout: 20_000, stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return null
  }
}

/**
 * The seconds the slowest of the last cycles took without an edition, for the
 * daily cycle and for the others.
 *
 * @param {string} series the text of `logs/cycles.jsonl`
 */
export function slowest(series) {
  const most = { daily: 0, other: 0 }
  for (const line of series.split('\n').filter(Boolean).slice(-25)) {
    try {
      const r = JSON.parse(line)
      if (!r.funnel?.published || !r.totalSeconds) continue
      const kind = r.jobs?.daily ? 'daily' : 'other'
      most[kind] = Math.max(most[kind], r.totalSeconds - (r.edition?.seconds ?? 0))
    } catch {
      /* a line cut short */
    }
  }
  return most
}

/**
 * @param {{ root?: string, env?: Record<string, string | undefined> }} [opts]
 * @returns {Finding[]}
 */
export function checkMachine({ root = ROOT, env = process.env } = {}) {
  /** @type {Finding[]} */
  const found = []
  /** @param {boolean | null} ok @param {string} what @param {string} said */
  const add = (ok, what, said) => found.push({ ok, what, said })
  /** @param {string} path */
  const there = (path) => existsSync(join(root, path))

  const state = editionSwitch(root)
  const means = { off: 'off: the cycle does not touch the edition', build: 'build: made every cycle, never deployed', live: 'live: the edition has the front page', unclear: 'neither build nor live, so it counts as off' }
  add(state === 'unclear' ? false : null, 'Switch', `${SWITCH} ${there(SWITCH) ? 'says' : 'is not there, which is'} ${means[state]}`)
  if (there('.cycle-legacy')) add(false, 'Runner', '.cycle-legacy is there: the old shell script runs the cycle, and it knows nothing of the edition')

  const node = findNode(env)
  const version = node && ask([node, '--version'])
  add(Boolean(version && Number.parseInt(version.slice(1), 10) >= 26), 'Node 26', version ? `${version} at ${node}` : `none at ${nodePlaces(env).join(', ') || "mise's folder"}: run "mise install node@26"`)

  const lock = readJson(join(root, 'edition/package-lock.json'), null)
  const installed = readJson(join(root, 'edition/node_modules/.package-lock.json'), null)
  const drift = lockDrift(lock, installed)
  if (!lock) add(false, 'Packages', 'edition/package-lock.json is not there: this checkout has no edition')
  else if (!installed) add(false, 'Packages', 'edition/node_modules is not installed: run "npm ci" in edition/ with Node 26')
  else add(drift.length === 0, 'Packages', drift.length ? `${drift.length} differ from the lock file (${drift.slice(0, 5).join(', ')}); a cycle would install them itself` : 'edition/node_modules matches its lock file')

  const chrome = findChrome(env)
  add(Boolean(chrome), 'Chrome', chrome ? `${ask([chrome, '--version']) ?? 'did not answer'} at ${chrome}` : 'not found: the speed of the pages would not be checked')
  const claude = (env.PATH ?? '').split(delimiter).map((d) => join(d, 'claude')).find((p) => existsSync(p))
  add(Boolean(claude), 'claude', claude ? `at ${claude}` : 'not in PATH: every step that asks a model would fail')

  const saved = there('content/edition') ? readdirSync(join(root, 'content/edition')).filter((f) => f.endsWith('.json')) : []
  const gone = saved.filter((f) => !there(`edition/src/data/edition/${f}`))
  if (!there('edition/src/data/edition')) add(false, 'Data', 'edition/src/data/edition is not there: run "node scripts/cycle/edition.js restore"')
  else add(gone.length === 0, 'Data', gone.length ? `missing ${gone.join(', ')}: run "node scripts/cycle/edition.js restore"` : 'what the models wrote so far is in place')
  const photos = photosMissing(join(root, 'edition'))
  add(photos.length === 0, 'Photographs', photos.length ? `${photos.length} that the stories name are missing: run "node scripts/cycle/edition.js restore"` : 'every one the stories name is there')
  const shelf = Object.keys(readJson(join(root, 'edition/library/index.json'), {})?.pictures ?? {}).length
  add(shelf > 0, 'Picture library', shelf ? `${shelf} pictures` : 'empty: copy edition/library from the machine that has it, or the first editions have few pictures')
  const tracked = ask(['git', 'ls-files', 'edition/src/data/edition', 'edition/public/photo'], root)
  if (tracked !== null) add(tracked === '', 'Git', tracked ? 'the edition\'s data or photographs are tracked: every pull would meet changed files (edition/RUNBOOK.md, "What is kept where")' : 'the edition\'s data and photographs are not tracked')

  const build = ['index.html', 'api/feed.json', '_headers'].filter((f) => !there(`dist/${f}`))
  add(build.length === 0, 'Present site', build.length ? `dist has no ${build.join(', ')}: the next cycle builds it` : 'dist is a finished build')
  const share = there('functions/s/[slug].js') ? readFileSync(join(root, 'functions/s/[slug].js'), 'utf8') : ''
  add(share.includes("'/globe.html'"), 'Shared links', share.includes("'/globe.html'") ? '/s/ finds the map at /globe' : 'functions/s/[slug].js does not know /globe.html')
  add(there(`${SITE}.edition`) ? true : state === 'live' ? false : null, 'Last good edition', there(`${SITE}.edition`) ? 'there is one to fall back on' : 'none yet: a cycle with the switch on build makes the first')

  const { bavail, bsize } = statfsSync(root)
  const free = Math.round((bavail * bsize) / MB)
  const needed = diskNeeded({ node: Boolean(node), packages: Boolean(installed), library: shelf > 0, photos: there('edition/public/photo') && photos.length === 0, site: there(SITE), own: there(`${SITE}.edition`) })
  add(free >= needed + SPARE, 'Disk', `${free} MB free; about ${needed} MB still to be written, and ${SPARE} MB should stay free`)

  const limit = unitSeconds(env)
  const unit = ask(['systemctl', 'show', 'zuhd-news-cycle.service', '-p', 'LoadState', '-p', 'TimeoutStartUSec']) ?? ''
  const real = unit.includes('LoadState=loaded') ? spanSeconds(unit) : null
  if (real !== null && real !== limit) add(false, 'Time limit', `systemd stops a cycle after ${real} s and the edition counts on ${limit}: set ZUHD_UNIT_SECONDS=${real} in the unit`)
  const now = Date.now()
  const series = there('logs/cycles.jsonl') ? readFileSync(join(root, 'logs/cycles.jsonl'), 'utf8') : ''
  for (const [kind, seconds] of Object.entries(slowest(series))) {
    if (!seconds) continue
    const left = minutesLeft('live', { ...env, ZUHD_RUN_STARTED: new Date(now - seconds * 1000).toISOString() }, now)
    add(left >= LEAST_MINUTES, 'Time', `${kind === 'daily' ? 'the 05:00 cycle' : 'the other cycles'} took up to ${Math.round(seconds / 60)} min lately, which leaves an edition ${left} min`)
  }
  return found
}
