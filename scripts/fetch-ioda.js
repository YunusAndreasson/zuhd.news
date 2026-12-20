#!/usr/bin/env node
// Country-level internet outage snapshot, from Georgia Tech / CAIDA's IODA.
//
// Output: content/.ioda.json
// Shape:  { generated, recentDays, baselineDays, countries: [{ iso2, name,
//           eventCount, recentPerDay, baselinePerDay, ratio }] }
//
// Best-effort, same contract as fetch-gdacs.js: any failure leaves the prior
// snapshot in place, build.js skips the mirror when the file is absent.
//
// ── Why nothing on the map reads this yet ────────────────────────────────────
//
// This was written to carry an internet-shutdown layer, and the layer was not
// built, because the data does not support the claim it would make.
//
// IODA's country score scales with the number of affected /24s, so ranked raw
// it is a map of small, fragile networks: Central African Republic, Guam,
// Norfolk Island. Normalising each country against its own 90-day baseline —
// which is the right instinct, and what this script does — reorders the list
// without fixing it. Measured that way the loudest countries are Nauru
// (ratio ~1330, population ~12,000), Tuvalu, Turks and Caicos, St Vincent,
// the Marshall Islands and Åland. A magnitude floor does clear those out, but
// only because score tracks affected address count: the floor is a population
// filter wearing a magnitude costume, and where it sits is a number chosen by
// eye rather than derived from anything.
//
// The deeper problem is that the signal does not separate the two causes. A
// government cutting access during a protest and a submarine cable parting off
// a small island produce the same shape here, and a map that drew them the
// same way — in a warning tone, on a news site — would be asserting a cause it
// cannot see. Nothing in the payload distinguishes them.
//
// So the fetch lands and the layer waits. The value of running it now is the
// baseline: IODA's API answers for windows, not history, and having our own
// per-cycle series is what would let someone eventually calibrate a threshold
// against events whose cause is known. Cost is two requests and ~20 KB a cycle.
//
// That series is now actually kept, in `content/.ioda-history.json`. Until
// 2026-08-30 it was not: this script wrote one snapshot and overwrote it five
// times a day, and the file reached a commit five times in five weeks, so the
// readings in between were gone. The argument for running the fetch was sound
// and the thing it was running *for* was being discarded — which is a quieter
// failure than a layer drawing the wrong thing, and lasted longer.

import { existsSync } from 'node:fs'
import { pathOf } from './lib/datasets.js'
import { readJson, writeJson } from './lib/json-file.js'
import { fetchJson } from './lib/http.js'
import { Degrade, snapshotStage } from './lib/snapshot-stage.js'

const API = 'https://api.ioda.inetintel.cc.gatech.edu/v2/outages/summary'
/** A day in seconds, which is what IODA's `from` and `until` count in. Not the milliseconds a `DAY` is elsewhere. */
const DAY_SECONDS = 86_400
// The 90-day query is the slow one — ~12s observed against a warm API. The
// cycle allows this stage 90s, so a ceiling well above the observed cost still
// fails long before it can hold up a build.
const TIMEOUT_MS = 30_000

/** The window treated as "now". Short enough that a day-long outage dominates it. */
const RECENT_DAYS = Number(process.env.IODA_RECENT_DAYS || 2)
/** What each country is compared against — its own recent past, not other countries. */
const BASELINE_DAYS = Number(process.env.IODA_BASELINE_DAYS || 90)

const started = Date.now()
console.log('Fetching IODA country outage summary')

/** How many countries one request over 28 days may name: IODA refuses a longer window without them (December 2026). */
const CODES_PER_REQUEST = 20

const pull = async (from, until, codes = []) => {
  const only = codes.length ? `&entityCode=${codes.join(',')}` : ''
  const url = `${API}?from=${from}&until=${until}&entityType=country${only}&limit=300`
  const json = await fetchJson(url, { timeoutMs: TIMEOUT_MS })
  // IODA answers 200 with an `error` string for a bad window rather than a
  // 4xx, so a status check alone would let a malformed request through as an
  // empty snapshot and quietly overwrite a good one.
  if (json.error) throw new Error(json.error)
  if (!Array.isArray(json.data)) throw new Error('no data array')
  return json.data
}

/** A response's rows, by country code. */
const byCountry = (rows) =>
  new Map(
    rows.map((d) => [
      d.entity?.code,
      {
        name: d.entity?.name ?? d.entity?.code,
        score: d.scores?.overall ?? 0,
        events: d.event_cnt ?? 0,
      },
    ]),
  )

const { written, snapshot } = await snapshotStage('fetch-ioda', 'ioda', produce, {
  isEmpty: (s) => s.countries.length === 0,
  pretty: false,
})

/**
 * The baseline this fetch exists for.
 *
 * The header above argues the layer should wait, and says the value of running
 * the fetch meanwhile is "having our own per-cycle series ... to calibrate a
 * threshold against events whose cause is known". That series was not being
 * kept: `.ioda.json` is one snapshot, overwritten five times a day, and it has
 * reached a commit five times since 25 July — so every reading between those
 * commits was discarded. The one stated justification for the two requests a
 * cycle was not being realised.
 *
 * Compact by design: iso2 → [ratio, eventCount], which is what a threshold
 * would be calibrated on. The per-day rates stay in the snapshot; keeping them
 * per cycle for 90 days would be a megabyte to store two numbers nobody has
 * asked a question of yet.
 *
 * Rotation is on each record's OWN timestamp, never file mtime. The archive in
 * `fetch-news-api.js` prunes on mtime and `git pull --rebase --autostash`
 * rewrites files, which is exactly how `fetch-conflict.js` froze for a week.
 */
const HISTORY_PATH = pathOf('iodaHistory')
const HISTORY_DAYS = 90
if (written) {
  const { countries } = snapshot
  try {
    const prior = readJson(HISTORY_PATH)
    // A history that is there and does not parse is left exactly as it is,
    // which is what the hand-rolled read did by throwing. `readJson` has said
    // why. Starting again over it would be the one write that cannot be undone:
    // these readings exist nowhere else.
    if (prior === null && existsSync(HISTORY_PATH)) throw new Error('the history on disk does not parse, and is left as it is')
    const records = Array.isArray(prior?.records) ? prior.records : []
    const now = new Date().toISOString()
    records.push({
      t: now,
      c: Object.fromEntries(countries.map((c) => [c.iso2, [c.ratio, c.eventCount]])),
    })
    const cutoff = Date.now() - HISTORY_DAYS * 86400000
    const kept = records.filter((r) => {
      const ts = Date.parse(r?.t)
      return Number.isFinite(ts) && ts >= cutoff
    })
    writeJson(HISTORY_PATH, { historyDays: HISTORY_DAYS, records: kept }, { pretty: false })
    console.log(`  ✓ baseline: ${kept.length} readings held over ${HISTORY_DAYS}d`)
  } catch (err) {
    // Best-effort, like the snapshot: a history write must never fail the stage.
    console.error(`  ioda history write failed: ${err.message}`)
  }

  const novel = countries.filter((c) => c.ratio === null).length
  console.log(
    `  ✓ ${countries.length} countries with outage events in ${RECENT_DAYS}d ` +
      `(${novel} with no ${BASELINE_DAYS}d baseline) — ${Date.now() - started}ms`,
  )
}

/** The snapshot: each country with an outage in the recent window, against its own baseline. */
async function produce() {
  const now = Math.floor(Date.now() / 1000)
  const recentFrom = now - RECENT_DAYS * DAY_SECONDS

  let recentRows
  let recent
  let baseline
  try {
    // The baseline window *ends* where the recent one begins. Overlapping them
    // pins every country whose only outage in three months is the current one at
    // exactly BASELINE_DAYS/RECENT_DAYS, which looks like a ranking and is an
    // artifact of the arithmetic.
    //
    // IODA answers 400 to a window over 28 days that names no countries, so
    // the baseline is asked for the recent window's countries, twenty a
    // request: the only ones it is read for.
    const recentData = await pull(recentFrom, now)
    const codes = [...new Set(recentData.map((d) => d.entity?.code).filter(Boolean))]
    const chunks = []
    for (let i = 0; i < codes.length; i += CODES_PER_REQUEST) chunks.push(codes.slice(i, i + CODES_PER_REQUEST))
    const baselineData = (
      await Promise.all(chunks.map((chunk) => pull(recentFrom - BASELINE_DAYS * DAY_SECONDS, recentFrom, chunk)))
    ).flat()
    recentRows = recentData
    recent = byCountry(recentData)
    baseline = byCountry(baselineData)
  } catch (err) {
    throw new Degrade(`fetch failed (${err.message})`)
  }

  const countries = []
  for (const [iso2, r] of recent) {
    if (!iso2) continue
    const b = baseline.get(iso2)
    const recentPerDay = r.score / RECENT_DAYS
    const baselinePerDay = (b?.score ?? 0) / BASELINE_DAYS
    countries.push({
      iso2,
      name: r.name,
      eventCount: r.events,
      recentPerDay: Math.round(recentPerDay),
      baselinePerDay: Math.round(baselinePerDay),
      // null rather than Infinity: a country with no baseline had no outage in
      // three months, which is a different statement from "a very large ratio",
      // and JSON has no Infinity to say it with anyway.
      ratio: baselinePerDay > 0 ? Number((recentPerDay / baselinePerDay).toFixed(1)) : null,
    })
  }
  // Highest ratio first, no-baseline countries last. A country with no outage in
  // three months and one now is a real novelty, but it arrives with a single
  // event and no magnitude to speak of, so it is weaker evidence than a measured
  // jump — sorting it above everything else would overstate it.
  countries.sort((a, b) => {
    if (a.ratio === null && b.ratio === null) return b.recentPerDay - a.recentPerDay
    if (a.ratio === null) return 1
    if (b.ratio === null) return -1
    return b.ratio - a.ratio
  })

  // No country at all is a changed response, never two days without an outage
  // anywhere: the summary has named about thirty on every run. Written out it
  // would also be a reading in the baseline, an empty one among real ones, and
  // the baseline is what this fetch is for. So nothing is written, and the line
  // says what the first row held.
  if (countries.length === 0) {
    const first = recentRows.length > 0 ? `; the first is ${JSON.stringify(recentRows[0]).slice(0, 200)}` : ''
    throw new Degrade(`${recentRows.length} rows for the last ${RECENT_DAYS}d and no country among them${first}`)
  }

  return {
    generated: new Date().toISOString(),
    recentDays: RECENT_DAYS,
    baselineDays: BASELINE_DAYS,
    countries,
  }
}
