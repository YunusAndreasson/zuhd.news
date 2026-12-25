// A page for every day the newsroom has published, at /day/{date}: the whole
// day's paper, set as one.
//
// This is where a story goes when its fortnight at `/a/{slug}` is over. Until
// these pages a story left the site on its fifteenth day: the address answered
// `Page not found` and fifteen thousand articles were on the disk and on no
// page. Each stands here in full, with its chain of sources and its
// corrections, under its own slug as the anchor, and `archive-redirect.js`
// brings the old address to it.
//
// Nothing on a page says when it was built. A day that is over is the same
// file on every build after, so three hundred of them cost a deployment one.

import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { isnadLinks, renderCorrections } from '../lib/article-chain.js'
import { escHtml } from '../lib/html.js'
import { writePage } from '../lib/page-css.js'
import { CATEGORIES } from '../lib/schema.js'
import { longDay, stories as storiesWord } from '../lib/story-rows.js'
import { companyOf } from './archive-index.js'
import { placesOf, worldMapHtml } from './world-map.js'

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1)

/** The subjects a story's foot names: its rarest, which say what it is about. */
const ABOUT = 2

/**
 * One story, whole. Its headline is a link either way: to the article's own
 * page while it has one, and to itself after, which is the address to send.
 */
const storyHtml = (archive, story, level = 'h3') => {
  const place = archive.place(story.location)
  const [hook = '', ...rest] = story.blocks
  const about = archive.subjectsOf(story.slug).filter((s) => s.kind === 'subject').slice(0, ABOUT)
  const isnad = isnadLinks(story.sources, story.countries)
  const href = archive.hrefOf(story)
  return (
    `<article class="day-story" id="${escHtml(story.slug)}">` +
    `<${level}><a href="${escHtml(href.includes('#') ? href.slice(href.indexOf('#')) : href)}">${escHtml(story.title)}</a></${level}>` +
    `<p class="day-story-hook">${place ? `<strong>${escHtml(place)}</strong> — ` : ''}${escHtml(hook)}</p>` +
    rest.map((p) => `<p>${escHtml(p)}</p>`).join('') +
    // One block's id for a page of many stories: the notice is under its own story here.
    renderCorrections(story.corrections).replace(' id="corrections"', '') +
    `<p class="day-story-foot">${isnad.length ? `<span>${isnad.join(', ')}</span>` : ''}` +
    about.map((s) => `<a class="day-story-about" href="${s.href}">${escHtml(s.label)}</a>`).join('') +
    `</p></article>`
  )
}

/**
 * @param {{
 *   archive: import('./archive-index.js').Archive,
 *   page: (opts: any) => string,
 *   distDir: string,
 *   categoryColour: Record<string, string>,
 * }} opts
 */
export function buildDayPages({ archive, page, distDir, categoryColour }) {
  mkdirSync(join(distDir, 'day'), { recursive: true })
  const days = [...archive.days]
  const leads = new Map(days.map(([day, set]) => [day, archive.leadOf(set)]))
  const turn = (entry, rel, word) =>
    entry
      ? `<a class="article-pagination-${rel}" href="/day/${entry[0]}" rel="${rel}"><span class="article-pagination-label">${word}</span><span class="article-pagination-title">${escHtml(longDay(entry[0]))}</span><span class="day-turn-lead">${escHtml(leads.get(entry[0]).title)}</span></a>`
      : `<span class="article-pagination-${rel}"></span>`

  days.forEach(([day, set], i) => {
    const lead = leads.get(day)
    const about = companyOf(archive, set, { limit: 7, min: 3, kinds: ['subject', 'country'] }).sort((a, b) => b.n - a.n)
    const desks = CATEGORIES.map((cat) => ({
      cat,
      // As a front page has them: what the most of the world's press carried first.
      items: set.filter((s) => s.category === cat && s !== lead).sort((a, b) => b.coverage - a.coverage || a.t - b.t),
    })).filter((d) => d.items.length)
    writePage(
      join(distDir, 'day', `${day}.html`),
      page({
        path: `/day/${day}`,
        title: longDay(day),
        description: `The news of ${longDay(day)} in ${storiesWord(set.length)}, led by ${lead.title}: ${lead.blocks[0] ?? ''}`,
        bodyClass: 'day-page-body',
        content:
          `<div class="day-page">` +
          `<header class="day-header"><h1 class="t-display"><time datetime="${day}">${longDay(day)}</time></h1>` +
          (about.length
            ? `<p class="day-about">${storiesWord(set.length)}, many of them on ${about.map(({ subject, n }) => `<span><a href="${subject.href}">${escHtml(subject.label)}</a> <span class="count">${n}</span></span>`).join(' ')}</p>`
            : `<p class="day-about">${storiesWord(set.length)}</p>`) +
          `</header>` +
          `<div class="day-lead">${storyHtml(archive, lead, 'h2')}${worldMapHtml(placesOf(set, archive.place))}</div>` +
          desks
            .map(
              ({ cat, items }) =>
                `<section class="day-desk"><h2 class="day-desk-name" style="--cat:${categoryColour[cat]}">${capitalize(cat)}</h2>` +
                `<div class="day-columns">${items.map((s) => storyHtml(archive, s)).join('')}</div></section>`,
            )
            .join('') +
          `<nav class="article-pagination" aria-label="Days">${turn(days[i - 1], 'prev', 'The day before')}${turn(days[i + 1], 'next', 'The day after')}</nav>` +
          `</div>`,
      }),
    )
  })
  return { count: days.length }
}
