// /explore and /subjects: the ways into fifteen thousand stories that are not
// the map and not the clock.
//
// The map answers "what is happening, and where". Everything here answers a
// question the map cannot, because each is about the whole of what has been
// printed: what filled a month and then left, what the same event was called
// in three capitals, where nobody has reported from since June.
//
// Finite, like the rest of the site. The page is the same for everyone who
// opens it between two cycles, nothing on it is chosen for its reader, and it
// ends.
//
// Every count is of zuhd.news's own stories, and the page says so. A subject
// that came and went here is one this newsroom stopped printing, which is most
// often because it was over and is sometimes a thing to notice about us.

import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { escHtml, smartQuotes } from '../lib/html.js'
import { writePage } from '../lib/page-css.js'
import { isoDay } from '../lib/period.js'
import { comingUp } from '../lib/promises.js'
import { WEEK_MS, burst, byWeek, distinct, peakOf, rising } from '../lib/pulse.js'
import { subjectId } from '../lib/subjects.js'
import { count, dayWords, longDay, monthWords, stories as storiesWord } from '../lib/story-rows.js'
import { barsHtml, monthAxisHtml } from './pulse-html.js'
import { countryShapes, WORLD_H, WORLD_W } from './world-map.js'

const DAY_MS = 86_400_000

/** How many subjects the figure of what came and went has room for. */
const SPELLS = 22
/** A subject that came and went: this much of it in its busiest six weeks… */
const SPELL_BURST = 0.52
/** …with this many stories, this many of them in its best week… */
const SPELL_STORIES = 12
const SPELL_PEAK = 4
/** …and that week this far behind us, or it has not gone. */
const SPELL_OVER_WEEKS = 3

/** @typedef {import('./archive-index.js').Archive} Archive */
/** @typedef {import('../lib/subjects.js').Subject} Subject */
/** @typedef {import('../lib/archive.js').ArchiveStory} ArchiveStory */

/** The rows run a year: past that a week is thinner than the gap beside it. */
const ROW_WEEKS = 52
const rowWeeks = (archive) => archive.weeks.slice(-ROW_WEEKS)

/** Each subject and country with its weekly counts. */
const counted = (archive) =>
  [...archive.subjects.values(), ...archive.countries.values()].map((subject) => {
    const sets = byWeek(subject.stories, rowWeeks(archive))
    return { ...subject, sets, counts: sets.map((s) => s.length) }
  })

/**
 * Whether a subject is a matter that began and ended. `Diesel fuel` and
 * `Floods` bunch as an election does, by season and by price, and have no
 * story to have gone. What the figure wants is names.
 */
const isName = (label) => /\s\p{Lu}|^\p{Lu}[\p{Lu}\d]|\d/u.test(label)

/**
 * What came and went, in the order it came.
 *
 * @param {Archive} archive
 * @param {ReturnType<typeof counted>} all
 */
export function spells(archive, all) {
  const candidates = all
    .filter((s) => s.kind === 'country' || isName(s.label))
    .map((s) => ({ ...s, peak: peakOf(s.counts), burst: burst(s.counts) }))
    .filter(
      (s) =>
        s.stories.length >= SPELL_STORIES &&
        s.counts[s.peak] >= SPELL_PEAK &&
        s.burst >= SPELL_BURST &&
        s.peak < s.counts.length - SPELL_OVER_WEEKS,
    )
    .sort((a, b) => b.burst ** 2 * Math.sqrt(b.stories.length) - a.burst ** 2 * Math.sqrt(a.stories.length))
  // One headline is one row's: a lockdown in Delhi was the police's busiest
  // week and the election commissioner's.
  const led = new Set()
  return distinct(candidates, SPELLS * 2, 0.35)
    .map((s) => ({ ...s, lead: archive.leadOn(s, s.sets[s.peak]) }))
    .filter((s) => spotFor(s, s.lead).clear && !led.has(s.lead.slug) && led.add(s.lead.slug))
    .slice(0, SPELLS)
    .sort((a, b) => a.peak - b.peak || b.counts[b.peak] - a.counts[a.peak])
}

/** A bar lower than this passes under a headline set above it. */
const LOW = 0.4
/** A headline's letters to a week, where the page is at its narrowest with room for one. */
const LETTERS_A_WEEK = 2.7

/**
 * Where the peak's headline goes: beside it, or beside the last tall bar next
 * to it, on whichever side has weeks low enough to run over.
 *
 * @param {number[]} counts
 * @param {number} peak
 * @param {number} run the weeks the headline runs over
 * @returns {{ before: boolean, week: number, clear: boolean }} `week`: the bar it
 *   stands against; `clear`: whether it runs over none as tall as itself
 */
export function headlineSpot(counts, peak, run) {
  const tall = (i) => (counts[i] ?? 0) > LOW * counts[peak]
  const side = (step) => {
    let i = peak
    while (tall(i + step)) i += step
    let blocked = 0
    for (let k = 1; k <= run; k++) {
      const w = i + k * step
      if (w < 0 || w >= counts.length || tall(w)) blocked++
    }
    return { before: step < 0, week: i, clear: !blocked, cost: blocked * 2 + Math.abs(i - peak) }
  }
  const [after, before] = [side(1), side(-1)]
  const { cost: _, ...spot } = before.cost < after.cost ? before : after
  return spot
}

const spotFor = (s, lead) => headlineSpot(s.counts, s.peak, Math.ceil(lead.title.length / LETTERS_A_WEEK))

/** One subject's row: its name, its weeks, and the headline of its busiest. */
const spellRow = (archive, { lead, ...s }) => {
  const weeks = s.counts.length
  const { before: left, week } = spotFor(s, lead)
  const at = left ? `right:${(((weeks - week) / weeks) * 100).toFixed(1)}%` : `left:${(((week + 1) / weeks) * 100).toFixed(1)}%`
  return (
    `<li class="spell"><a class="spell-name" href="${s.href}">${escHtml(s.label)}</a>` +
    `<div class="spell-track"><div class="pulse-bars" style="--weeks:${weeks}" aria-hidden="true">${barsHtml(s.counts)}</div>` +
    `<a class="spell-lead" style="${at}" href="${escHtml(archive.hrefOf(lead))}">${escHtml(lead.title)}</a></div></li>`
  )
}

const steadyRow = (s) =>
  `<li class="spell spell--steady"><a class="spell-name" href="${s.href}">${escHtml(s.label)}</a>` +
  `<div class="spell-track"><div class="pulse-bars" style="--weeks:${s.counts.length}" aria-hidden="true">${barsHtml(s.counts)}</div></div></li>`

/** What the last seven days had more of than an ordinary week, and the story that led each. */
const risingNow = (archive, now) => {
  const led = new Set()
  return distinct(
    [...archive.subjects.values(), ...archive.countries.values()]
      .map((s) => ({ ...s, ...rising(s.stories, now) }))
      .filter((s) => s.week >= 4 && s.lift >= 2.5)
      .sort((a, b) => b.lift * Math.sqrt(b.week) - a.lift * Math.sqrt(a.week)),
    12,
  )
    .map((s) => ({ ...s, lead: archive.leadOn(s, s.stories.filter((x) => x.t > now - WEEK_MS)) }))
    // Chile and copper are one mine this week.
    .filter(({ lead }) => !led.has(lead.slug) && led.add(lead.slug))
    .slice(0, 6)
}

/**
 * Stories whose outlets did not agree on what they were about: three tellings
 * or more, from as many countries, the farthest apart first.
 *
 * @param {Archive} archive
 * @param {number} now
 */
export function tellings(archive, now, limit = 4) {
  const seen = new Set()
  const out = []
  const recent = archive.stories
    .filter((s) => s.t > now - 14 * DAY_MS)
    .map((s) => {
      const told = new Map()
      for (const x of s.sources) if (x.angle && x.country && !told.has(x.country)) told.set(x.country, x)
      return { story: s, told: [...told.values()] }
    })
    .filter(({ story, told }) => told.length >= 3 && (story.divergence ?? 0) > 0.3)
    .sort((a, b) => b.told.length * (b.story.divergence ?? 0) - a.told.length * (a.story.divergence ?? 0))
  for (const entry of recent) {
    const about = archive.subjectsOf(entry.story.slug).map((s) => s.id)
    // Four stories and not one war four times.
    if (about.filter((id) => seen.has(id)).length > 1) continue
    for (const id of about) seen.add(id)
    out.push(entry)
    if (out.length === limit) break
  }
  return out
}

const tellingHtml = (archive, { story, told }) =>
  `<article class="telling"><h3><a href="${escHtml(archive.hrefOf(story))}">${escHtml(story.title)}</a></h3>` +
  `<p class="telling-hook">${escHtml(story.blocks[0] ?? '')}</p><dl>` +
  told
    .slice(0, 4)
    .map((x) => `<div><dt>${escHtml(x.name)} <span>${escHtml(archive.countryLabel(x.country))}</span></dt><dd>${escHtml(smartQuotes(x.angle))}</dd></div>`)
    .join('') +
  `</dl></article>`

/** How long ago, in steps a reader has a feel for: a week, a month, a season, longer. */
const SILENCE = [
  { days: 7, word: 'This week' },
  { days: 31, word: 'This month' },
  { days: 92, word: 'Last three months' },
  { days: Infinity, word: 'Longer ago' },
]

/**
 * The world by how long since each country was last in a story.
 *
 * @param {Archive} archive
 * @param {number} now
 * @param {(name: string) => string | undefined} codeOf an atlas name to its ISO2
 * @param {Set<string>} pages the countries with a page
 */
const silenceHtml = (archive, now, codeOf, pages) => {
  const last = (iso) => archive.countries.get(iso)?.stories.at(-1) ?? null
  // Somaliland is drawn by the atlas and has no code; it is a subject here.
  const byName = (name) => archive.subjects.get(subjectId(name))?.stories.at(-1) ?? null
  const stepOf = (story) => (story ? SILENCE.findIndex((s) => (now - story.t) / DAY_MS <= s.days) : SILENCE.length)
  const shapes = countryShapes()
    .map(({ name, d }) => {
      const iso = codeOf(name) ?? ''
      const story = last(iso) ?? byName(name)
      // An outline with no page and no story is not a silence of ours: the
      // Kerguelen Islands have a coast and no news.
      const step = story || pages.has(iso) ? stepOf(story) : 'none'
      const words = `${(iso && archive.countryLabel(iso)) || name}: ${story ? `${dayWords(story.day)}, ${story.title}` : 'no story yet'}`
      const path = `<path class="silence-${step}" d="${d}"><title>${escHtml(words)}</title></path>`
      return pages.has(iso) ? `<a href="/country/${iso}" tabindex="-1">${path}</a>` : path
    })
    .join('')
  const quiet = [...pages]
    .map((iso) => ({ iso, story: last(iso) }))
    .filter((c) => c.story && (now - c.story.t) / DAY_MS > 60)
    .sort((a, b) => (a.story?.t ?? 0) - (b.story?.t ?? 0))
  const never = [...pages].filter((iso) => !last(iso)).sort((a, b) => archive.countryLabel(a).localeCompare(archive.countryLabel(b)))
  const link = (iso) => `<a href="/country/${iso}">${escHtml(archive.countryLabel(iso))}</a>`
  return (
    `<div class="silence-map" aria-hidden="true"><svg viewBox="0 0 ${WORLD_W} ${WORLD_H}">${shapes}</svg></div>` +
    `<ul class="silence-key" aria-hidden="true">${[...SILENCE.map((s) => s.word), 'Never'].map((w, i) => `<li><i class="silence-${i}"></i>${w}</li>`).join('')}</ul>` +
    `<dl class="facts">` +
    (quiet.length
      ? `<div class="facts-row"><dt>Longest since</dt><dd><ol class="silence-list">${quiet
          .slice(0, 8)
          .map(({ iso, story }) => `<li>${link(iso)} <time datetime="${story?.day}">${dayWords(story?.day)}</time> <a class="silence-story" href="${escHtml(archive.hrefOf(/** @type {ArchiveStory} */ (story)))}">${escHtml(story?.title)}</a></li>`)
          .join('')}</ol></dd></div>`
      : '') +
    (never.length ? `<div class="facts-row"><dt>No story yet</dt><dd><p>${never.map(link).join(', ')}</p></dd></div>` : '') +
    `</dl>`
  )
}

/** Every day as its number, a month to a line. */
const calendarHtml = (archive) => {
  const months = new Map()
  for (const day of archive.days.keys()) {
    const m = day.slice(0, 7)
    const list = months.get(m)
    if (list) list.push(day)
    else months.set(m, [day])
  }
  return `<dl class="calendar">${[...months]
    .reverse()
    .map(
      ([month, days]) =>
        `<div><dt>${monthWords(month, month.endsWith('-01'))}</dt><dd>${days
          .map((day) => `<a href="/day/${day}" style="--d:${Number(day.slice(8))}" aria-label="${longDay(day)}">${Number(day.slice(8))}</a>`)
          .join('')}</dd></div>`,
    )
    .join('')}</dl>`
}

/** The day this many months back, or the nearest before it with a page. */
const earlier = (archive, today, months) => {
  const d = new Date(today)
  const date = d.getUTCDate()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() - months)
  d.setUTCDate(Math.min(date, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()))
  const day = isoDay(d)
  return archive.days.has(day) ? day : null
}

/**
 * What our own stories said is due in the weeks ahead, each to the story that
 * said so.
 *
 * @param {Archive} archive
 * @param {import('../lib/promises.js').Promise_[]} promises
 * @param {number} now
 */
const dueHtml = (archive, promises, now) =>
  comingUp(promises.filter((p) => archive.bySlug.has(p.slug)), now)
    .map((p) => `<li><a href="${escHtml(archive.hrefOf(archive.bySlug.get(p.slug)))}"><time datetime="${p.due}">${dayWords(p.due)}</time><span class="past-lead">${escHtml(smartQuotes(p.event))}</span></a></li>`)
    .join('')

const section = (id, title, note, body) =>
  `<section class="explore-section" id="${id}"><header><h2>${title}</h2>${note ? `<p>${note}</p>` : ''}</header>${body}</section>`

/**
 * @param {{
 *   archive: Archive,
 *   page: (opts: any) => string,
 *   distDir: string,
 *   now: number,
 *   codeOf: (name: string) => string | undefined,
 *   countryPages: Set<string>,
 *   promises?: import('../lib/promises.js').Promise_[],
 * }} opts
 */
export function buildExplorePage({ archive, page, distDir, now, codeOf, countryPages, promises = [] }) {
  const all = counted(archive)
  const first = archive.stories[0]
  const today = [...archive.days.keys()].at(-1)
  const gone = spells(archive, all)
  const steady = distinct(
    all
      .filter((s) => s.kind === 'subject' && s.counts.filter(Boolean).length >= s.counts.length * 0.95)
      .sort((a, b) => b.stories.length - a.stories.length),
    7,
    0.5,
  )
  const up = risingNow(archive, now)
  const told = tellings(archive, now)
  const due = dueHtml(archive, promises, now)
  const past = [1, 3, 6, 9].flatMap((months) => {
    const day = earlier(archive, today, months)
    return day ? [{ months, day, lead: archive.leadOf(archive.days.get(day) ?? []) }] : []
  })
  const word = { 1: 'A month ago', 3: 'Three months ago', 6: 'Six months ago', 9: 'Nine months ago' }

  const content =
    `<div class="explore-page">` +
    `<header class="explore-header"><h1 class="t-display">Explore</h1>` +
    `<p>${count(archive.stories.length)} stories since ${dayWords(first.day)}</p>` +
    `<nav class="explore-ways" aria-label="Ways in"><a href="/subjects">All ${count(archive.subjects.size)} subjects</a><a href="/day/${today}">Today</a><a href="#days" data-island-auto="any-day">Random day</a></nav></header>` +
    (due ? section('due', 'Due', 'Dates our stories gave', `<ol class="past due">${due}</ol>`) : '') +
    section(
      'gone',
      'Peaks',
      'Stories a week, each row to its own scale',
      `<div class="spells">${monthAxisHtml(rowWeeks(archive))}<ol>${gone.map((s) => spellRow(archive, s)).join('')}</ol></div>`,
    ) +
    section(
      'stayed',
      'Constant',
      '',
      `<div class="spells"><ol>${steady.map(steadyRow).join('')}</ol></div>`,
    ) +
    (up.length
      ? section(
          'now',
          'Rising',
          '',
          `<ol class="rising">${up
            .map(
              (s) =>
                `<li><a class="rising-name" href="${s.href}">${escHtml(s.label)}</a><span class="count">${storiesWord(s.week)}, of ${count(s.stories.length)} in all</span><a class="rising-lead" href="${escHtml(archive.hrefOf(s.lead))}">${escHtml(s.lead.title)}</a></li>`,
            )
            .join('')}</ol>`,
        )
      : '') +
    (told.length
      ? section(
          'tellings',
          'Framing',
          '',
          `<div class="tellings">${told.map((t) => tellingHtml(archive, t)).join('')}</div>`,
        )
      : '') +
    section(
      'silence',
      'Least covered',
      'Each country’s last story',
      silenceHtml(archive, now, codeOf, countryPages),
    ) +
    section(
      'days',
      'By day',
      '',
      `<ol class="past">${past
        .map(({ months, day, lead }) => `<li><a href="/day/${day}"><span>${word[months]}</span><time datetime="${day}">${dayWords(day)}</time></a><a class="past-lead" href="${escHtml(archive.hrefOf(lead))}">${escHtml(lead.title)}</a></li>`)
        .join('')}</ol>${calendarHtml(archive)}`,
    ) +
    `</div>`

  writePage(
    join(distDir, 'explore.html'),
    page({
      path: '/explore',
      title: 'Explore',
      description: `${count(archive.stories.length)} stories since ${dayWords(first.day)}, by subject, country and day.`,
      bodyClass: 'explore-page-body',
      content,
    }),
  )
  return { gone: gone.length, tellings: told.length }
}

/**
 * What an index sorts a subject by: its name as written, less an article. A
 * person is under their first name, since nothing here says which of the names
 * are people's; the field above the list finds either.
 */
const filed = (label) => label.normalize('NFD').replace(/\p{M}/gu, '').replace(/^(?:the|al-)\s*/i, '')

/**
 * The index at the back of the book.
 *
 * @param {{ archive: Archive, page: (opts: any) => string, distDir: string }} opts
 */
export function buildSubjectIndex({ archive, page, distDir }) {
  const letters = new Map()
  const entries = [...archive.subjects.values(), ...archive.countries.values()]
    .map((s) => ({ s, key: filed(s.label) }))
    .sort((a, b) => a.key.localeCompare(b.key, 'en', { sensitivity: 'base', numeric: true }))
  for (const { s, key } of entries) {
    const letter = /^[a-z]/i.test(key) ? key[0].toUpperCase() : '0–9'
    const list = letters.get(letter)
    if (list) list.push(s)
    else letters.set(letter, [s])
  }
  // The same names for the map's switcher: label, id, how many stories. The
  // most written about first, since that is how a query's ties fall. The
  // countries are there already, as places on the map.
  writeFileSync(
    join(distDir, 'api', 'subjects.json'),
    JSON.stringify({
      subjects: [...archive.subjects.values()]
        .sort((a, b) => b.stories.length - a.stories.length)
        .map((s) => [s.label, s.id, s.stories.length]),
    }),
  )
  writePage(
    join(distDir, 'subjects.html'),
    page({
      path: '/subjects',
      title: 'Subjects',
      description: `${count(entries.length)} subjects and countries in the news, and how many stories each has.`,
      bodyClass: 'explore-page-body',
      content:
        `<div class="index-page" data-island-auto="index-filter">` +
        `<header class="explore-header"><h1 class="t-display">Subjects</h1>` +
        `<p>${count(entries.length)} subjects and countries, by number of stories</p></header>` +
        `<nav class="index-letters" aria-label="Letters">${[...letters.keys()].map((l) => `<a href="#${l}">${l}</a>`).join('')}</nav>` +
        [...letters]
          .map(
            ([letter, list]) =>
              `<section class="index-letter" id="${letter}"><h2>${letter}</h2><ul>${list
                .map((s) => `<li><a href="${s.href}">${escHtml(s.label)}</a> <span class="count">${count(s.stories.length)}</span></li>`)
                .join('')}</ul></section>`,
          )
          .join('') +
        `</div>`,
    }),
  )
  return { count: entries.length }
}
