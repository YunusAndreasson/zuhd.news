// What a cycle had to choose from, where it came from, and what was chosen.
//
// The pool was kept as a count (`18 multi + 42 niche`), and why a cycle was
// short of technology, or what a query's tokens had bought, took an afternoon
// of scripts to find out (2027-01-02). A cycle has thirty of NewsAPI's tokens at
// most, so a new query takes the place of the one that gives least, and this
// is what says which that is.
//
// Pure. `scripts/cycle/record.js` hands it the cycle's files.

/**
 * @typedef {object} Query
 * @property {number} tokens
 * @property {number} got what it answered with: events for `events`, feed items for `rss`, articles for the rest
 * @property {number} stories in the feed with something of it, before anything was left out
 * @property {number} pool the same in what the selector chose from
 * @property {number} picked the same in what it chose
 * @property {number} first of those, the ones that were a story because of it: no query before it had them
 */

/**
 * @typedef {object} Pick
 * @property {string} slug
 * @property {string} category
 * @property {number} sources
 * @property {number | null} hours its age when it was chosen
 * @property {number | null} coverage how many articles the provider counts on the event
 * @property {string[]} via the queries it came from, the one that made it a story first
 */

/**
 * @typedef {object} Supply
 * @property {Record<string, { stories: number, several: number, hours: number | null }>} pool by category: how many, how many with more than one source, and their middle age
 * @property {Record<string, Query>} queries
 * @property {Pick[]} picks
 */

/** @param {number[]} list */
export function median(list) {
  const sorted = list.filter(Number.isFinite).sort((a, b) => a - b)
  if (!sorted.length) return null
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/**
 * @template T
 * @param {T[]} list
 * @param {(item: T) => string} of
 * @returns {[string, T[]][]} in the order the groups were met
 */
export function grouped(list, of) {
  /** @type {Map<string, T[]>} */
  const groups = new Map()
  for (const item of list) groups.set(of(item), [...(groups.get(of(item)) ?? []), item])
  return [...groups]
}

/** @param {number | null} n */
const tenth = (n) => (n === null ? null : Math.round(n * 10) / 10)

/** A story's queries. One from the free feeds says so by its origin. @param {any} s @returns {string[]} */
const viaOf = (s) => (s?.via?.length ? s.via : s?.origin === 'rss' ? ['rss'] : [])

/**
 * Finds the story of the pool that a pick is. By its link, its slug, its
 * sources or its title, and never by likeness (`lib/selection-match.js` does
 * that for the writer): a pick that cannot be placed has no query in the record.
 *
 * @param {any[]} pool
 */
function finder(pool) {
  /** @type {Map<string, any>} */
  const by = new Map()
  /** @param {any} s */
  const keys = (s) => [s.link, s.suggestedSlug, ...(s.sources ?? []).map((/** @type {any} */ x) => x.url), s.title].filter(Boolean)
  for (const s of pool) for (const key of keys(s)) if (!by.has(key)) by.set(key, s)
  return (/** @type {any} */ entry) => keys(entry).map((key) => by.get(key)).find(Boolean)
}

/**
 * @param {object} files
 * @param {any} files.api what `fetch-news-api.js` wrote, or null
 * @param {any} files.rss what `fetch-news.js` wrote, or null
 * @param {any} files.feed the pool as the selector had it, or null
 * @param {any} files.selection what was chosen, or null
 * @param {number} now ms, when it was chosen
 * @returns {Supply | null} null when there was no pool
 */
export function supplyOf({ api, rss, feed, selection }, now) {
  const pool = [...(feed?.multiSourceStories ?? []), ...(feed?.nicheStories ?? [])]
  if (!pool.length) return null
  /** @param {any} s */
  const hours = (s) => (now - Date.parse(s?.pubDate)) / 3_600_000

  /** @type {Supply['pool']} */
  const byCategory = {}
  for (const [category, stories] of grouped(pool, (s) => String(s.category))) {
    byCategory[category] = { stories: stories.length, several: stories.filter((s) => s.sources?.length > 1).length, hours: tenth(median(stories.map(hours))) }
  }

  const find = finder(pool)
  /** @type {any[]} */
  const chosen = Array.isArray(selection) ? selection : (selection?.stories ?? [])
  const picks = chosen.map((entry) => {
    const story = find(entry)
    const age = tenth(hours(entry.pubDate ? entry : story))
    return {
      slug: String(entry.suggestedSlug ?? entry.title),
      category: String(entry.category),
      sources: (entry.sources ?? story?.sources ?? []).length,
      hours: Number.isFinite(age) ? age : null,
      coverage: entry.eventCoverage ?? story?.eventCoverage ?? null,
      via: viaOf(story),
    }
  })

  /** @type {Record<string, { tokens: number, got: number }>} */
  const asked = { ...(api?.asked ?? {}), ...(rss ? { rss: { tokens: 0, got: (rss.stories ?? []).length } } : {}) }
  const all = [...(api?.stories ?? []), ...(rss?.stories ?? [])]
  /** @type {Supply['queries']} */
  const queries = {}
  for (const [name, { tokens, got }] of Object.entries(asked)) {
    const of = (/** @type {string[][]} */ vias) => vias.filter((via) => via.includes(name)).length
    const picked = picks.map((p) => p.via)
    queries[name] = { tokens, got, stories: of(all.map(viaOf)), pool: of(pool.map(viaOf)), picked: of(picked), first: picked.filter((via) => via[0] === name).length }
  }
  return { pool: byCategory, queries, picks }
}
