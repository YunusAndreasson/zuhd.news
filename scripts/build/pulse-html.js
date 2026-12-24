// A subject's life as a row of bars, one a week, and one sentence about it.
//
// HTML and not an SVG: a bar is a box in a grid, so the figure is as wide as
// its page with no text to stretch, and the months under it stand in the same
// columns. The sentence names the busiest week and the story that led it, which
// is what the bars are for; `islands/pulse.ts` rewrites it for whichever week
// the reader points at. The months below the figure say everything it does in
// words, so to a reader who hears the page it is one image with one label.

import { escHtml } from '../lib/html.js'
import { isoDay } from '../lib/period.js'
import { peakOf } from '../lib/pulse.js'
import { dayWords, stories } from '../lib/story-rows.js'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Bar heights to a fiftieth: nobody sees finer and the page is smaller. */
const share = (n, max) => Math.round((n / max) * 50) / 50

/** The bars alone. @param {number[]} counts */
export const barsHtml = (counts) => {
  const max = Math.max(1, ...counts)
  const peak = peakOf(counts)
  return counts
    .map((n, i) => (n ? `<i${i === peak ? ' class="peak"' : ''} style="--h:${share(n, max)}"></i>` : '<i></i>'))
    .join('')
}

/**
 * The months under the bars, each at the week its first day falls in.
 *
 * @param {number[]} weeks
 */
export const monthAxisHtml = (weeks) => {
  const marks = []
  for (let i = 0; i < weeks.length; i++) {
    const sunday = new Date(weeks[i] + 6 * 86_400_000)
    // A week belongs to the month its Sunday is in when the month turned in it.
    if (sunday.getUTCDate() <= 7) {
      marks.push({ i, label: sunday.getUTCMonth() === 0 ? String(sunday.getUTCFullYear()) : MONTHS[sunday.getUTCMonth()] })
    }
  }
  // The month the row opens in, where there is room to say so.
  if (weeks.length && (marks[0]?.i ?? 9) >= 3) marks.unshift({ i: 0, label: MONTHS[new Date(weeks[0]).getUTCMonth()] })
  return `<div class="pulse-months" style="--weeks:${weeks.length}" aria-hidden="true">${marks.map((m) => `<span style="grid-column:${m.i + 1}">${m.label}</span>`).join('')}</div>`
}

/** The sentence under the bars. */
export const weekSentence = ({ start, n, lead, href }, busiest) =>
  `${busiest ? 'Busiest in the' : 'The'} week of ${dayWords(isoDay(start))}, ${stories(n)}` +
  (lead ? `, among them <a href="${escHtml(href)}">${escHtml(lead)}</a>` : '')

/** JSON for an inline `<script>`: `<` escaped, so no value can close the tag. */
const inlineJson = (data) => JSON.stringify(data).replace(/</g, '\\u003c')

/**
 * @param {import('./archive-index.js').Archive} archive
 * @param {string} label
 * @param {ReturnType<typeof import('./archive-index.js').weeksOf>} weeks
 */
export function pulseHtml(archive, label, weeks) {
  const counts = weeks.map((w) => w.n)
  const peak = peakOf(counts)
  const at = (i) => ({
    start: archive.weeks[i],
    n: weeks[i].n,
    lead: weeks[i].lead?.title ?? '',
    href: weeks[i].lead ? archive.hrefOf(weeks[i].lead) : '',
  })
  return (
    `<figure class="pulse" data-island-auto="pulse">` +
    `<div class="pulse-bars" style="--weeks:${weeks.length}" role="img" aria-label="${escHtml(`${label}, stories a week. Most in the week of ${dayWords(isoDay(archive.weeks[peak]))}: ${counts[peak]}.`)}">${barsHtml(counts)}</div>` +
    monthAxisHtml(archive.weeks) +
    `<figcaption class="pulse-readout">${weekSentence(at(peak), true)}</figcaption>` +
    `<script type="application/json" class="pulse-weeks">${inlineJson({
      start: isoDay(archive.weeks[0]),
      weeks: weeks.map((w) => (w.lead ? [w.n, w.lead.title, archive.hrefOf(w.lead)] : 0)),
    })}</script>` +
    `</figure>`
  )
}
