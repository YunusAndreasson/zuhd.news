// A story as one line of something longer: a thread under an article, a month
// on a subject's page. Its day, its headline and its first sentence.
//
// `build/story-days.js` has the other row, and it is a different claim. That one is a
// list to pick from, so it names the outlet and the desk. This one is read
// down, as an account, and what an account needs after a headline is what
// happened.

import { escHtml } from './html.js'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const parts = (day) => {
  const [y, m, d] = day.split('-').map(Number)
  return { y, month: MONTHS[m - 1], d }
}

/** `2026-05-03` as `3 May`, or `3 May 2026` read from another year. */
export const dayWords = (day, fromYear = '') => {
  const { y, month, d } = parts(day)
  return fromYear && String(y) !== fromYear ? `${d} ${month} ${y}` : `${d} ${month}`
}

/** `2026-05-03` as `3 May`, `2026-12-17` as `17 Dec`: for a column of dates. */
export const shortDay = (day, fromYear = '') => {
  const { y, month, d } = parts(day)
  return `${d} ${month.slice(0, 3)}${fromYear && String(y) !== fromYear ? ` ${y}` : ''}`
}

/** `2026-05-03` as `Sun 3`: under a heading that has said which month. */
export const dayInMonth = (day) => `${WEEKDAYS[new Date(day).getUTCDay()].slice(0, 3)} ${parts(day).d}`

/** `2026-05-03` as `Sunday 3 May 2026`. */
export const longDay = (day) => {
  const { y, month, d } = parts(day)
  return `${WEEKDAYS[new Date(day).getUTCDay()]} ${d} ${month} ${y}`
}

/** `2026-05` as `May`, and `May 2026` with its year. */
export const monthWords = (month, year = false) => {
  const { y, month: name } = parts(`${month}-01`)
  return year ? `${name} ${y}` : name
}

/** `15522` as `15,522`. */
export const count = (n) => n.toLocaleString('en-GB')

/** `1 story`, `44 stories`. */
export const stories = (n) => `${count(n)} ${n === 1 ? 'story' : 'stories'}`

/**
 * @param {import('./archive.js').ArchiveStory} story
 * @param {string} href
 * @param {string} date its day, in the words its column uses
 * @param {{ hook?: boolean }} [opts]
 */
export const storyRow = (story, href, date, { hook = true } = {}) =>
  `<li class="story-row"><time class="story-row-date" datetime="${story.day}">${date}</time>` +
  `<div><a class="story-row-title" href="${escHtml(href)}">${escHtml(story.title)}</a>` +
  `${hook && story.blocks[0] ? `<p class="story-row-hook">${escHtml(story.blocks[0])}</p>` : ''}</div></li>`
