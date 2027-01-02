// More outlets for a picked story that rests on one.
//
// In the 41 cycles to 2027-01-02, 282 of 514 picks had one source. They are
// looked for after the selection, when whatever is found goes into a story that
// will be written, in this order:
//
// 1. Among the articles the cycle has fetched already, for nothing. An
//    article that belongs to another event, or to none, was never set beside it.
// 2. By its event, where NewsAPI knows one (87 of the 282): a token each.
// 3. By its title, a token each, for politics and the economy, and for an event
//    that gave nothing: the Kashmir avalanche of 2027-01-02 was filed under a
//    Spanish event with no English report in it, and the search found eleven.
//
// Found by title, an article has to be about the same thing in both directions
// (`sameStory`). A source that is not about the story is worse than none.
//
// How many tokens there are is the cycle's plan (`lib/token-plan.js`).

import { assembleSourcePanel, countryOf, hasHeadline, sentimentSpread, toSource } from './api-feed.js'
import { normalizeUrl } from './dedup.js'
import { relevance } from './enrich.js'
import { runWithConcurrency } from './concurrency.js'
import { MAX_WIDENED_AGE_MS, isFreshFeedItem } from './feed-age.js'

/** The most outlets a story ends with, the number an event's own panel has. */
const PANEL = 5

/** @param {any} entry */
const rests = (entry) => entry.sources?.length === 1
/** @param {any} entry */
const hasEvent = (entry) => typeof entry.eventUri === 'string' && entry.eventUri !== ''

/**
 * The picks with one source whose event NewsAPI knows. The most widely
 * reported first; where the count is not known, in the selector's order.
 *
 * @param {any[]} selection
 * @returns {any[]}
 */
export const loneStories = (selection) =>
  selection.filter((e) => rests(e) && hasEvent(e)).sort((a, b) => (b.eventCoverage || 0) - (a.eventCoverage || 0))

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

// A page that gathers the day, and so holds a little of every story.
const ROUNDUP = /^(latest developments|live\b|evening|morning|podcast|what (we|to) know|who is|upsc|watch|video)|news wrap|: what to know/i

/**
 * Whether an article found by words alone reports what the pick does: its
 * headline and its opening are about the pick's title, and its headline is about
 * the pick's text. Over 57 picks of 2027-01-01 and 02 and 669 articles, this
 * matched the avalanche, Greece's ban and a paper on bacteria, and nothing else
 * among the picks with one source. Asked as an event is (`aboutIt`), a story on
 * Darjeeling tea was given a cricket tour and a television series.
 *
 * @param {any} entry
 * @param {any} article
 */
export function sameStory(entry, article) {
  if (ROUNDUP.test(article.title)) return false
  const head = relevance(entry.title, article.title)
  const lead = relevance(entry.title, `${article.title} ${(article.body || '').slice(0, 800)}`)
  const back = relevance(article.title, `${entry.title} ${entry.sources.map((/** @type {any} */ s) => s.body || '').join(' ')}`)
  if (!head || !lead || !back || lead.hits < 3 || back.hits / back.of < 0.7) return false
  const share = lead.hits / lead.of
  return (head.hits >= 3 && share >= 0.7) || (head.hits >= 2 && share >= 0.8)
}

/**
 * The sources an event's articles add to a pick: from today, about the same
 * thing, in their own words, one an outlet, chosen as any panel is.
 *
 * @param {any} entry a pick with one source
 * @param {any[]} articles
 * @param {number} [now]
 * @param {(entry: any, article: any) => boolean} [same]
 * @returns {import('./schema.js').FeedSource[]}
 */
export function alsoReported(entry, articles, now = Date.now(), same = (pick, article) => aboutIt(pick.title, article)) {
  const [own] = entry.sources
  /** @type {any[]} */
  const good = []
  for (const a of articles) {
    if (!hasHeadline(a) || (a.body || '').length < 500 || !isFreshFeedItem(a.dateTimePub || a.dateTime, now, MAX_WIDENED_AGE_MS)) continue
    if (normalizeUrl(a.url) === normalizeUrl(own.url) || toSource(a).name === own.name || !same(entry, a)) continue
    if ([own.body || '', ...good.map((g) => g.body)].some((text) => sameCopy(text, a.body))) continue
    good.push({ ...a, _sourceCountry: countryOf(a.source?.location) })
  }
  return assembleSourcePanel(good, null).slice(0, PANEL - 1).map(toSource)
}

/**
 * @typedef {object} Look
 * @property {string} title
 * @property {string} by the event asked for, `search`, or `fetched` for what the cycle had already
 * @property {number} tokens
 * @property {string[]} added
 * @property {string} [error]
 */

/**
 * Give each pick that rests on one source the others there are. A call that
 * fails costs that story its other outlets and nothing else.
 *
 * @param {any[]} selection changed in place
 * @param {object} means
 * @param {any[]} [means.fetched] every article the cycle has
 * @param {number} means.calls the tokens there are
 * @param {(eventUri: string) => Promise<any[]>} means.ask an event's articles, a token
 * @param {(title: string) => Promise<any[]>} means.search the articles nearest a title, a token
 * @param {number} [now]
 * @returns {Promise<Look[]>}
 */
export async function secondLook(selection, { fetched = [], calls, ask, search }, now = Date.now()) {
  /** @type {Look[]} */
  const looks = []
  const add = (/** @type {any} */ entry, /** @type {import('./schema.js').FeedSource[]} */ sources) => {
    entry.sources.push(...sources)
    if (sources.length > 0) entry.sentimentDivergence ??= sentimentSpread(entry.sources)
    return sources.map((s) => s.name)
  }

  for (const entry of selection.filter(rests)) {
    const added = add(entry, alsoReported(entry, fetched, now, sameStory))
    if (added.length > 0) looks.push({ title: entry.title, by: 'fetched', tokens: 0, added })
  }

  let left = calls
  const round = async (/** @type {any[]} */ entries, /** @type {(entry: any) => Promise<import('./schema.js').FeedSource[]>} */ look, /** @type {(entry: any) => string} */ by) => {
    const asked = entries.slice(0, left)
    left -= asked.length
    /** @type {Look[]} */
    const lines = asked.map((entry) => ({ title: entry.title, by: by(entry), tokens: 1, added: [] }))
    // Five questions at once is the provider's limit.
    await runWithConcurrency(asked.map((entry, i) => ({ entry, line: lines[i] })), 3, async ({ entry, line }) => {
      try {
        line.added = add(entry, await look(entry))
      } catch (err) {
        line.error = /** @type {Error} */ (err).message
      }
    })
    looks.push(...lines)
  }
  await round(loneStories(selection), async (e) => alsoReported(e, await ask(e.eventUri), now), (e) => e.eventUri)
  // A headline in Chinese has no word the search or `sameStory` could use.
  const still = selection.filter((e) => rests(e) && relevance(e.title, ''))
  const hard = (/** @type {any} */ e) => e.category === 'politics' || e.category === 'economy'
  await round([...still.filter(hasEvent), ...still.filter((e) => !hasEvent(e) && hard(e))], async (e) => alsoReported(e, await search(e.title), now, sameStory), () => 'search')
  return looks
}
