// More outlets for a picked story that rests on one.
//
// In the 40 cycles from 2026-12-24 to 2027-01-01, 288 of 507 picks had one
// source, and for 94 of them NewsAPI knew the event: Greece's ban on under-15s
// (73 reports), a tanker lost off Hormuz with three sailors missing, a Russian
// drone down in Poland (89). The paid per-event calls are made before the
// selection, for the eight biggest events not yet covered, and the selector
// took 37% of those. So some of the same calls are kept for after it, when
// each goes to a story that will be written. 313 of those 320 calls gave the
// event three articles or more.
//
// The ceiling is the cycle's: never more than `PANEL_CALLS`. It was eight until
// 2027-01-02, when three of them went to ask for economy and technology news
// (`lib/desk-feed.js`). A cycle costs 18 tokens, as it did, and is not to cost more.

import { assembleSourcePanel, countryOf, hasHeadline, sentimentSpread, toSource } from './api-feed.js'
import { normalizeUrl } from './dedup.js'
import { relevance } from './enrich.js'
import { MAX_WIDENED_AGE_MS, isFreshFeedItem } from './feed-age.js'

/** The per-event calls of a whole cycle, a token each. */
export const PANEL_CALLS = 5
/** How many of them wait for the selection. */
export const SECOND_LOOK_CALLS = 2
/** The most outlets a story ends with, the number an event's own panel has. */
const PANEL = 5

/**
 * The picks worth a call: one source, and an event NewsAPI knows. The most
 * widely reported first; where the count is not known, in the selector's order.
 *
 * @param {any[]} selection
 * @param {number} [calls]
 * @returns {any[]}
 */
export const loneStories = (selection, calls = SECOND_LOOK_CALLS) =>
  selection
    .filter((e) => e.sources?.length === 1 && typeof e.eventUri === 'string' && e.eventUri)
    .sort((a, b) => (b.eventCoverage || 0) - (a.eventCoverage || 0))
    .slice(0, calls)

/** @param {string} text every run of six words in it */
function runs(text) {
  const words = text.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, ' ').split(/\s+/).filter(Boolean)
  return new Set(words.slice(5).map((_, i) => words.slice(i, i + 6).join(' ')))
}

/**
 * Whether two texts are one agency's copy: over half of the shorter one's runs
 * of six words are in the other. 39 of 219 panels held such a pair.
 *
 * @param {string} a
 * @param {string} b
 */
export function sameCopy(a, b) {
  const [x, y] = [runs(a), runs(b)]
  if (x.size === 0 || y.size === 0) return false
  return [...x].filter((run) => y.has(run)).length / Math.min(x.size, y.size) > 0.5
}

/**
 * Whether an article is about the pick. An event in NewsAPI can hold two: a
 * report on a year of crypto thefts shared one with "Crypto celebrates New
 * Year's Eve!". Over 535 sources of published panels and 404 from other
 * stories, this keeps 83% of the first and 0.2% of the second, and there are
 * fifteen articles to choose four from.
 *
 * @param {string} title
 * @param {any} article
 */
function aboutIt(title, article) {
  const found = relevance(title, `${article.title} ${(article.body || '').slice(0, 1500)}`)
  return found !== null && found.hits >= 3 && found.hits / found.of >= 0.5
}

/**
 * The sources an event's articles add to a pick: from today, about the same
 * thing, in their own words, one an outlet, chosen as any panel is.
 *
 * @param {any} entry a pick with one source
 * @param {any[]} articles
 * @param {number} [now]
 * @returns {import('./schema.js').FeedSource[]}
 */
export function alsoReported(entry, articles, now = Date.now()) {
  const [own] = entry.sources
  /** @type {any[]} */
  const good = []
  for (const a of articles) {
    if (!hasHeadline(a) || (a.body || '').length < 500 || !isFreshFeedItem(a.dateTimePub || a.dateTime, now, MAX_WIDENED_AGE_MS)) continue
    if (normalizeUrl(a.url) === normalizeUrl(own.url) || toSource(a).name === own.name || !aboutIt(entry.title, a)) continue
    if ([own.body || '', ...good.map((g) => g.body)].some((text) => sameCopy(text, a.body))) continue
    good.push({ ...a, _sourceCountry: countryOf(a.source?.location) })
  }
  return assembleSourcePanel(good, null).slice(0, PANEL - 1).map(toSource)
}

/**
 * Ask for each lone story's event and add what comes back. A call that fails
 * costs that story its other outlets and nothing else.
 *
 * @param {any[]} selection changed in place
 * @param {(eventUri: string) => Promise<any[]>} ask the event's articles
 * @param {number} [now]
 * @returns {Promise<{ title: string, event: string, added: string[], error?: string }[]>}
 */
export function secondLook(selection, ask, now = Date.now()) {
  return Promise.all(
    loneStories(selection).map(async (entry) => {
      const line = { title: entry.title, event: entry.eventUri, added: /** @type {string[]} */ ([]) }
      try {
        const added = alsoReported(entry, await ask(entry.eventUri), now)
        entry.sources.push(...added)
        if (added.length > 0) entry.sentimentDivergence ??= sentimentSpread(entry.sources)
        return { ...line, added: added.map((s) => s.name) }
      } catch (err) {
        return { ...line, error: /** @type {Error} */ (err).message }
      }
    }),
  )
}
