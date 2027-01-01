// The dates that our own reports named (scripts/ahead.mjs), from the edition's day on.
import { open } from '../../scripts/due.mjs'
import data from '../data/edition/ahead.json'
import { cited } from './cited'
import { desks, made, story, type Desk, type Report } from './edition'
import { told } from './format'
import { measure } from './measures'

interface Due {
  /** The day, or the last day of the month where only the month was named. */
  due: string
  precision: 'day' | 'month'
  text: string
  weight: number
  odds: string | null
  /** The report's own words for it. */
  quote: string
  /** The countries it is about. */
  cc: string[]
  from: Report
}
const today = made.toISOString().slice(0, 10)
export const ahead =
  (data as unknown as { items?: Due[] }).items
    ?.filter((i) => open(i, today))
    .map((i) => {
      const id = story(i.from.slug)?.desk ?? cited[i.from.slug]?.category
      return {
        ...i,
        desk: id && id in desks ? (id as Desk) : undefined,
        bet: i.odds ? measure(i.odds) : undefined,
      }
    }) ?? []

/** The next three. The nearest day comes first, and of one day what weighs most, whatever else is coming. */
export const soon = ahead
  .filter((i) => i.precision === 'day' && Date.parse(i.due) < made.getTime() + 45 * 864e5)
  .toSorted((a, b) => a.due.localeCompare(b.due) || b.weight - a.weight)
  // One event is told once, also where two reports named it.
  .filter((i, at, all) => !all.slice(0, at).some((o) => o.due === i.due && told(o.text, i.text) > 0.6))
  .slice(0, 3)
