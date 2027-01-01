import analysis from '../data/edition/analysis.json'
import chokeData from '../data/edition/chokepoints.json'
import companyData from '../data/edition/companies.json'
import marketData from '../data/edition/markets.json'
import recordData from '../data/edition/records.json'
import trendData from '../data/edition/trends.json'
import { made, type Story } from './edition'
import { currency, dayFirst, num, reading, difference, delta, shortDay } from './format'
import { region, type Region } from './regions'

export type Kind = keyof typeof kinds
export const kinds = {
  market: 'Stock markets',
  price: 'Energy, metals and food',
  money: 'Rates, prices and jobs',
  currency: 'Currencies',
  shipping: 'Shipping',
  odds: 'Odds',
  company: 'Companies',
  crypto: 'Crypto',
  record: 'Counts and estimates behind the news',
  attention: 'What people look up',
}
export interface Measure {
  id: string
  label: string
  kind: Kind
  unit: string
  values: number[]
  /** Printed as given: `Dec 30`, or `Nov 2026` for a monthly series. */
  periods: string[]
  asOf: string
  source: string
  about?: string
  why?: string
  region?: Region
  cc?: string
  daily: boolean
  link?: string
  /** When a bet settles. */
  ends?: string
  /** What a count comes to, and what to hold it against, as its source's rules have it. */
  sum?: { reading: string; note: string }
  /** The last value is a price of a day that was not over. */
  open?: boolean
}
interface Raw extends Pick<Measure, 'id' | 'label' | 'unit' | 'values' | 'periods'> {
  cadence?: string
  asOf?: string
  sourceLabel?: string
  countryTags?: string[] | null
  standing?: string
  marketUrl?: string
  endDate?: string
  completed?: boolean[]
}
const notes = analysis.items as Record<string, { recent?: string } | undefined>
const kindOf = (id: string, unit: string): Kind =>
  id.startsWith('poly-')
    ? 'odds'
    : id.startsWith('stocks:')
      ? 'company'
      : id.startsWith('fx-')
        ? 'currency'
        : id.startsWith('wiki-')
          ? 'attention'
          : /^(btc|eth|xmr|bnb|xrp|sol|trx|zec|hype|doge|link)$/.test(id)
            ? 'crypto'
            : id === 'vix' || /^(sp500|nasdaq100)$/.test(id)
              ? 'market'
              : unit.startsWith('$/')
                ? 'price'
                : 'money'
/** Without gaps. The last price of a day that was not over is kept, and marked. */
const clean = (values: (number | null)[], periods: string[], done?: boolean[]) => {
  const keep = values
    .map((v, i) => [v, periods[i], done?.[i] === false] as const)
    .filter(
      ([v, , open], i) => typeof v === 'number' && Number.isFinite(v) && (!open || i === values.length - 1),
    )
  return {
    values: keep.map(([v]) => v!),
    periods: keep.map(([, p]) => dayFirst(p)),
    open: keep.at(-1)?.[2],
  }
}
/** A coin is priced at midnight, and once more when the edition is made. */
const running = (values: (number | null)[]) => values.map((_, i) => i < values.length - 1)
const fromTrend = (i: Raw): Measure => {
  const kind = kindOf(i.id, i.unit)
  const where = new Set((i.countryTags ?? []).map(region))
  const cc = i.countryTags?.length === 1 ? i.countryTags[0] : undefined
  return {
    id: i.id,
    // These count local money to the dollar, so a rising line is a falling currency. The name has to say so.
    label: i.unit.endsWith(' / USD')
      ? 'US dollar in ' + currency(i.unit.slice(0, 3)).replace(/^euro$/i, 'euros')
      : // The Fed aims at another measure of the same thing, so this one says which it is.
        i.id === 'us-cpi'
        ? 'US inflation (consumer price index)'
        : i.label.replace(' — Wikipedia views', ''),
    kind,
    unit: i.unit,
    ...clean(i.values, i.periods, i.completed ?? (kind === 'crypto' ? running(i.values) : undefined)),
    asOf: i.asOf ?? '',
    source: i.sourceLabel ?? '',
    about: i.standing,
    why: notes[i.id]?.recent,
    cc,
    region: where.size === 1 ? [...where][0] : undefined,
    daily: i.cadence === 'daily' && !/^(us-mortgage|us-gas-retail)$/.test(i.id),
    link: i.marketUrl,
    ends: i.endDate,
  }
}

export const straits = chokeData.chokepoints.map((c) => {
  const now = c.last7Avg.n_total
  const normal = c.baseline90Avg.n_total
  return {
    id: 'cp:' + c.id,
    name: c.name,
    now,
    normal,
    change: c.delta7vs90.n_total ?? 0,
    lat: c.lat,
    lng: c.lng,
    asOf: c.asOf,
    about: c.standing,
    why: (c as { recent?: string }).recent,
    series: c.series,
  }
})

/** Each day as the mean of the seven that end on it: ships come in bunches, and one day says little. */
const weekly = ({ values, periods }: Pick<Measure, 'values' | 'periods'>) => ({
  values: values
    .slice(6)
    .map((_, i) => Math.round((values.slice(i, i + 7).reduce((a, b) => a + b, 0) / 7) * 10) / 10),
  periods: periods.slice(6),
})
const all: Measure[] = [
  ...marketData.exchanges.map((m): Measure => ({
    id: 'mkt:' + m.id,
    label: m.indexName + ', ' + m.city,
    kind: 'market',
    unit: 'index points',
    ...clean(m.series.values, m.series.periods, m.series.completed),
    asOf: m.asOf,
    source: m.sourceLabel,
    about: m.blurb,
    why: (m as { recent?: string }).recent,
    cc: m.iso2,
    region: region(m.iso2),
    daily: true,
  })),
  ...(trendData.indicators as unknown as Raw[]).filter((i) => !i.id.startsWith('portwatch-')).map(fromTrend),
  ...straits.map((s): Measure => ({
    id: s.id,
    label: s.name,
    kind: 'shipping',
    unit: 'ships/day',
    ...weekly(clean(s.series.total, s.series.periods)),
    asOf: s.asOf,
    source:
      'IMF PortWatch, average of seven days. It counts ships that broadcast their position. In a war many do not, so the true number is higher',
    about: s.about,
    why: s.why,
    daily: false,
  })),
  ...companyData.companies.map((c): Measure => ({
    id: 'co:' + c.id,
    label: c.name,
    kind: 'company',
    unit: c.currency === 'USD' ? '$' : c.currency,
    ...clean(c.series.values, c.series.periods),
    asOf: c.asOf,
    source: c.sourceLabel,
    about: c.blurb,
    why: (c as { recent?: string }).recent,
    cc: c.iso2,
    region: region(c.iso2),
    daily: true,
  })),
  // The newsroom's own list has the currencies its stories turn on. The exchanges' table has the rest.
  ...Object.entries(marketData.fx.perUsd)
    .filter(([code]) => !trendData.indicators.some((i) => i.id === 'fx-' + code.toLowerCase()))
    .map(([code, values]): Measure => ({
      id: 'fx-' + code.toLowerCase(),
      label: 'US dollar in ' + currency(code),
      kind: 'currency',
      unit: code + ' / USD',
      values,
      periods: marketData.fx.dates.map((d) => shortDay(d)),
      asOf: marketData.fx.dates.at(-1)!,
      source: 'Open Exchange Rates',
      about: `How many ${code} one US dollar buys, so a rising line means a weaker ${currency(code)}.`,
      daily: true,
    })),
  ...recordData.records.map((r): Measure => ({
    // `rec:deaths-ye-taiz` is about Yemen. A place without a country in its id has none here.
    cc: r.id.match(/^rec:(?:deaths|warheads)-([a-z]{2})\b/)?.[1].toUpperCase(),
    id: r.id,
    label: r.label,
    kind: 'record',
    unit: r.unit,
    ...clean(r.values, r.periods),
    asOf: r.asOf,
    source: r.sourceLabel,
    about: r.standing,
    daily: false,
    sum: { reading: r.reading.replace(/^-/, '−'), note: r.note.replace(/^-/, '−') },
  })),
].filter((m) => m.values.length > 1)
// The company desk's own row wins over the same share cited by a story.
const companies = new Map(all.filter((m) => m.id.startsWith('co:')).map((m) => [m.label, m]))
const companyFor = (m: Measure) => (m.id.startsWith('stocks:') ? companies.get(m.label) : undefined)
export const measures = all.filter((m) => !companyFor(m))
const byId = new Map(all.map((m) => [m.id, companyFor(m) ?? m]))
export const measure = (id?: string) => (id ? byId.get(id) : undefined)

// Keep the first story for each series, including aliases for the same company.
export const mentioned = (stories: Story[]) => {
  const seen = new Set<Measure>()
  return stories.flatMap((s) => {
    const m = measure(s.chart)
    if (!m || seen.has(m)) return []
    seen.add(m)
    return [{ s, m }]
  })
}
export const say = (m: Measure, v = m.values.at(-1)!) =>
  m.kind === 'odds' ? num(v) + ' in 100' : reading(v, m.unit)
const series = (m: Measure) => {
  const { values, periods, source, about, why, link } = m
  return { values, periods, shown: values.map((v) => say(m, v)), source, about, why, link }
}
export const seriesById = (items: Measure[]) => Object.fromEntries(items.map((m) => [m.id, series(m)]))
/** A central bank's rate: set at a meeting, not found in a market. */
export const isSet = (m: Measure) => /(^|-)(rate|funds)$/.test(m.id)
/** A reading short enough to stand at the end of a line. */
export const brief = (m: Measure, v?: number) => say(m, v).split(/ an? | tracked /)[0]
const step = (m: Measure, a: number, b: number) => difference(a, b, m.unit === '%', m.kind === 'odds')
export const change = (m: Measure, from = 0) => step(m, m.values.at(from)!, m.values.at(-1)!)

/** The change over the series as a phrase. Ships come and go by the day, so those are weeks against months. */
/** The latest reading in words, and whether the day it belongs to was over. */
export const latest = (m: Measure) =>
  m.sum
    ? m.sum.reading
    : say(m) +
      (m.open
        ? ` on ${m.periods.at(-1)}, ${m.kind === 'crypto' ? 'when this edition was made' : 'before the close'}`
        : '')
/** Where a price is still being made, the reading of the moment beside the last one that stands. A report may
 * name a third, from its own hour. */
export const stands = (m: Measure) => {
  if (!m.open || m.values.length < 2) return ''
  const last = closed(m)
  const coin = m.kind === 'crypto'
  return `${coin ? 'When this edition was made' : 'Before the close'} on ${m.periods.at(-1)}: ${say(m)}. ${coin ? 'At midnight UTC, as' : 'At the close on'} ${last.periods.at(-1)}${coin ? ' began' : ''}: ${say(last)}.`
}
/** Up to the last day that was over. What is ranked or called a close is read from this. */
export const closed = (m: Measure): Measure =>
  m.open ? { ...m, values: m.values.slice(0, -1), periods: m.periods.slice(0, -1), open: false } : m
export const drift = (m: Measure) => {
  if (m.sum) return m.sum.note
  const strait = straits.find((s) => s.id === m.id)
  if (!strait) {
    const { by, text } = change(m)
    return Number.isFinite(by) ? text + ' since ' + m.periods[0] : ''
  }
  const by = Math.round(Math.abs(strait.change) * 100)
  return strait.normal < 1
    ? 'Too few ships to compare'
    : by < 5
      ? 'Last week close to the 90-day average'
      : `Last week ${by}% ${strait.change < 0 ? 'fewer' : 'more'} than the 90-day average`
}

export interface Move extends Measure {
  /** The last day's move, in multiples of this measure's own typical day. */
  times: number
  text: string
  /** How long since it last moved this much in one day, in words. */
  record: string
  /** Trading days since then. */
  rare: number
}
/**
 * How big was the last move, measured against the thing's own habits? A 2% day
 * is a storm for a bond and a nap for Bitcoin. The typical day is the median of
 * the moves before it, so half of all days are smaller than 1 by definition.
 */
const move = (raw: Measure): Move | null => {
  const m = closed(raw)
  if (!m.daily || m.kind === 'attention' || m.values.length < 16) return null
  if (made.getTime() - Date.parse(m.asOf) > 4 * 864e5) return null
  // A bet about to settle runs to nought or a hundred whatever happens. That is the calendar, not news.
  if (m.ends && Date.parse(m.ends) - made.getTime() < 7 * 864e5) return null
  const steps = m.values.slice(1).map((v, i) => delta(m.values[i], v, m.unit === '%'))
  const last = steps.pop()!
  const sizes = steps.map(Math.abs).sort((a, b) => a - b)
  const median = sizes[Math.floor(sizes.length / 2)]
  // Odds sit still and then jump, so their median is often nought: the mean stands in, and a point is the floor.
  const typical =
    m.kind === 'odds' ? Math.max(1, median || sizes.reduce((a, b) => a + b, 0) / sizes.length) : median
  // A pegged currency has no typical day to speak of.
  if (typical < 0.03) return null
  const before = steps.findLastIndex((s) => Math.abs(s) >= Math.abs(last) - 1e-9)
  const record =
    before < 0
      ? `Its biggest one-day move in the ${steps.length + 1} days we have`
      : `Its biggest one-day move since ${m.periods[before + 1]}`
  return { ...m, times: last / typical, text: change(m, -2).text, record, rare: steps.length - before }
}
export const moves = measures.map(move).filter((m) => m !== null)
export const UNUSUAL = 3
export const unusual = moves
  .filter((m) => Math.abs(m.times) >= UNUSUAL)
  .sort((a, b) => b.rare - a.rare || Math.abs(b.times) - Math.abs(a.times))
