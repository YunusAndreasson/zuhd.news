const stems = (t: string) => (t.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []).map((w) => w.slice(0, 5))
/** How much of a sentence the reader has just been told, from nought to one. */
export const told = (text: string, before: string) => {
  const known = new Set(stems(before))
  const all = stems(text)
  return all.length ? all.filter((w) => known.has(w)).length / all.length : 1
}
// The same few precisions recur across thousands of chart values.
const numbers = new Map<number, Intl.NumberFormat>()
export const num = (n: number, digits = 0) =>
  numbers
    .getOrInsertComputed(
      digits,
      () => new Intl.NumberFormat('en-GB', { maximumFractionDigits: digits, minimumFractionDigits: digits }),
    )
    .format(n)

export const trillions = (v: number) =>
  v >= 1e12 ? `$${num(v / 1e12, 1)} trillion` : `$${num(v / 1e9)} billion`

const figures = (n: number) => num(n, Math.abs(n) >= 1000 ? 0 : Math.abs(n) >= 1 ? 2 : 4)
/** A reading in its own unit, as a reader would say it. */
export const reading = (v: number, unit: string) => {
  if (unit === '%') return (Number.isInteger(v) ? num(v) : num(v, 2)) + '%'
  if (unit === 'ships/day') return num(v, v < 10 ? 1 : 0) + ' tracked ships a day'
  if (unit === 'views/day') return num(v) + ' views a day'
  if (unit.startsWith('$'))
    return (
      '$' +
      figures(v) +
      ({
        $: '',
        '$/bbl': ' a barrel',
        '$/oz': ' an ounce',
        '$/mt': ' a tonne',
        '$/gal': ' a gallon',
        '$/MMBtu': ' per million BTU',
      }[unit] ?? unit.slice(1))
    )
  if (unit.endsWith(' / USD')) return figures(v) + ' to the dollar'
  if (unit === 'billion dollars') return `$${num(v, 1)} billion`
  if (unit === '°C') return num(v, 1).replace('-', '−') + ' °C'
  if (unit === 'mm') return num(v, v < 10 ? 1 : 0) + ' mm'
  if (unit === 'a month' || !unit) return num(v) + (unit && ' ' + unit)
  if (unit.startsWith('index')) return num(v, v < 100 ? 2 : 0)
  // What is counted comes in whole numbers.
  return (Number.isInteger(v) ? num(v) : figures(v)) + ' ' + unit
}
/** Large counts in words, at the precision a reader can hold. */
export const people = (n: number) =>
  n >= 1e9
    ? num(n / 1e9, 1) + ' billion'
    : n >= 1e7
      ? num(n / 1e6) + ' million'
      : n >= 1e6
        ? num(n / 1e6, 1) + ' million'
        : n >= 1e4
          ? num(Math.round(n / 1000) * 1000)
          : num(n)
const signed = (n: number, digits: number, unit: string) => {
  // What rounds to nothing has no direction.
  const some = Math.abs(n) * 10 ** digits >= 0.5
  return (some ? (n > 0 ? '+' : '−') : '') + num(Math.abs(n), digits) + unit
}
/** The data say `Sep 30`. The rest of the page says 30 Sept. */
export const dayFirst = (period: string) =>
  period.replace(
    /^([A-Z][a-z]{2}) (\d{1,2})$/,
    (_, month, date) => `${date} ${month === 'Sep' ? 'Sept' : month}`,
  )
/** "1 in 3", never "1 in 1.2": a share over half is said out of ten. */
export const oneIn = (share: number) =>
  share > 0.4 ? Math.round(share * 10) + ' in 10' : '1 in ' + num(Math.round(1 / share))
const dates = new Map<string, Intl.DateTimeFormat>()
export const day = (
  iso: string | number,
  opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' },
) =>
  dates
    .getOrInsertComputed(
      JSON.stringify(opts),
      () => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...opts }),
    )
    .format(new Date(iso))
export const shortDay = (iso: string | number) => day(iso, { day: 'numeric', month: 'short' })
export const longDay = (iso: string | number) => day(iso, { day: 'numeric', month: 'long', year: 'numeric' })
const lists = new Intl.ListFormat('en-GB')
export const list = (items: string[]) => lists.format(items)
/** Some feeds space out initials: S A N A is SANA. */
export const outlet = (name: string) =>
  name.replace(/\b(?:\p{Lu} ){2,}\p{Lu}\b/gu, (initials) => initials.replaceAll(' ', ''))
const small = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten']
export const word = (n: number) => small[n] ?? num(n)

export const scaleLabel = (label: string) =>
  label.replace(' in 100', '%').split(/ an? | per | tracked | views | to the | [A-Z]{3}$/)[0]

/** Rates and probabilities move in points. Relative growth needs a positive base. */
export const delta = (a: number, b: number, points: boolean) => (points ? b - a : (b / a - 1) * 100)
export function difference(a: number, b: number, points: boolean, odds: boolean) {
  const by = delta(a, b, points)
  return {
    by,
    text:
      !points && a <= 0
        ? a === b
          ? 'No change'
          : 'N/A'
        : signed(by, points ? (odds ? 0 : 2) : 1, points ? (Math.abs(by) === 1 ? ' point' : ' points') : '%'),
  }
}

const moneys: Record<string, string> = {
  AED: 'Emirati dirham',
  CNY: 'Chinese yuan',
  GBP: 'British pound',
  ILS: 'Israeli shekel',
  TWD: 'Taiwan dollar',
  ZAR: 'South African rand',
}
const currencyNames = new Intl.DisplayNames('en-GB', { type: 'currency' })
/** A currency inside a sentence: Turkish lira, British pound. */
export const currency = (code: string) =>
  moneys[code] ??
  currencyNames.of(code)!.replace(/ ([A-Z])(\p{Ll}+)$/u, (_, a, b) => ' ' + a.toLowerCase() + b)
