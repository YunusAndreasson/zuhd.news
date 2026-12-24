// What came before an article and what has happened since, and what it belongs
// to: the two ways on from a story.
//
// An article ended at `Previous` and `Next`, which are the stories that
// happened to be published on either side of it. A reader who had just read
// that Congress overrode the Epstein veto was offered a bus crash.

import { escHtml } from '../lib/html.js'
import { shortDay, storyRow } from '../lib/story-rows.js'

/** How many subjects the row names. */
const ABOUT = 6
/** And how many the map's card does, which is half the width. */
const CARD_ABOUT = 3

/**
 * The thread, or nothing: half of all stories are the first and last the
 * newsroom has printed of their matter, and a page that says so by silence
 * says it best.
 *
 * @param {import('./archive-index.js').Archive} archive
 * @param {string} slug
 */
export function storyThreadHtml(archive, slug) {
  const story = archive.bySlug.get(slug)
  if (!story) return ''
  const { before, since } = archive.threadFor(slug)
  if (!before.length && !since.length) return ''
  const year = story.day.slice(0, 4)
  const row = (s) => storyRow(s, archive.hrefOf(s), shortDay(s.day, year))
  // Where this story stands is only a question once something follows it.
  const here = since.length
    ? `<li class="story-row story-row--here" aria-current="true"><time class="story-row-date" datetime="${story.day}">${shortDay(story.day)}</time><div>This story</div></li>`
    : ''
  return (
    `<section class="story-thread" aria-labelledby="thread-title">` +
    `<h2 class="story-thread-title" id="thread-title">${before.length ? 'The story so far' : 'Since then'}</h2>` +
    `<ol class="story-rows story-rows--thread">${before.map(row).join('')}${here}${since.map(row).join('')}</ol></section>`
  )
}

/**
 * The same for the map's story card, on `/api/story/{slug}.json`: a row is
 * its day, headline, address and place. A key only where there is something under it.
 *
 * @param {import('./archive-index.js').Archive} archive
 * @param {string} slug
 */
export function storyThreadJson(archive, slug) {
  const story = archive.bySlug.get(slug)
  if (!story) return {}
  const { before, since } = archive.threadFor(slug)
  const year = story.day.slice(0, 4)
  // Where each was, for the path the map draws. Only for a row that names a
  // country or a subject this story does: the words alone can pair two strikes
  // by unpaid nurses, which is a fair row in a list and a false line on a map.
  // And only between towns: `United States` stands in the middle of Kansas, and
  // a line to it from San Francisco is a journey nobody made.
  const own = new Set(archive.subjectsOf(slug).map((s) => s.id))
  const town = (s) => s.lat !== null && s.lng !== null && !archive.isCountry(s.location)
  const onPath = (s) => town(story) && town(s) && archive.subjectsOf(s.slug).some((x) => own.has(x.id))
  const row = (s) => ({
    slug: s.slug,
    title: s.title,
    day: shortDay(s.day, year),
    href: archive.hrefOf(s),
    ...(onPath(s) ? { at: [s.lng, s.lat], loc: archive.place(s.location) } : {}),
  })
  // The countries are tagged in the card's prose.
  const subjects = archive.subjectsOf(slug).filter((s) => s.kind !== 'country').slice(0, CARD_ABOUT)
  return {
    ...(before.length || since.length ? { thread: { before: before.map(row), since: since.map(row) } } : {}),
    ...(subjects.length ? { subjects: subjects.map(({ label, href }) => ({ label, href })) } : {}),
  }
}

/**
 * The ledger's row of subjects: what the story is about, each a page of its
 * own. The countries come after the subjects, and only as many as there is
 * room for: the prose links them already.
 *
 * @param {import('./archive-index.js').Archive} archive
 * @param {string} slug
 */
export function aboutRowHtml(archive, slug) {
  const all = archive.subjectsOf(slug)
  if (!all.length) return ''
  const links = all.slice(0, ABOUT).map((s) => `<a href="${s.href}">${escHtml(s.label)}</a>`)
  return `<p class="article-about"><span class="ledger-label">About</span>${links.join(', ')}</p>`
}
