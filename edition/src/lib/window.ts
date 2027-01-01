// How far things moved between two dates. Pure sums, tested in scripts/window.test.mjs, and used by every page
// that ranks a price, so two pages cannot give two answers.

/** Completed readings, one a day, oldest first. Dates are ISO days. */
export interface Daily {
  dates: string[]
  values: number[]
}
/**
 * What a change means for the thing named.
 * price: more is dearer. inverse: quoted per dollar, so more is weaker. points: a rate or a chance.
 */
export type Way = 'price' | 'inverse' | 'points'
export const moved = (from: number, to: number, way: Way = 'price') =>
  way === 'points' ? to - from : way === 'inverse' ? (from / to - 1) * 100 : (to / from - 1) * 100

const shift = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 864e5).toISOString().slice(0, 10)
export const at = (s: Daily, date: string) => {
  const i = s.dates.lastIndexOf(date)
  return i < 0 ? undefined : s.values[i]
}
/** A price still being made is not a close. */
export const completed = (dates: string[], values: (number | null)[], done?: boolean[]): Daily => {
  const keep = dates
    .map((date, i) => ({ date, value: values[i], done: done?.[i] !== false }))
    .filter((r): r is { date: string; value: number; done: true } => r.done && Number.isFinite(r.value))
  return { dates: keep.map((r) => r.date), values: keep.map((r) => r.value) }
}

/** The days printed as `30 Sept`, `Nov 2026` or `1997`, counted back from the last one, which has a year. */
export const readOn = (periods: string[], asOf: string) => {
  const end = Date.parse(asOf) || Date.now()
  let year = new Date(end).getUTCFullYear()
  let later = Infinity
  return periods
    .toReversed()
    .map((p) => {
      if (/\d{4}$/.test(p)) return Date.parse(p + ' UTC')
      let t = Date.parse(`${p} ${year} UTC`)
      if (t > later || t > end + 40 * 864e5) t = Date.parse(`${p} ${--year} UTC`)
      return (later = t)
    })
    .reverse()
}

export interface Span {
  /** Absent for a single session: each market's own day before counts. */
  from?: string
  to: string
}
/**
 * The latest pair of dates, this many days apart, on which at least four in five have a reading. Holidays
 * differ, so the newest day of all may be one on which most markets were shut.
 */
/** A price in one money as a price in another, on the days that have both. */
export const convert = (series: Daily, rate: Daily): Daily => {
  const both = series.dates.flatMap((date, i) => {
    const r = at(rate, date)
    return r ? [{ date, value: series.values[i] / r }] : []
  })
  return { dates: both.map((b) => b.date), values: both.map((b) => b.value) }
}
export const span = (all: Daily[], days: number, need = 0.8): Span | null => {
  const newest = all.flatMap((s) => s.dates.at(-1) ?? []).sort()
  if (!newest.length) return null
  for (let back = 0; back < 12; back++) {
    const to = shift(newest.at(-1)!, -back)
    const from = days > 1 ? shift(to, -days) : undefined
    const there = all.filter((s) => change(s, { from, to }) !== null)
    if (there.length >= all.length * need) return { from, to }
  }
  return null
}
/** Nothing where either end is missing. A gap is not filled with the nearest reading. */
export const change = (s: Daily, { from, to }: Span, way: Way = 'price') => {
  const end = s.dates.lastIndexOf(to)
  const start = from ? s.dates.lastIndexOf(from) : end - 1
  if (end < 1 || start < 0) return null
  return moved(s.values[start], s.values[end], way)
}
export const median = (list: number[]) => {
  const l = list.toSorted((a, b) => a - b)
  const mid = l.length >> 1
  return l.length % 2 ? l[mid] : (l[mid - 1] + l[mid]) / 2
}
/**
 * What a company was worth, from what it is worth and its share price then, as if it had the same number of
 * shares. Rates are local money to the dollar. Without a rate for both days there is no answer.
 */
export const worthThen = (
  worth: number,
  price: { then: number; now: number },
  rate: { then?: number; now?: number } = { then: 1, now: 1 },
) => (rate.then && rate.now ? worth * (price.then / price.now) * (rate.now / rate.then) : null)
