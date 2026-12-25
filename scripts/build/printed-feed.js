// The story rail, printed into the homepage.
//
// The rail is the map's own (`public/islands/_map/feed.ts`), and the map is
// 334 KB of script: on a slow connection its first headline took 3.4 s. These
// are the rail's newest rows in the page itself, so they are read while the map
// loads, by a reader with no script or no WebGL2, and by a crawler. The rail
// adopts the box and swaps the rows for its own when its stories land, so the
// markup has to be the rail's: `map-feed.test.js` compares the two.

import { escHtml } from '../lib/html.js'

/** What the tallest common screen shows, and a little past it. */
export const PRINTED_ROWS = 48

/** The day in Makkah, the map's own frame: three hours past UTC, all year. */
const dayIn = (t) => new Date(t + 3 * 3_600_000)
const dayName = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const shortDay = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/**
 * @param {Array<{ slug: string, title: string, cat: string, loc?: string, t: number, b?: number }>} points `map.json`'s, any order
 * @param {(cat: string) => string} colourOf
 */
export const printedFeed = (points, colourOf) => {
  let day = ''
  const rows = [...points].sort((a, b) => b.t - a.t).slice(0, PRINTED_ROWS).map((p) => {
    const at = dayIn(p.t)
    const key = at.toISOString().slice(0, 10)
    // No "Today": the page is read hours after it is built, and on another day.
    const heading = key === day ? '' : `<li class="map-feed-day" data-day="${key}">${dayName.format(at)}</li>`
    day = key
    // `island-loader.js` turns the date into "3h ago".
    const when = `<time data-ago datetime="${new Date(p.t).toISOString()}">${shortDay.format(at)}</time>`
    return `${heading}<li class="map-feed-item${p.b ? ' is-wide' : ''}" data-slug="${escHtml(p.slug)}">` +
      `<span class="map-feed-dot" style="--cat: ${colourOf(p.cat)}"></span>` +
      `<div class="map-feed-body"><a class="map-feed-title" href="/a/${escHtml(p.slug)}">${escHtml(p.title)}</a>` +
      `<p class="map-feed-meta"><span class="map-feed-when">${p.loc ? `${escHtml(p.loc)} · ` : ''}${when}</span></p></div></li>`
  })
  return `<aside class="map-feed" aria-label="Latest stories"><div class="map-feed-head"></div><div class="map-feed-filters"></div>` +
    `<ol class="map-feed-list" id="stories" tabindex="-1">${rows.join('')}</ol></aside>`
}
