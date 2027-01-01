// Two series on one chart. Pure sums, used when the page is built and again in the browser.
import { num } from './format'
import { linePath } from './plot'

/** A day is counted in whole days since 1970. */
export interface Side {
  label: string
  values: number[]
  shown: string[]
  periods: string[]
  days: number[]
  stepped: boolean
  /** The unit in words, where two series in it can be read on one scale. */
  scale: string
  source: string
}
/** Day, title, address. */
export type Report = [number, string, string]
const before = (s: Side, day: number) => s.days.findLastIndex((d) => d <= day)
const signed = (v: number, digits: number) =>
  (Math.abs(v) < 0.5 / 10 ** digits ? '' : v > 0 ? '+' : '−') + num(Math.abs(v), digits)
/** Round steps, four or five of them, that hold every value. */
const steps = (lo: number, hi: number) => {
  const rough = (hi - lo || Math.abs(hi) || 1) / 4
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= rough)!
  const first = Math.floor(lo / step + 1e-9)
  const last = Math.ceil(hi / step - 1e-9)
  return Array.from({ length: Math.max(1, last - first) + 1 }, (_, i) => (first + i) * step)
}

export function pair(a: Side, b: Side) {
  const start = Math.max(a.days[0], b.days[0])
  const end = Math.max(a.days.at(-1)!, b.days.at(-1)!)
  // One unit, one scale. Otherwise both are read as the change since the first day they share.
  const same = !!a.scale && a.scale === b.scale
  const cut = [a, b].map((s) => {
    const first = before(s, start)
    const base = s.values[first]
    return {
      s,
      first,
      days: s.days.slice(first).map((d) => Math.max(d, start)),
      drawn: s.values.slice(first).map((v) => (same ? v : (v / base - 1) * 100)),
      base,
    }
  })
  const short = cut.find((c) => c.drawn.length < 3)
  if (short)
    return `${short.s.label} has too few readings in the time these two share to draw a line. Choose another.`
  const zero = !same && cut.find((c) => c.base <= 0)
  if (zero)
    return `${zero.s.label} starts from zero, so its change cannot be given in per cent. Choose another.`
  const all = cut.flatMap((c) => c.drawn)
  const ticks = steps(Math.min(...all), Math.max(...all))
  const [lo, hi] = [ticks[0], ticks.at(-1)!]
  const x = (day: number) => ((day - start) / (end - start)) * 100
  const y = (v: number) => 100 - ((v - lo) / (hi - lo)) * 100
  const digits = ticks.every((t) => Math.abs(t - Math.round(t)) < 1e-9) ? 0 : 1
  return {
    start,
    end,
    same,
    x,
    paths: cut.map((c) => linePath(c.drawn, (i) => x(c.days[i]), y, c.s.stepped)),
    ticks: ticks.map((t) => ({
      y: y(t),
      zero: !same && Math.abs(t) < 1e-9,
      label: same ? num(t, digits) : signed(t, digits) + '%',
    })),
    scale: same
      ? 'Scale: ' + a.scale + '.'
      : 'Scale: change in per cent from the first day they share.' +
        (cut.some((c) => /^(per cent|chances)/.test(c.s.scale))
          ? ' For a rate or odds it is the change in the figure itself: from 2 to 3 is +50%.'
          : ''),
    /** Every day on which either was read. */
    stops: [...new Set(cut.flatMap((c) => c.days))].sort((p, q) => p - q),
    /** Each as it last stood on that day. */
    read: (day: number) =>
      cut.map((c) => {
        const i = Math.max(c.first, before(c.s, day))
        const v = c.drawn[i - c.first]
        return {
          x: x(Math.max(c.s.days[i], start)),
          y: y(v),
          shown: c.s.shown[i],
          note: same ? c.s.periods[i] : `${signed(v, 1)}% by ${c.s.periods[i]}`,
        }
      }),
  }
}
export type Pair = Exclude<ReturnType<typeof pair>, string>
/** What we published, from the two lists, once each and inside the days drawn. */
export const within = (p: Pair, ...lists: (Report[] | undefined)[]) =>
  [...new Map(lists.flatMap((l) => l ?? []).map((r) => [r[2], r])).values()]
    .filter(([d]) => d >= p.start && d <= p.end)
    .sort((a, b) => b[0] - a[0])
