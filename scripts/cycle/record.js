#!/usr/bin/env node
// The record of one cycle: `logs/runs/<id>/run.json`, and its line in
// `logs/cycles.jsonl`.
//
// What a cycle did used to be readable only out of its log, by regex, for the
// seven days the log is kept. The record says it as data — which stages ran
// and how each exited, the funnel, the commits, the articles and what became
// of each — and the series is never rotated. It is read back out of the log
// for now (`lib/cycle-log.js`), plus the few things only the exit trap knows,
// which arrive in the environment, and what the cycle's files say of the news
// it had to choose from (`lib/supply.js`). `scripts/cycle/report.js` reads it
// out.
//
//   node scripts/cycle/record.js <cycle log>   the last thing a cycle does on its way out
//   node scripts/cycle/record.js --backfill    a record for each log on disk that has none
//   node scripts/cycle/record.js --backfill --force   …rebuilding the ones that do

import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, statfsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { hasFlag } from '../lib/argv.js'
import { tryReadArticle, visibleText } from '../lib/article.js'
import { cycleIdOf, parseCycleLog, runRecord, slugOf } from '../lib/cycle-log.js'
import { pathOf } from '../lib/datasets.js'
import { readJson, writeJson, writeText } from '../lib/json-file.js'
import { ROOT } from '../lib/paths.js'
import { readRun } from '../lib/run-files.js'
import { runReport } from '../lib/run-report.js'
import { supplyOf } from '../lib/supply.js'

const LOGS_DIR = pathOf('cycleLogs')
const RUNS_DIR = pathOf('cycleRuns')
const SERIES = pathOf('cycleSeries')
// The batch the cycle lists for the editor. Read only by the trap's call,
// and only when it is this cycle's: the file outlives the cycle that wrote it.
const NEW_ARTICLES = pathOf('newArticles')

/** @param {string} id */
const runPath = (id) => join(RUNS_DIR, id, 'run.json')

/** Whether `scripts/` differs from the commit it was checked out at. Null when git cannot say. */
function scriptsDirty() {
  try {
    const out = execFileSync('git', ['status', '--porcelain', '--', 'scripts'], {
      cwd: ROOT,
      encoding: 'utf-8',
      timeout: 5000,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    return out.trim().length > 0
  } catch {
    return null
  }
}

/**
 * The slugs the writer left this cycle, or none when the list on disk is an earlier cycle's.
 *
 * @param {string | undefined} startedAt
 */
function writtenSince(startedAt) {
  try {
    if (!startedAt || statSync(NEW_ARTICLES).mtimeMs < Date.parse(startedAt)) return []
    return readFileSync(NEW_ARTICLES, 'utf-8').split('\n').filter(Boolean).map(slugOf)
  } catch {
    return []
  }
}

/**
 * One of the cycle's own files under /tmp, or null when the one on disk is an
 * earlier cycle's.
 *
 * @param {'feedApi' | 'feedRss' | 'feed' | 'selection'} name
 * @param {string | undefined} startedAt
 */
function ownFile(name, startedAt) {
  const path = pathOf(name)
  const at = statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0
  return startedAt && at >= Date.parse(startedAt) ? { at, data: readJson(path, null) } : null
}

/** What there was to choose from and what was chosen, or null when that cannot be said. @param {string | undefined} startedAt */
function supply(startedAt) {
  try {
    const [api, rss, feed, selection] = /** @type {const} */ (['feedApi', 'feedRss', 'feed', 'selection']).map((name) => ownFile(name, startedAt))
    return supplyOf({ api: api?.data, rss: rss?.data, feed: feed?.data, selection: selection?.data }, selection?.at ?? feed?.at ?? Date.now())
  } catch (err) {
    console.error(`record: the supply could not be read (${/** @type {Error} */ (err).message})`)
    return null
  }
}

/** What the record keeps of an article as it was published. @param {string} slug */
function facts(slug) {
  const { article } = tryReadArticle(join(pathOf('articles'), `${slug}.md`))
  if (!article) return {}
  const { category, sources } = /** @type {any} */ (article.meta)
  return { category, sources: Array.isArray(sources) ? sources.length : 0, characters: visibleText(article.body).trim().length }
}

/** Megabytes free where the cycle works. */
function diskFreeMb() {
  try {
    const { bavail, bsize } = statfsSync(ROOT)
    return Math.round((bavail * bsize) / 1e6)
  } catch {
    return undefined
  }
}

/**
 * Put `records` into the series, each replacing the line that carries its id.
 *
 * The series is the only copy of every cycle older than a week, so a line
 * that does not parse is never the reason to rewrite the file: the new
 * records are appended instead, and a duplicate id is the lesser loss.
 *
 * @param {import('../lib/schema.js').RunRecord[]} records
 */
function upsertSeries(records) {
  mkdirSync(LOGS_DIR, { recursive: true })
  const lines = existsSync(SERIES) ? readFileSync(SERIES, 'utf-8').split('\n').filter(Boolean) : []
  /** @type {Map<string, string>} */
  const byId = new Map()
  try {
    for (const line of lines) byId.set(JSON.parse(line).id, line)
  } catch (err) {
    const { message } = /** @type {Error} */ (err)
    console.error(`record: ${SERIES} has a line that is not JSON (${message}) — appending, not rewriting`)
    appendFileSync(SERIES, records.map((r) => `${JSON.stringify(r)}\n`).join(''))
    return
  }
  for (const r of records) byId.set(r.id, JSON.stringify(r))
  const sorted = [...byId.keys()].sort().map((id) => byId.get(id))
  const tmp = `${SERIES}.${process.pid}.tmp`
  writeFileSync(tmp, `${sorted.join('\n')}\n`)
  renameSync(tmp, SERIES)
}

if (hasFlag('backfill')) {
  const force = hasFlag('force')
  const logs = existsSync(LOGS_DIR) ? readdirSync(LOGS_DIR).filter((f) => cycleIdOf(f)).sort() : []
  const records = []
  for (const f of logs) {
    const id = /** @type {string} */ (cycleIdOf(f))
    // A record the trap wrote knows more than its log does.
    if (!force && existsSync(runPath(id))) continue
    records.push(runRecord(parseCycleLog(readFileSync(join(LOGS_DIR, f), 'utf-8')), { id }))
  }
  for (const r of records) writeJson(runPath(r.id), r)
  if (records.length) upsertSeries(records)
  console.log(`Run records: ${records.length} written from ${logs.length} cycle logs`)
} else {
  const logPath = process.argv.slice(2).find((a) => !a.startsWith('--'))
  const id = process.env.ZUHD_RUN_ID || (logPath && cycleIdOf(logPath))
  if (!logPath || !id) {
    console.error('usage: record.js <cycle log> | --backfill [--force]')
    process.exit(2)
  }
  const log = parseCycleLog(readFileSync(logPath, 'utf-8'))
  const exit = Number.parseInt(process.env.ZUHD_EXIT_STATUS ?? '', 10)
  const kept = readRun(join(RUNS_DIR, id))
  const record = runRecord(log, {
    id,
    exit: Number.isNaN(exit) ? null : exit,
    startedAt: process.env.ZUHD_RUN_STARTED || null,
    gitHead: process.env.ZUHD_GIT_HEAD || null,
    scriptsDirty: scriptsDirty(),
    startHour: process.env.ZUHD_START_HOUR || null,
    dailyHour: process.env.ZUHD_DAILY_HOUR || null,
    written: writtenSince(process.env.ZUHD_RUN_STARTED),
    supply: supply(process.env.ZUHD_RUN_STARTED),
    reach: kept.timeline?.reach,
    diskFreeMb: diskFreeMb(),
    facts,
  })
  writeJson(runPath(id), record)
  upsertSeries([record])
  console.log(`Run record: logs/runs/${id}/run.json`)
  // Read out at once, for the journal and beside the record. The record stands whatever comes of this.
  try {
    const earlier = readFileSync(SERIES, 'utf-8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    const report = runReport({ record, earlier, ...kept })
    writeText(join(RUNS_DIR, id, 'report.txt'), report)
    console.log(report)
  } catch (err) {
    console.error(`record: no report (${/** @type {Error} */ (err).message})`)
  }
}
