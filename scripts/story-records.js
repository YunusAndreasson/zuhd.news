#!/usr/bin/env node
// Each new story's own records, and the ones the published stories draw.
//
//   node scripts/story-records.js          before the desk (Stage 3.64)
//       what each story of the batch could be set against: the count for its
//       country from the held data (`fetch-records.js`), and, for a story of
//       heat, cold, flood or earthquake, the record at its dateline, asked for
//       here. Writes `/tmp/zuhd-story-records.json`, by slug.
//   node scripts/story-records.js --keep   after it (Stage 3.66b)
//       `.records.json`: every record a story of the last fortnight draws,
//       brought up to the newest data held. The build publishes these.
//
// A failure costs those stories their records and nothing else. `--dry-run`
// with either prints and writes nothing.

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { codeFromTopojsonName } from '../shared/countries/iso.ts'
import { placeFinders, storyCountries } from './build/country-at.js'
import { hasFlag } from './lib/argv.js'
import { tryReadArticle, visibleText } from './lib/article.js'
import { articleFilesSince, batchFiles } from './lib/article-files.js'
import { runSettled } from './lib/concurrency.js'
import { pathOf } from './lib/datasets.js'
import { readJson, writeJson } from './lib/json-file.js'
import { fetchQuakes, fetchWeather } from './lib/record-sources.js'
import { isRecordId, placeKindsFor, quakeRow, recordsFor, rowById, weatherRow } from './lib/records.js'
import { runStage } from './lib/stage.js'

/** Requests a cycle may spend at the datelines. A batch asks two or three. */
const MAX_PLACES = 8
/** How long an article is published for (`BUILD_WINDOW_DAYS`, `build.js`), and a margin. */
const PUBLISHED_DAYS = 15

/** The held data, family by family. */
export const heldData = () => Object.fromEntries(Object.entries(readJson(pathOf('recordsBase'))?.families ?? {}).map(([name, f]) => [name, /** @type {any} */ (f).data]))

/** The countries a written story is about, the one it is datelined in first. @param {any} article */
export function countriesIn(article) {
  const { lat, lng } = article.meta
  const home = Number.isFinite(lat) && Number.isFinite(lng) ? codeFromTopojsonName(placeFinders().nameAt(lat, lng) ?? '') : undefined
  return storyCountries([...article.body.matchAll(/\]\(country:([A-Z]{2})\)/g)].map((m) => m[1]), home)
}

/** Where it is datelined, when it has a point. @param {any} article */
export function datelineOf(article) {
  const { lat, lng, location } = article.meta
  return Number.isFinite(lat) && Number.isFinite(lng) && location ? { place: String(location), lat, lng } : undefined
}

async function find(/** @type {boolean} */ dryRun) {
  const now = Date.now()
  const base = heldData()
  /** @type {Record<string, any[]>} */
  const stories = {}
  /** @type {{ slug: string, kind: string, at: { place: string, lat: number, lng: number } }[]} */
  const places = []
  let listed = 0
  for (const { path, name } of existsSync(pathOf('newArticles')) ? batchFiles() : []) {
    if (!name.endsWith('.md') || !existsSync(path)) continue
    const { article } = tryReadArticle(path)
    if (!article) continue
    listed++
    const text = `${article.meta.title}\n${visibleText(article.body)}`
    stories[article.slug] = recordsFor({ text, countries: countriesIn(article), at: datelineOf(article) }, base, now)
    const at = datelineOf(article)
    if (at) for (const kind of placeKindsFor(text)) places.push({ slug: article.slug, kind, at })
  }

  const asked = places.slice(0, MAX_PLACES)
  const { values, failed, firstError } = await runSettled(asked, 3, async ({ kind, at }) =>
    kind === 'quakes' ? quakeRow(at, await fetchQuakes(at.lat, at.lng), now) : weatherRow(/** @type {any} */ (kind), at, await fetchWeather(/** @type {any} */ (kind), at.lat, at.lng, now)),
  )
  // First on its story's list: nothing is closer to a flood than its own rain.
  for (const [i, p] of asked.entries()) if (values[i]) stories[p.slug].unshift(values[i])
  if (failed) console.error(`  ✗ story records: ${failed} of ${asked.length} places not answered (${firstError})`)

  for (const [slug, rows] of Object.entries(stories)) if (rows.length) console.log(`  ◈ ${rows.map((r) => r.id).join(', ')}  ${slug}`)
  // Always written, so the desk never reads the last cycle's.
  if (!dryRun) writeJson(pathOf('storyRecords'), { generated: new Date(now).toISOString(), stories })
  const having = Object.values(stories).filter((r) => r.length).length
  console.log(`Story records: ${having} of ${listed} stories have one, ${asked.length} places asked${dryRun ? ' (dry run, nothing written)' : ''}`)
  return { counts: { listed, stories: having, places: asked.length, failed } }
}

function keep(/** @type {boolean} */ dryRun) {
  const now = Date.now()
  const base = heldData()
  const held = new Map((readJson(pathOf('records'))?.records ?? []).map((/** @type {any} */ r) => [r.id, r]))
  for (const r of Object.values(readJson(pathOf('storyRecords'))?.stories ?? {}).flat()) held.set(r.id, r)

  const drawn = new Set()
  const dir = pathOf('articles')
  for (const name of articleFilesSince(dir, now - PUBLISHED_DAYS * 86_400_000)) {
    const chart = tryReadArticle(join(dir, name)).article?.meta.chart
    if (isRecordId(chart)) drawn.add(chart)
  }
  // From the newest data where the id says what to build it from; a place's
  // record stands as it was read for the story.
  const records = [...drawn].map((id) => rowById(id, base, now) ?? held.get(id)).filter(Boolean)
  const lost = [...drawn].filter((id) => !records.some((r) => r.id === id))
  if (lost.length) console.error(`  ✗ story records: no data for ${lost.join(', ')}; those stories draw no chart`)
  if (!dryRun) writeJson(pathOf('records'), { generated: new Date(now).toISOString(), records })
  console.log(`Records kept: ${records.length} drawn by published stories${dryRun ? ' (dry run, nothing written)' : ''}`)
  return { counts: { drawn: drawn.size, kept: records.length } }
}

export const main = () => (hasFlag('keep') ? keep(hasFlag('dry-run')) : find(hasFlag('dry-run')))

await runStage(import.meta, 'story-records', main)
