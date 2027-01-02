#!/usr/bin/env node
// Post-selector: merges full article bodies from the feed back into the
// selection. The selector reads a slim feed (no bodies) to reduce token count;
// this script restores the bodies so the writer has full source text, and
// drops the picks that still have none worth writing from. A pick that rests on
// one outlet is then given the others NewsAPI knows (`lib/second-look.js`).
//
// The steps are `lib/enrich.js`; the matching itself is
// `lib/selection-match.js`.
import { readFileSync } from 'node:fs'
import { eventArticles, redact, resultsAt, titleArticles } from './lib/api-feed.js'
import { pathOf } from './lib/datasets.js'
import { attachSources, dropUnwritable, fillThinSources, offTopicPicks, readablePicks, refetchOffTopic, thinSourcesOf } from './lib/enrich.js'
import { fetchSourceText } from './lib/fetch-source-text.js'
import { writeJson } from './lib/json-file.js'
import { secondLook } from './lib/second-look.js'
import { keepPages } from './lib/source-pages.js'
import { runStage } from './lib/stage.js'

const KEY = process.env.NEWSAPI_KEY

/** One question to NewsAPI (1 token), and the list its answer holds at `path`. */
async function askNews(/** @type {string} */ endpoint, /** @type {object} */ params, /** @type {string[]} */ path) {
  const res = await fetch(`https://eventregistry.org/api/v1/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey: KEY, ...params }),
    signal: AbortSignal.timeout(30_000),
  })
  if (!res.ok) throw new Error(`NewsAPI.ai ${endpoint} ${res.status}`)
  const { results, saw } = resultsAt(await res.json(), path)
  if (saw) throw new Error(redact(saw, KEY))
  return results
}

/** What the cycle fetched and may still spend. Nothing of either when the file is an earlier cycle's. */
function leftByTheFetch() {
  const none = { articles: [], looks: 0 }
  try {
    const { fetchedAt, articles, looks } = JSON.parse(readFileSync(pathOf('feedArticles'), 'utf-8'))
    return Date.now() - Date.parse(fetchedAt) < 2 * 3_600_000 ? { articles, looks } : none
  } catch {
    return none
  }
}

export async function main() {
  const feed = JSON.parse(readFileSync(pathOf('feed'), 'utf-8'))
  // The selector's file is held to its shape here, by the first stage to read
  // it: a pick no later stage could read is taken out, and said.
  const { picks: selection, problems, dropped: unreadable, flagged } = readablePicks(JSON.parse(readFileSync(pathOf('selection'), 'utf-8')))
  for (const problem of problems) console.error(`  ⚠ selection: ${problem}`)
  for (const { slug, reason } of unreadable) console.log(`Dropped selection entry ${slug}: ${reason}`)

  const { enriched, layers, missing, notes } = attachSources(selection, feed)
  for (const note of notes) console.error(note)

  const thinSources = thinSourcesOf(selection)
  let filled = 0
  if (thinSources.length > 0) {
    filled = await fillThinSources(thinSources, fetchSourceText)
    console.log(`Thin sources: fetched full text for ${filled}/${thinSources.length}`)
  }
  const offTopic = offTopicPicks(selection)
  let recovered = 0
  if (offTopic.length > 0) {
    recovered = await refetchOffTopic(offTopic, fetchSourceText)
    console.log(`Off-topic sources: read the pages of ${offTopic.length} pick(s), ${recovered} about their title now`)
  }

  // A pick with no sources by now goes without a line of its own: the summary counts it.
  const sourceless = selection.filter((e) => !Array.isArray(e.sources) || e.sources.length === 0)
  const { kept, dropped } = dropUnwritable(selection)
  for (const { entry, why } of dropped) console.log(`Dropped "${entry.title}": ${why}`)
  const lost = selection.length - kept.length

  // First among what was fetched, then a token each, out of those the fetcher left for it. Without a key none are spent.
  const lone = kept.filter((e) => e.sources.length === 1).length
  const { articles, looks: calls } = leftByTheFetch()
  const looks = await secondLook(kept, {
    fetched: articles,
    calls: KEY ? calls : 0,
    ask: (uri) => askNews('event/getEvent', eventArticles(uri), [uri, 'articles', 'results']),
    search: (title) => askNews('article/getArticles', titleArticles(title), ['articles', 'results']),
  })
  const outlets = looks.reduce((n, l) => n + l.added.length, 0)
  for (const { title, by, tokens, added, error } of looks) console.log(`  second look ${by} tokens=${tokens} "${title}": ${error ? `error=${redact(error, KEY)}` : added.join(', ') || 'no other outlet'}`)

  const held = keepPages(kept.flatMap((e) => e.sources))

  writeJson(pathOf('selection'), kept)
  const layerSummary = Object.entries(layers).filter(([, v]) => v > 0).map(([k, v]) => `${k}:${v}`).join(' ')
  console.log(`Enriched ${enriched}/${selection.length} stories [${layerSummary}]` +
    (missing.length ? ` (${missing.length} not found: ${missing.join(', ')})` : ''))
  if (lost > 0) {
    console.log(`Dropped ${lost} sourceless entr${lost === 1 ? 'y' : 'ies'} — the writer is never handed a story with no source text`)
  }

  /** @param {any} entry */
  const nameOf = (entry) => entry.suggestedSlug || entry.title
  const unmatched = new Set(missing)
  return {
    counts: { selected: selection.length + unreadable.length, enriched, kept: kept.length, thinSources: thinSources.length, thinFilled: filled, offTopic: offTopic.length, offTopicRecovered: recovered, lone, loneHelped: new Set(looks.filter((l) => l.added.length > 0).map((l) => l.title)).size, lookTokens: looks.reduce((n, l) => n + l.tokens, 0), outletsAdded: outlets, pagesKept: held },
    dropped: [
      ...unreadable,
      ...sourceless.map((entry) => ({ slug: nameOf(entry), reason: unmatched.has(nameOf(entry)) ? 'no story in the feed matched it' : 'the story it matched has no sources' })),
      ...dropped.map(({ entry, why }) => ({ slug: nameOf(entry), reason: why })),
    ],
    ...(flagged.length > 0 ? { flagged } : {}),
  }
}

await runStage(import.meta, 'enrich-selection', main)
