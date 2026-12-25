// The archive as the pages use it: the corpus read once, its subjects, its
// threads, and the address every story has.
//
// A story lives at `/a/{slug}` for a fortnight, which is what the build renders
// in full, and after that on its day's page, `/day/{date}#{slug}`. Fifteen
// thousand article pages would not fit the host (20,000 files a deployment)
// and three hundred days do, for as long as it takes to fill eighteen
// thousand of them. Which of the two an address is changes once in a story's
// life, so it is asked in one place (`hrefOf`).

import { readArchive } from '../lib/archive.js'
import { byWeek, weeksBetween } from '../lib/pulse.js'
import { linkStories, threadOf } from '../lib/story-links.js'
import { indexSubjects } from '../lib/subjects.js'
import { loadShared } from './shared-ts.js'

const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** The word of a name a headline would use: `Netanyahu`, `Bankman-Fried`, `Hormuz`. */
const keyWord = (label) => fold(label).split(/\s+/).reduce((best, w) => (w.length >= best.length ? w : best), '')

/**
 * @typedef {object} Archive
 * @property {import('../lib/archive.js').ArchiveStory[]} stories oldest first
 * @property {Map<string, import('../lib/archive.js').ArchiveStory>} bySlug
 * @property {Map<string, import('../lib/archive.js').ArchiveStory[]>} days oldest first
 * @property {number[]} weeks every week of the corpus, as its start
 * @property {Map<string, import('../lib/subjects.js').Subject>} subjects
 * @property {Map<string, import('../lib/subjects.js').Subject>} countries by ISO2
 * @property {(slug: string) => import('../lib/subjects.js').Subject[]} subjectsOf
 * @property {(story: import('../lib/archive.js').ArchiveStory) => string} hrefOf
 * @property {(subject: { label: string }, set: import('../lib/archive.js').ArchiveStory[]) => import('../lib/archive.js').ArchiveStory} leadOn
 * @property {(set: import('../lib/archive.js').ArchiveStory[]) => import('../lib/archive.js').ArchiveStory} leadOf
 * @property {(slug: string) => ReturnType<typeof threadOf>} threadFor
 * @property {(label: string) => string} place
 * @property {(location: string) => boolean} isCountry a dateline that names a whole country
 * @property {(iso2: string) => string} countryLabel
 */

/**
 * @param {{ contentDir: string, windowStart: string, countryPages: Set<string>, visit?: (article: any) => void }} opts
 *   `windowStart`: the first day with article pages; `countryPages`: ISO2 codes with one;
 *   `visit`: called with every article as it is read
 * @returns {Promise<Archive>}
 */
export async function buildArchiveIndex({ contentDir, windowStart, countryPages, visit }) {
  const [{ CC_TO_TOPOJSON_NAME, codeFromTopojsonName }, { displayCountryName, displayLocation }, { COUNTRY_DATA }] =
    await Promise.all([loadShared('countries/iso.ts'), loadShared('place-names.ts'), loadShared('countries/country-data.ts')])

  const { stories, unreadable } = readArchive(contentDir, visit)
  if (unreadable.length) console.warn(`  Archive: ${unreadable.length} unreadable, first ${unreadable[0]}`)

  const countryNames = new Map()
  const labels = new Map()
  for (const [iso, name] of Object.entries(CC_TO_TOPOJSON_NAME)) {
    const label = displayCountryName(name) ?? name
    labels.set(iso, label)
    countryNames.set(name, iso)
    countryNames.set(label, iso)
  }
  /** Before the capitals join them: a dateline that is one of these is a whole country. */
  const countryLevel = new Set(countryNames.keys())
  for (const [name, { capital }] of Object.entries(COUNTRY_DATA)) {
    const iso = codeFromTopojsonName(name)
    // Al-Quds is a subject of its own, and nobody's shorthand for a government.
    if (iso && capital && capital !== 'Al-Quds' && !countryNames.has(capital)) countryNames.set(capital, iso)
  }
  // An outlet's country can be one the atlas has no outline for: Singapore,
  // Hong Kong, Malta.
  const regions = new Intl.DisplayNames('en-GB', { type: 'region', fallback: 'code' })
  const countryLabel = (iso) => labels.get(iso) ?? (/^[A-Z]{2}$/.test(iso) ? (regions.of(iso) ?? iso).replace(/ SAR China$/, '') : iso)
  const place = (label) => displayLocation(label) ?? label

  const { subjects, countries, byStory } = indexSubjects(stories, {
    countryNames,
    countryLabel,
    hasCountryPage: (iso) => countryPages.has(iso),
    placeLabel: place,
  })
  const subjectsOf = (slug) => byStory.get(slug) ?? []
  const { neighbours, leadOf } = linkStories(stories, subjectsOf)

  /** @type {Map<string, import('../lib/archive.js').ArchiveStory[]>} */
  const days = new Map()
  for (const s of [...stories].sort((a, b) => a.day.localeCompare(b.day) || a.t - b.t)) {
    const day = days.get(s.day)
    if (day) day.push(s)
    else days.set(s.day, [s])
  }
  const dayList = [...days.keys()]
  const bySlug = new Map(stories.map((s) => [s.slug, s]))
  // A story's thread is on its page and in its card's payload.
  const threads = new Map()
  const threadFor = (slug) => {
    if (!threads.has(slug)) threads.set(slug, threadOf(neighbours(slug), bySlug.get(slug)?.t ?? 0))
    return threads.get(slug)
  }

  return {
    stories,
    bySlug,
    days,
    weeks: weeksBetween(Date.parse(dayList[0]), Date.parse(dayList[dayList.length - 1])),
    subjects,
    countries,
    subjectsOf,
    hrefOf: (s) => (s.day >= windowStart ? `/a/${s.slug}` : `/day/${s.day}#${s.slug}`),
    leadOf,
    leadOn: ({ label }, set) => {
      const word = keyWord(label)
      return leadOf(set, (s) => fold(`${s.title} ${s.blocks[0] ?? ''}`).includes(word))
    },
    threadFor,
    place,
    isCountry: (location) => countryLevel.has(location) || countryLevel.has(place(location)),
    countryLabel,
  }
}

/**
 * The subjects a set of stories is about beyond the one asked for, by how much
 * the two have to do with each other: the stories they share against all that
 * either has. By the count alone every subject's company is the United States.
 *
 * @param {Archive} archive
 * @param {import('../lib/archive.js').ArchiveStory[]} set
 * @param {{ not?: string, limit?: number, min?: number, kinds?: string[] }} [opts]
 * @returns {{ subject: import('../lib/subjects.js').Subject, n: number }[]}
 */
export function companyOf(archive, set, { not = '', limit = 10, min = 3, kinds = ['subject'] } = {}) {
  /** @type {Map<import('../lib/subjects.js').Subject, number>} */
  const n = new Map()
  for (const s of set) {
    for (const other of archive.subjectsOf(s.slug)) {
      if (other.href !== not && kinds.includes(other.kind)) n.set(other, (n.get(other) ?? 0) + 1)
    }
  }
  return [...n]
    .filter(([, shared]) => shared >= min)
    .map(([subject, shared]) => ({ subject, n: shared, near: shared / Math.sqrt(set.length * subject.stories.length) }))
    .sort((a, b) => b.near - a.near)
    .slice(0, limit)
    .map(({ subject, n: shared }) => ({ subject, n: shared }))
}

/**
 * A subject's weeks, each with its count and the story that stands for it.
 *
 * @param {Archive} archive
 * @param {import('../lib/subjects.js').Subject} subject
 */
export const weeksOf = (archive, subject) =>
  byWeek(subject.stories, archive.weeks).map((set) => ({
    n: set.length,
    lead: set.length ? archive.leadOn(subject, set) : null,
  }))
