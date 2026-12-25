// A page for everything the newsroom has returned to, at /t/{id}: how often,
// where, in what company, and what happened, month by month.
//
// An article is four hundred characters on one day of a thing that may have
// been going on since spring. The site had no page about the thing. It had the
// country (`/country/{ISO2}`), which is a place, and the indicator (`/e/{id}`),
// which is a number; nobody could ask it about the Epstein files, the Ebola
// outbreak or Andy Burnham.
//
// The body of the page is an account and not a list. Each month is given by
// the one story that stands for it (`leadOn`), so that a year of a subject is
// ten headlines read downward, and the rest of the month is folded under it.
// A country's page prints the same account (`historyHtml`).

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { escHtml } from '../lib/html.js'
import { writePage } from '../lib/page-css.js'
import { count, dayInMonth, dayWords, monthWords, stories as storiesWord, storyRow } from '../lib/story-rows.js'
import { companyOf, weeksOf } from './archive-index.js'
import { pulseHtml } from './pulse-html.js'
import { placesOf, worldMapHtml } from './world-map.js'

/** A month with this few stories is printed whole, each with its sentence. */
const OPEN_MONTH = 4
/** The month still being written shows this many more after its lead. */
const LATEST = 4
/**
 * And a fold holds this many. The United States has 260 stories in a month:
 * the ones the wires carried widest are the ones a reader is looking for, and
 * the days' own pages hold the rest.
 */
const FOLD = 60

/** A list of links, each with its count: `Tehran 120  Washington 88`. */
const counted = (items) =>
  items
    .map(({ label, n, href }) => `<li>${href ? `<a href="${escHtml(href)}">${escHtml(label)}</a>` : escHtml(label)} <span class="count">${count(n)}</span></li>`)
    .join('')

/** One row of the page's ledger: a word in the gutter and what it holds. */
const ledgerRow = (title, items) => (items.length ? `<div class="facts-row"><dt>${title}</dt><dd><ul class="counted">${counted(items)}</ul></dd></div>` : '')

/**
 * The months, newest first.
 *
 * @param {import('./archive-index.js').Archive} archive
 * @param {{ label: string }} subject
 * @param {import('../lib/archive.js').ArchiveStory[]} list oldest first
 * @param {string} heading the level of a month's heading, `h2` or `h3`
 */
export function historyHtml(archive, subject, list, heading = 'h2') {
  /** @type {Map<string, import('../lib/archive.js').ArchiveStory[]>} */
  const months = new Map()
  for (const s of list) {
    const m = s.day.slice(0, 7)
    const month = months.get(m)
    if (month) month.push(s)
    else months.set(m, [s])
  }
  const newest = [...months.keys()].pop()
  const row = (s, opts) => storyRow(s, archive.hrefOf(s), dayInMonth(s.day), opts)
  return [...months].reverse().map(([month, set]) => {
    const latest = [...set].reverse()
    const open = (() => {
      if (set.length <= OPEN_MONTH) return latest
      const lead = archive.leadOn(subject, set)
      return month === newest ? [lead, ...latest.filter((s) => s !== lead).slice(0, LATEST)] : [lead]
    })()
    const rest = latest.filter((s) => !open.includes(s))
    const folded =
      rest.length > FOLD
        ? [...rest].sort((a, b) => b.coverage - a.coverage || b.t - a.t).slice(0, FOLD).sort((a, b) => b.t - a.t)
        : rest
    const more = folded.length < rest.length ? `${folded.length} of ${count(rest.length)} more` : `${rest.length} more`
    return (
      `<section class="history-month" id="${month}">` +
      `<${heading} class="history-month-name">${monthWords(month)} <span class="count">${count(set.length)}</span></${heading}>` +
      `<div><ol class="story-rows${set.length > OPEN_MONTH ? ' story-rows--lead' : ''}">${open.map((s) => row(s)).join('')}</ol>` +
      (folded.length
        ? `<details class="fold"><summary>${more}</summary><ol class="story-rows story-rows--index">${folded.map((s) => row(s, { hook: false })).join('')}</ol></details>`
        : '') +
      `</div></section>`
    )
  }).join('\n')
}

/**
 * What stands between a subject's title and its months: its weeks, its places,
 * its company, and whose reporting it is.
 *
 * @param {import('./archive-index.js').Archive} archive
 * @param {import('../lib/subjects.js').Subject} subject
 */
export function subjectFigures(archive, subject) {
  const list = subject.stories
  const places = placesOf(list, archive.place)
  const outlets = new Map()
  for (const s of list) {
    for (const iso of new Set(s.sources.map((x) => x.country).filter(Boolean))) outlets.set(iso, (outlets.get(iso) ?? 0) + 1)
  }
  const company = (kinds, limit) =>
    companyOf(archive, list, { not: subject.href, kinds, limit, min: Math.max(2, Math.ceil(list.length / 60)) }).map(({ subject: s, n }) => ({ label: s.label, n, href: s.href }))
  // By name: a city can stand in two of the map's cells, and `Accra 1, Accra 1`
  // was on 93 pages.
  const datelines = new Map()
  for (const p of places) if (p.name) datelines.set(p.name, (datelines.get(p.name) ?? 0) + p.n)
  return {
    pulse: pulseHtml(archive, subject.label, weeksOf(archive, subject)),
    map: worldMapHtml(places),
    ledger:
      `<dl class="facts">` +
      ledgerRow('With', company(['subject'], 12)) +
      ledgerRow('Countries', company(['country'], 8)) +
      ledgerRow('Datelines', [...datelines].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([label, n]) => ({ label, n }))) +
      ledgerRow(
        'Told from',
        [...outlets].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([iso, n]) => ({ label: archive.countryLabel(iso), n })),
      ) +
      `</dl>`,
  }
}

/** Since when, in the words the header uses. */
export const sinceWords = (list) => `${storiesWord(list.length)} since ${dayWords(list[0].day)}`

/**
 * @param {{ archive: import('./archive-index.js').Archive, page: (opts: any) => string, distDir: string }} opts
 */
export function buildSubjectPages({ archive, page, distDir }) {
  mkdirSync(join(distDir, 't'), { recursive: true })
  for (const subject of archive.subjects.values()) {
    const { pulse, map, ledger } = subjectFigures(archive, subject)
    const latest = subject.stories[subject.stories.length - 1]
    writePage(
      join(distDir, 't', `${subject.id}.html`),
      page({
        path: subject.href,
        title: subject.label,
        description: `${subject.label} in the news: ${sinceWords(subject.stories)}, month by month. Latest: ${latest.title}.`,
        content:
          `<article class="subject-page">` +
          `<header class="subject-header"><h1 class="t-display">${escHtml(subject.label)}</h1><p class="subject-since">${sinceWords(subject.stories)}</p></header>` +
          pulse +
          `<div class="subject-where">${map}${ledger}</div>` +
          `<div class="history">${historyHtml(archive, subject, subject.stories)}</div>` +
          `</article>`,
      }),
    )
  }
  return { count: archive.subjects.size }
}
