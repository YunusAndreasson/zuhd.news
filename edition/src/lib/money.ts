// The numbers behind Markets, and behind its part of the front page: the same sums over the same days.
import companyData from '../data/edition/companies.json'
import marketData from '../data/edition/markets.json'
import signalData from '../data/edition/market-signals.json'
import { made } from './edition'
import { currency, dayFirst, num, shortDay, trillions } from './format'
import { closed, isSet, measure, measures, say, type Measure } from './measures'
import { country, region, type Region } from './regions'
import {
  change,
  completed,
  median,
  readOn,
  span,
  at,
  worthThen,
  type Daily,
  type Span,
  type Way,
  convert,
} from './window'

export const periods = [
  { days: 1, name: '1 day', said: 'in one session' },
  { days: 7, name: '7 days', said: 'in seven days' },
  { days: 30, name: '30 days', said: 'in thirty days' },
] as const

interface Thing {
  id: string
  name: string
  about: string
  region?: Region
  series: Daily
  /** How a reading is printed. Without it, only the change is. */
  print?: (v: number) => string
}
export interface Row extends Omit<Thing, 'series' | 'print'> {
  by: number
  /** The reading on the last day of the comparison. */
  now: string
}
export interface Table {
  rows: Row[]
  of: number
  span: Span
  /** The two ends as a reader would write them. */
  dates: string
  rose: number
  fell: number
  middle: number
}
const said = ({ from, to }: Span) => {
  if (!from) return `Session of ${shortDay(to)}`
  const [a, b] = [shortDay(from), shortDay(to)]
  return a.split(' ')[1] === b.split(' ')[1] ? `${a.split(' ')[0]}\u2060–\u2060${b}` : `${a} – ${b}`
}
const table = (things: Thing[], days: number, way: Way = 'price'): Table | null => {
  const found = span(
    things.map((t) => t.series),
    days,
  )
  if (!found) return null
  const rows = things
    .flatMap(({ series, print, ...t }) => {
      const by = change(series, found, way)
      return by === null ? [] : [{ ...t, by, now: print?.(at(series, found.to)!) ?? '' }]
    })
    .sort((a, b) => b.by - a.by)
  return {
    rows,
    of: things.length,
    span: found,
    dates: said(found),
    // What rounds to nothing went nowhere.
    rose: rows.filter((r) => r.by >= 0.05).length,
    fell: rows.filter((r) => r.by <= -0.05).length,
    middle: median(rows.map((r) => r.by)),
  }
}
const iso = (t: number) => new Date(t).toISOString().slice(0, 10)
/** The edition's own day is not over, so a coin or a currency has no last reading for it yet. */
const over = (dates: string[]) => dates.map((d) => d < iso(made.getTime()))
const daily = (raw: Measure): Daily => {
  const m = closed(raw)
  const dates = readOn(m.periods, m.asOf).map(iso)
  return completed(dates, m.values, over(dates))
}
/** New York closes at 21:00 UTC in winter. An edition made before that has only yesterday's close. */
const shut = made.getUTCHours() >= 21
const thing = (m: Measure, about = ''): Thing => ({
  id: m.id,
  name: m.label,
  about,
  region: m.region,
  series: daily(m),
})

const { fx } = marketData
const perDollar = (v: number) => `$1 is ${num(v, v >= 1000 ? 0 : v >= 10 ? 1 : 3)}`
const rates = new Map<string, Daily>(
  Object.entries(fx.perUsd).map(([code, values]) => [code, completed(fx.dates, values, over(fx.dates))]),
)
const exchanges = marketData.exchanges.map((e): Thing => ({
  id: 'mkt:' + e.id,
  name: e.city,
  about: e.indexName,
  region: region(e.iso2),
  series: completed(e.series.dates, e.series.values, e.series.completed),
}))
export const stocks = (days: number) => table(exchanges, days)
/** The same markets for somebody who counts in dollars: each close at that day's exchange rate. */
const abroad = marketData.exchanges.map((e, i): Thing => {
  const { series, ...rest } = exchanges[i]
  if (e.currency === 'USD') return exchanges[i]
  const rate = rates.get(e.currency)
  return { ...rest, series: rate ? convert(series, rate) : { dates: [], values: [] } }
})
export const stocksInDollars = (days: number) => table(abroad, days)

// Money.
const currencies: Thing[] = [
  ...[...rates].map(([code, series]) => ({
    id: 'fx-' + code.toLowerCase(),
    name: currency(code),
    series,
  })),
  // The newsroom also follows some that the exchanges' own table leaves out.
  ...measures
    .filter((m) => m.kind === 'currency' && !rates.has(m.id.slice(3).toUpperCase()))
    .map((m) => ({ id: m.id, name: currency(m.id.slice(3).toUpperCase()), series: daily(m) })),
].map((c) => ({ ...c, about: '', print: perDollar }))
export const money = (days: number) => table(currencies, days, 'inverse')

// The largest companies, by dollars gained or lost.
const firms = companyData.companies
  .filter((c) => c.marketValue)
  .map((c) => {
    const dates = readOn(c.series.periods.map(dayFirst), c.asOf).map(iso)
    return { ...c, daily: completed(dates, c.series.values, shut ? undefined : over(dates)) }
  })
export const companies = (days: number) => {
  const found = span(
    firms.map((c) => c.daily),
    days,
    // A sum of companies has to hold nearly all of them.
    0.95,
  )
  if (!found) return null
  const { to } = found
  const rows = firms
    .flatMap((c) => {
      const end = c.daily.dates.lastIndexOf(to)
      const start = found.from ? c.daily.dates.lastIndexOf(found.from) : end - 1
      if (end < 1 || start < 0) return []
      // The rate of the edition's own day will do for what a company is worth now, though not for a ranking.
      const rate = (fx.perUsd as Record<string, number[] | undefined>)[c.currency]
      const on = (i: number) =>
        c.currency === 'USD' ? 1 : rate && at({ dates: fx.dates, values: rate }, c.daily.dates[i])
      // What it is worth now stands at its newest close. Both ends are worked back from that.
      const last = c.daily.values.length - 1
      const value = (i: number) =>
        worthThen(
          c.marketValue,
          { then: c.daily.values[i], now: c.daily.values[last] },
          { then: on(i), now: on(last) },
        )
      const [before, after] = [value(start), value(end)]
      return before === null || after === null
        ? []
        : [
            {
              id: 'co:' + c.id,
              name: c.name,
              about: '',
              now: trillions(after),
              region: region(c.iso2),
              before,
              after,
              by: (after - before) / 1e9,
            },
          ]
    })
    .sort((a, b) => b.by - a.by)
  const [before, after] = [rows.reduce((n, r) => n + r.before, 0), rows.reduce((n, r) => n + r.after, 0)]
  return { rows, of: firms.length, dates: said(found), before, after }
}

// Coins, metals and fuel.
const coins = measures
  .filter((m) => m.kind === 'crypto')
  .map((m) => ({ ...thing(m), print: (v: number) => '$' + num(v, v < 10 ? 2 : 0) }))
export const crypto = (days: number) => table(coins, days)
const goods = ['brent', 'wti', 'natgas-hh', 'paxg', 'xag']
  .flatMap((id) => measure(id) ?? [])
  .map(closed)
  .map((m) => ({
    ...thing(m),
    print: (v: number) => say(m, v),
  }))
export const materials = (days: number) => table(goods, days)

/** Monthly prices, a year apart: what a household or a builder meets. */
export const yearly = ['wheat', 'rice', 'copper', 'natgas-ttf'].flatMap((id) => {
  const m = measure(id)
  const before = m?.values.at(-13)
  return m && before ? [{ m, by: (m.values.at(-1)! / before - 1) * 100, month: m.periods.at(-1)! }] : []
})
/** Gas in Europe against gas in America, over the same month: the only month both are known for. */
export const gas = (() => {
  const [eu, us] = [measure('natgas-ttf'), measure('natgas-hh')]
  if (!eu || !us) return null
  const month = eu.periods.at(-1)!
  const key = iso(Date.parse(month + ' UTC')).slice(0, 7)
  const d = daily(us)
  const days = d.values.filter((_, i) => d.dates[i].startsWith(key))
  if (days.length < 15) return null
  const here = days.reduce((a, b) => a + b, 0) / days.length
  return { month, eu: eu.values.at(-1)!, us: here, times: eu.values.at(-1)! / here }
})()

/** What each series is: they are not the same kind of rate. */
const instruments: Record<string, string> = {
  'fed-funds': 'top of the target range',
  'ecb-rate': 'deposit rate',
  'boe-rate': 'Bank Rate',
  'boj-rate': 'overnight rate',
  'tcmb-rate': 'one-week lending rate',
  'pboc-rate': 'one-year loan prime rate',
  'cbr-rate': 'key rate',
  'bcb-rate': 'Selic rate',
  'bi-rate': 'BI rate',
}
/** Central banks, the highest first. */
export const banks = measures
  .filter(isSet)
  .map((m) => {
    const now = m.values.at(-1)!
    const year = m.values.at(-13)
    const id = { 'fed-funds': 'US', 'ecb-rate': 'EU', 'boe-rate': 'GB', 'boj-rate': 'JP', 'tcmb-rate': 'TR' }[
      m.id
    ]
    const cc =
      id ?? { 'pboc-rate': 'CN', 'cbr-rate': 'RU', 'bcb-rate': 'BR', 'bi-rate': 'ID' }[m.id] ?? m.cc ?? ''
    return {
      m,
      cc,
      what: instruments[m.id] ?? '',
      region: region(cc),
      name: cc === 'EU' ? 'Eurozone' : cc ? country(cc) : m.label.replace(/ interest rate$/, ''),
      now,
      by: year === undefined ? null : now - year,
      since: m.periods.at(-13),
    }
  })
  .sort((a, b) => b.now - a.now)

/** Runs in the markets that our reports help to explain. One that merely fell in the same days as other news is left out. */
export const signals = signalData.signals
  .filter(
    (s) => s.citations.length > 1 && !/\b(not|nor|no) (link|report|coverage|explain)/i.test(s.commentary),
  )
  .map((s) => ({
    ...s,
    series: completed(s.series.dates, s.series.values),
  }))

const signed = (n: number, digits: number) =>
  Math.abs(n) * 10 ** digits < 0.5 ? num(0, digits) : (n > 0 ? '+' : '−') + num(Math.abs(n), digits)
export const percent = (n: number) => signed(n, 1) + '%'
/** Billions of dollars, with the sign first. */
export const worth = (n: number) => signed(n, 0).replace(/^([+−]?)/, '$1\u0024') + 'bn'
