// The charts scripts/chart.mjs drew for the stories, ready to be laid out.
import data from '../data/edition/charts.json'
import { ranked, story, type Report, type Story } from './edition'
import { num, people } from './format'
import { linePath } from './plot'
import { readOn } from './window'
import { isSet, measure, straits, type Measure } from './measures'

export type From = Report | { title: string; url: string } | null
interface Base {
  title: string
  sub: string
  note: string | null
  /** One to five: what a reader gets from it, in the second reader's judgment. */
  worth: number
}
interface Row {
  label: string
  shown: string
  value: number
  main: boolean
  from: From
}
interface Mark extends Report {
  text: string
}
export type Chart = Base &
  (
    | { form: 'line'; series: string; marks: Mark[] }
    | { form: 'bars'; rows: Row[] }
    | { form: 'share'; whole: string; rows: Row[] }
    | { form: 'dates'; rows: { date: string; label: string; main: boolean; from: From }[] }
  )
const all = data as unknown as Record<string, Chart | { form: null } | undefined>
/** A figure as an English reader writes it: 94 TWh, and 2.9 trillion yuan for 29,119亿元. */
const plain = (shown: string) =>
  shown
    .replace(/([\d,.]+)\s*(万亿|亿|万)(元?)/g, (_, n: string, by: '万亿' | '亿' | '万', money: string) => {
      const all = Number(n.replaceAll(',', '')) * { 万亿: 1e12, 亿: 1e8, 万: 1e4 }[by]
      return (all >= 1e12 ? num(all / 1e12, 2) + ' trillion' : people(all)) + (money && ' yuan')
    })
    .replace(/(\d)([A-Z][A-Za-z]+\b)/g, '$1 $2')
    .replace(/(\d)bn\b/g, '$1 billion')
export const chartOf = (s: Story): Chart | null => {
  const c = all[s.slug]
  // A chart that only repeats the text is not worth its room.
  if (!c?.form || c.worth < 3) return null
  if (c.form === 'line') return measure(c.series) ? c : null
  return 'rows' in c && c.form !== 'dates'
    ? { ...c, rows: c.rows.map((r) => ({ ...r, shown: plain(r.shown) })) }
    : c
}

/** The stories whose charts the desk chose for the front page. */
export const front = new Set((data as unknown as { front?: string[] }).front ?? [])
const lead = (data as unknown as { lead?: { of: string; from: string | null } }).lead
/** For the leading story: the chart that shows it best, whichever story it was drawn for. */
export const leading = (s: Story) => {
  const from = lead?.of === s.slug && story(lead.from ?? '')
  if (from) return chartOf(from)
  return front.has(s.slug) ? chartOf(s) : null
}
/** Whether a chart is short enough to stand where a card has its picture. */
export const fits = (c: Chart, large = false) =>
  c.form === 'line' || ((c.form !== 'dates' || large) && c.rows.length < 7)
/** Where a piece draws no series of its own: the chart of a story it rests on. */
export const chartFor = (slugs: string[]) => {
  for (const slug of slugs) {
    const s = story(slug)
    const c = s && chartOf(s)
    if (c && c.worth > 3 && c.form !== 'dates') return { s, c }
  }
  return null
}
/** The days a series is read on. `30 Sept` has no year, so they are counted back from the last one. */
export const days = (m: Measure) => readOn(m.periods, m.asOf)
/** Repeated or unknown dates have observation order but no reliable spacing. */
export function timeAxis(time: number[]) {
  const span = time.at(-1)! - time[0]
  if (!span || !time.every((t, i) => Number.isFinite(t) && (!i || t > time[i - 1]))) return
  return time.map((t) => Math.round(((t - time[0]) * 10000) / span) / 100)
}
/** Where in the series a day falls: the last reading on or before it. */
export const place = (times: number[], date: string) => {
  const t = Date.parse(date)
  return Math.max(
    0,
    times.findLastIndex((d) => d <= t),
  )
}
/** The dashed line a strait is read against. */
export const usual = (m: Measure) => {
  const strait = straits.find((s) => s.id === m.id)
  return strait ? { value: strait.normal, label: 'Dashed: the 90-day average' } : undefined
}
/** Every chart in the edition, the most telling first, then by the weight of its story. */
export const charts = ranked
  .flatMap((s) => {
    const c = chartOf(s)
    return c ? [{ s, c }] : []
  })
  // One series is drawn once, however many stories turn on it.
  .filter(
    ({ c }, i, all) =>
      c.form !== 'line' || all.findIndex((o) => o.c.form === 'line' && o.c.series === c.series) === i,
  )
  .sort((a, b) => Number(front.has(b.s.slug)) - Number(front.has(a.s.slug)) || b.c.worth - a.c.worth)

/** Keep the small previews on the same timeline as the open graph. */
export function spark(
  m: Measure,
  [left, top, right, bottom]: [number, number, number, number],
  precision = 1,
) {
  const axis = timeAxis(days(m))
  const lo = Math.min(...m.values)
  const span = Math.max(...m.values) - lo
  const x = (i: number) => left + (axis ? axis[i] / 100 : i / (m.values.length - 1)) * (right - left)
  const y = (v: number) => (span ? bottom - ((v - lo) / span) * (bottom - top) : (top + bottom) / 2)
  return linePath(m.values, x, y, isSet(m), precision)
}
