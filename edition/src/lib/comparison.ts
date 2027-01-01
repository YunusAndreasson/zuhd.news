// The one comparison set large on the front page. Two bars say too little for a chart, so charts.ts leaves
// them out, but two counted things of which one is clearly the greater are right for a large figure.
import data from '../data/edition/charts.json'
import type { Chart } from './charts'
import { ranked, type Story } from './edition'

export type Bars = Extract<Chart, { form: 'bars' }>
const all = data as unknown as Record<string, Chart | { form: null } | undefined>
/** What one side says, or what is only planned, is not set larger than everything that is known. */
const loose =
  /\b(alleg\w+|claim\w*|says?|said|announced|own (count|figures)|propos\w+|plan(s|ned)?|forecast\w*|expect\w*|projected|odds|bets?)\b/i

/** `$2.7 billion` is a figure and its unit, and only the figure is set large. */
export const split = (shown: string) => {
  const found = shown.match(/^([^\d\s]{0,3}\d[\d,.]*%?) ?([A-Za-z ]*)$/)
  return found && { figure: found[1], unit: found[2].replace(/^bn$/, 'billion') }
}
/** That of the weightiest story the page does not draw already, or none. */
export const comparison = (drawn: Set<Story>) => {
  for (const [at, s] of ranked.entries()) {
    const c = all[s.slug]
    if (drawn.has(s) || c?.form !== 'bars' || c.rows.length !== 2) continue
    // Two bars that say little more than the words are set large only for one of the day's first stories.
    if (c.worth < 3 && at >= 18) continue
    const [less, more] = c.rows.map((r) => r.value).sort((a, b) => a - b)
    const words = [c.title, c.sub, c.note, ...c.rows.map((r) => r.label)].join(' ')
    const short = c.rows.every((r) => {
      const parts = split(r.shown)
      return parts && parts.figure.length < 8 && parts.unit.length < 14
    })
    if (less > 0 && more / less >= 1.5 && short && !loose.test(words)) return { s, c }
  }
  return null
}
