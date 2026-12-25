// The whole corpus, read light: every article the newsroom has published, as
// the few fields a reader-facing index needs.
//
// The build parses the last fortnight in full (`buildArticle`) and, until this
// file, nothing else reached a page: a story left the site on its fifteenth day
// and the other fifteen thousand were on the disk and nowhere a reader could
// stand. The archive's pages (`build/day-pages.js`), the subject pages
// (`build/subject-pages.js`), the thread under an article
// (`lib/story-links.js`) and the explore page all read these records, so the
// corpus is read once for the four of them.
//
// Read whole on every build and not cached: 15,661 files took 2.4 s on
// 2026-12-24, and a cache would be a second answer to what an article says
// after a correction.

import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { stripDateline, tryReadArticle, visibleText } from './article.js'
import { parseCorrections } from './article-chain.js'
import { splitBlocks } from './blocks.js'
import { smartQuotes } from './html.js'
import { outletName } from './outlet-names.js'
import { CATEGORIES } from './schema.js'

/**
 * @typedef {object} ArchiveSource
 * @property {string} name
 * @property {string} url the report itself, or `''`
 * @property {string} country ISO 3166-1 alpha-2, or `''`
 * @property {number | null} sentiment
 * @property {string} angle what the outlet led with, in the desk's words, or `''`
 */

/**
 * @typedef {object} ArchiveStory
 * @property {string} slug
 * @property {string} day the UTC day it is filed under, `2026-05-03`: the slug's own
 * @property {number} t when it happened, ms
 * @property {string} title
 * @property {string[]} blocks its paragraphs, plain text, the dateline taken off
 * @property {string} category
 * @property {string} location as the frontmatter has it
 * @property {number | null} lat
 * @property {number | null} lng
 * @property {ArchiveSource[]} sources
 * @property {string[]} concepts
 * @property {string[]} countries the countries its prose links, ISO 3166-1 alpha-2
 * @property {{ date: string, note: string }[]} corrections oldest first
 * @property {number} coverage how many articles the wire counted on the event, 0 where it did not say
 * @property {number | null} divergence how far apart its outlets sit, 0 to 2
 */

const DATED = /^\d{4}-\d{2}-\d{2}-.+\.md$/

/** Bold and italic marks: the archive prints prose, not markdown. */
const unmarked = (text) => text.replace(/\*{1,3}([^*]+)\*{1,3}/g, '$1')

/**
 * A wire event with more articles than this is not an event. Eleven of the
 * corpus's 5,700 counts are past it (`157957` on five strikes in the Gulf,
 * `34448` on three crypto stories): the number is some topic's, joined to a
 * story by mistake.
 */
const MAX_COVERAGE = 5000

/**
 * And one large count on many stories is one of those too. `268` is on 524 of
 * them, from a jute sack to a comet; honest counts of that size repeat three or
 * four times.
 */
const MAX_REPEATS = 20
const REPEATS_FROM = 150

const finite = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null)

/**
 * One article as the archive holds it.
 *
 * `day` is the slug's date and not the event's. The slug is what an address is
 * made of, so an old `/a/{slug}` link can be answered from its own text alone
 * (`public/archive-redirect.js`), and the two differ by a few hours on most
 * stories and up to a week on a few.
 *
 * @param {{ slug: string, meta: Record<string, any>, body: string }} article
 * @returns {ArchiveStory}
 */
export function archiveStory({ slug, meta, body }) {
  const day = slug.slice(0, 10)
  const parsed = meta.date ? Date.parse(meta.date) : Number.NaN
  const text = smartQuotes(unmarked(visibleText(stripDateline(body, meta.location))))
  return {
    slug,
    day,
    t: Number.isFinite(parsed) ? parsed : Date.parse(day),
    title: smartQuotes(String(meta.title || 'Untitled')),
    blocks: splitBlocks(text),
    category: CATEGORIES.includes(meta.category) ? meta.category : 'politics',
    location: String(meta.location || ''),
    lat: finite(meta.lat),
    lng: finite(meta.lng),
    sources: (Array.isArray(meta.sources) ? meta.sources : [])
      .filter((s) => s?.name)
      .map((s) => ({
        name: outletName(String(s.name)),
        url: String(s.url || ''),
        country: String(s.country || '').toUpperCase(),
        sentiment: finite(s.sentiment),
        angle: String(s.angle || ''),
      })),
    concepts: (Array.isArray(meta.concepts) ? meta.concepts : [])
      .map((c) => String((c && typeof c === 'object' ? c.label : c) || '').trim())
      .filter(Boolean),
    countries: [...new Set([...body.matchAll(/\]\(country:([A-Za-z]{2})\)/g)].map((m) => m[1].toUpperCase()))],
    corrections: parseCorrections(meta),
    coverage: Math.max(0, finite(meta.eventCoverage) ?? 0),
    divergence: finite(meta.sentimentDivergence),
  }
}

/**
 * Every published article, oldest first.
 *
 * A file that does not parse is counted and left out: the window's own build
 * throws on one, and an article from last spring must not cost a cycle.
 *
 * @param {string} dir
 * @param {(article: any) => void} [visit] called with each one that parses, for a caller that needs more of it than a story holds
 * @returns {{ stories: ArchiveStory[], unreadable: string[] }}
 */
export function readArchive(dir, visit) {
  const stories = []
  const unreadable = []
  for (const file of readdirSync(dir).filter((f) => DATED.test(f)).sort()) {
    const { article } = tryReadArticle(join(dir, file))
    if (article) visit?.(article)
    if (article?.meta?.title) stories.push(archiveStory(article))
    else unreadable.push(file)
  }
  const repeats = new Map()
  for (const { coverage } of stories) repeats.set(coverage, (repeats.get(coverage) ?? 0) + 1)
  for (const s of stories) {
    if (s.coverage > MAX_COVERAGE || (s.coverage >= REPEATS_FROM && repeats.get(s.coverage) > MAX_REPEATS)) s.coverage = 0
  }
  stories.sort((a, b) => a.t - b.t || a.slug.localeCompare(b.slug))
  return { stories, unreadable }
}
