// Records: the official count behind a story, as a series it can draw.
//
// Every series the site charted was a price, a rate, a share or a contract, so
// the desk had nothing to offer most stories. Measured over 2026-12-16..12-29:
// 148 of 870 stories drew a chart. The rest were largely wars, floods, heat,
// outbreaks and displacement, and all of those are counted by somebody: Uppsala
// counts the dead, the UNHCR the displaced, a health ministry the sick, a
// satellite record the heat at a named town.
//
// A record is that count, bound to the story's own country or its own dateline.
// It is not an instrument: it has no row on the money rail, is offered to no
// other story as "the day's market", and is published only while a story draws
// it (`.records.json`), with a page of its own.
//
// Pure: what a source's answer means, which records a story has, and what each
// says. `record-sources.js` asks; `fetch-records.js` and `story-records.js`
// read and write.

import { CC_TO_TOPOJSON_NAME } from '../../shared/countries/iso.ts'
import { dayLabel, monthLabel } from './period.js'

const DAY = 86_400_000

/**
 * @typedef {object} RecordRow
 * @property {string} id          `rec:<family>` and, for a country's, `-<cc>`
 * @property {string} label
 * @property {string} short       its name on a list row, beside the reading
 * @property {string} unit
 * @property {string} source      always `record`
 * @property {string} sourceLabel
 * @property {'daily' | 'weekly' | 'monthly' | 'yearly'} cadence
 * @property {number[]} values
 * @property {string[]} periods
 * @property {string} asOf        ISO day of the newest observation
 * @property {string} standing    what is counted and by whom, one or two sentences
 * @property {'points'} [change]  a move in points, where a percentage says nothing
 * @property {'plain'} tone       a count of the dead has no good direction: never red or green
 * @property {string} fact        the reading as a sentence, for the writer and the desk
 * @property {string} reading     what the chart is headed with; the last point alone is no reading of a rainy season
 * @property {string} note        its yardstick, beside it: what is usual, what it was, how fast it grows. May be empty
 */

/** How a country is named in a label. The map's own abbreviations are for a map. */
const PROSE_NAME = {
  US: 'the United States', GB: 'Britain', CD: 'DR Congo', CG: 'Congo', SS: 'South Sudan', CF: 'the Central African Republic',
  AE: 'the UAE', DO: 'the Dominican Republic', BA: 'Bosnia and Herzegovina', PH: 'the Philippines', NL: 'the Netherlands',
  GQ: 'Equatorial Guinea', MK: 'North Macedonia', SB: 'the Solomon Islands', EH: 'Western Sahara', SZ: 'Eswatini',
}
/** For the places too small for the map's table: Singapore, Malta. */
const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })
/** @param {string} cc */
export const countryLabel = (cc) => PROSE_NAME[cc] ?? CC_TO_TOPOJSON_NAME[cc] ?? regionNames.of(cc) ?? cc

/** Whether a dateline is a whole country, whose middle is no place. @param {string} name */
const isCountryName = (name) => {
  const bare = (/** @type {string | undefined} */ n) => String(n ?? '').replace(/^the /i, '').toLowerCase()
  return [...Object.values(PROSE_NAME), ...Object.values(CC_TO_TOPOJSON_NAME), ...Object.keys(CC_TO_TOPOJSON_NAME).map((cc) => regionNames.of(cc))].some((n) => bare(n) === bare(name))
}

const round = (/** @type {number} */ v, /** @type {number} */ places = 1) => Number(v.toFixed(places))
const grouped = (/** @type {number} */ n) => Math.round(n).toLocaleString('en-US')
const people = (/** @type {number} */ n) => (n >= 1e6 ? `${round(n / 1e6, 1)} million` : grouped(n))
const isoOf = (/** @type {number} */ ms) => new Date(ms).toISOString().slice(0, 10)
const monthMs = (/** @type {string} */ ym) => Date.parse(`${ym}-01T00:00:00Z`)
/** The last day of a month, `2026-11` → `2026-11-30`: the day a month's count is as of. */
const monthEnd = (/** @type {string} */ ym) => {
  const d = new Date(monthMs(ym))
  return isoOf(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))
}

/**
 * "the most since March 2026", when the newest reading beats at least `min`
 * before it; "the most in the record's 23 months" when it beats them all.
 *
 * @param {number[]} values @param {string[]} periods
 * @param {{ high?: string, low?: string, min?: number }} words
 */
export function standsOut(values, periods, { high = 'the most', low = 'the fewest', min = 3 } = {}) {
  const last = values[values.length - 1]
  for (const [word, beats] of /** @type {const} */ ([[high, (/** @type {number} */ v) => v < last], [low, (/** @type {number} */ v) => v > last]])) {
    let i = values.length - 2
    while (i >= 0 && beats(values[i])) i--
    if (values.length - 2 - i < min) continue
    return i >= 0 ? `${word} since ${periods[i]}` : `${word} in ${periods.length} ${/^\d{4}$/.test(periods[0]) ? 'years' : 'months'}`
  }
  return ''
}

/** @param {Omit<RecordRow, 'source' | 'tone'>} row @returns {RecordRow | null} */
const row = (row) =>
  row.values.length >= 2 && row.values.every(Number.isFinite) && row.values.length === row.periods.length
    ? { ...row, source: 'record', tone: 'plain' }
    : null

const comma = (/** @type {string} */ s) => (s ? `, ${s}` : '')

// ── What each family's data says ───────────────────────────────────────────
//
// `data` is what `record-sources.js` keeps for the family. Every builder
// answers null rather than a row it cannot stand behind.

/** Fewer deaths than this in the newest three months and the country has no war to chart. */
const MIN_RECENT_DEATHS = 60

/**
 * People killed a month in organised violence, by UCDP.
 *
 * Gaza and the West Bank are left out: UCDP files them under Israel, and the
 * count of them is the Health Ministry's (`gazaRow`).
 *
 * @param {{ months: string[], byCountry: Record<string, number[]> }} data @param {string} cc
 */
export function deathsRow(data, cc) {
  if (cc === 'IL' || cc === 'PS') return null
  const values = data?.byCountry?.[cc]
  if (!values || values.length !== data.months.length) return null
  if (values.slice(-3).reduce((a, b) => a + b, 0) < MIN_RECENT_DEATHS) return null
  const periods = data.months.map((m) => monthLabel(monthMs(m)))
  const name = countryLabel(cc)
  return row({
    id: `rec:deaths-${cc.toLowerCase()}`,
    label: `Killed in conflict, ${name}`,
    short: 'War deaths',
    unit: 'a month',
    sourceLabel: 'Uppsala Conflict Data Program',
    cadence: 'monthly',
    values,
    periods,
    asOf: monthEnd(data.months[data.months.length - 1]),
    standing: `Deaths a month in ${name} from battles, one-sided killings of civilians and fighting between armed groups. Researchers at Uppsala University code each event from published reports, so the count is a floor and rises as reports arrive.`,
    reading: `${grouped(values[values.length - 1])} in ${periods[periods.length - 1].slice(0, 3)}`,
    note: standsOut(values, periods) || `${grouped(values[values.length - 2])} in ${periods[periods.length - 2].slice(0, 3)}`,
    fact: `Uppsala University's conflict researchers count at least ${grouped(values[values.length - 1])} people killed in organised violence in ${name} in ${periods[periods.length - 1]}${comma(standsOut(values, periods))}`,
  })
}

/** Fewer than this and it is emigration with an asylum queue, not a country driven out. */
const MIN_DISPLACED = 500_000

/** @param {{ years: Record<string, [number, number, number][]> }} data year, refugees and asylum seekers, displaced inside @param {string} cc */
export function displacedRow(data, cc) {
  const list = data?.years?.[cc]
  if (!list || list.length < 5) return null
  const [year, abroad, inside] = list[list.length - 1]
  const total = abroad + inside
  if (total < MIN_DISPLACED) return null
  const values = list.map(([, a, i]) => round((a + i) / 1e6, 2))
  const name = countryLabel(cc)
  return row({
    id: `rec:displaced-${cc.toLowerCase()}`,
    label: `Forced from home, ${name}`,
    short: 'Displaced',
    unit: 'million',
    sourceLabel: 'UNHCR',
    cadence: 'yearly',
    values,
    periods: list.map(([y]) => String(y)),
    asOf: `${year}-06-30`,
    standing: `People from ${name} living as refugees or asylum seekers abroad, and those displaced inside the country, as the UN refugee agency counts them. The newest year is counted to its middle.`,
    reading: people(total),
    note: `${people(list[0][1] + list[0][2])} in ${list[0][0]}`,
    fact: `The UN refugee agency counts ${people(total)} people forced from home in ${name}: ${inside ? `${people(inside)} inside the country and ` : ''}${people(abroad)} abroad (${year} mid-year figure)`,
  })
}

/** @param {{ months: Record<string, [string, number][]> }} data @param {string} cc @param {number} now */
export function inflationRow(data, cc, now) {
  // The Fed's and the ECB's own series are on the money rail already.
  if (cc === 'US') return null
  const list = data?.months?.[cc]
  if (!list || list.length < 6) return null
  const [month, level] = list[list.length - 1]
  if (now - monthMs(month) > 170 * DAY) return null
  const values = list.map(([, v]) => round(v, 1))
  const periods = list.map(([m]) => monthLabel(monthMs(m)))
  const name = countryLabel(cc)
  return row({
    id: `rec:inflation-${cc.toLowerCase()}`,
    label: `Inflation, ${name}`,
    short: 'Inflation',
    unit: '%',
    sourceLabel: 'IMF, from national statistics',
    cadence: 'monthly',
    values,
    periods,
    asOf: monthEnd(month),
    standing: `How much more consumer prices in ${name} are than a year before, as its statistics office reports them to the IMF.`,
    reading: `${round(level, 1)}%`,
    note: standsOut(values, periods, { high: 'the fastest', low: 'the slowest' }) || `${values[values.length - 2]}% in ${periods[periods.length - 2].slice(0, 3)}`,
    fact: `Consumer prices in ${name} ${level < 0 ? 'fell' : 'rose'} ${Math.abs(round(level, 1))}% in the year to ${periods[periods.length - 1]}, IMF data show${comma(standsOut(values, periods, { high: 'the fastest', low: 'the slowest' }))}`,
  })
}

/** Every `step`th point back from the newest, so a year of days draws as a line of weeks. */
const thin = (/** @type {[string, number][]} */ list, /** @type {number} */ step) => list.filter((_, i) => (list.length - 1 - i) % step === 0)

/** @param {{ days: [string, number][] }} data */
export function gazaRow(data) {
  const list = thin((data?.days ?? []).slice(-364), 7)
  if (list.length < 8) return null
  const [day, total] = list[list.length - 1]
  const before = list[Math.max(0, list.length - 5)]
  return row({
    id: 'rec:gaza-killed',
    label: 'Killed in Gaza since October 2023',
    short: 'Killed',
    unit: '',
    sourceLabel: 'Gaza Health Ministry, via Tech for Palestine',
    cadence: 'weekly',
    values: list.map(([, v]) => v),
    periods: list.map(([d]) => dayLabel(Date.parse(d))),
    asOf: day,
    standing: 'Deaths the Gaza Health Ministry has recorded since 7 October 2023. It adds the newly killed, bodies recovered and earlier deaths its committee confirms, and does not separate fighters from civilians.',
    reading: grouped(total),
    note: `+${grouped(total - before[1])} in four weeks`,
    fact: `Gaza's Health Ministry counts ${grouped(total)} people killed since October 2023, ${grouped(total - before[1])} of them added in the four weeks to ${day}`,
  })
}

/** @param {{ cases: [string, number][], deaths: [string, number][] }} data */
export function ebolaRow(data) {
  const list = thin((data?.cases ?? []).slice(-180), 3)
  if (list.length < 5) return null
  const [day, total] = list[list.length - 1]
  const dead = data.deaths?.[data.deaths.length - 1]?.[1]
  const from = Date.parse(day) - 28 * DAY
  const before = [...data.cases].reverse().find(([d]) => Date.parse(d) <= from)
  return row({
    id: 'rec:ebola-cd',
    label: 'Ebola cases, DR Congo',
    short: 'Ebola cases',
    unit: '',
    sourceLabel: 'DR Congo health emergency centre, via OCHA HDX',
    cadence: 'daily',
    values: list.map(([, v]) => v),
    periods: list.map(([d]) => dayLabel(Date.parse(d))),
    asOf: day,
    standing: 'Confirmed cases in the outbreak declared in May 2026, added up day by day from the health ministry’s situation reports. People who died untested are not in it.',
    reading: grouped(total),
    note: before ? `+${grouped(total - before[1])} in four weeks` : '',
    fact: `DR Congo's health authorities had confirmed ${grouped(total)} Ebola cases${dead ? ` and ${grouped(dead)} deaths` : ''} by ${day}${before ? `, ${grouped(total - before[1])} of the cases in the last four weeks` : ''}`,
  })
}

/** @param {{ weeks: [string, number][] }} data */
export function elNinoRow(data) {
  const list = (data?.weeks ?? []).slice(-104)
  if (list.length < 20) return null
  const [day, v] = list[list.length - 1]
  const state = v >= 0.5 ? 'above normal, in El Niño range' : v <= -0.5 ? 'below normal, in La Niña range' : 'close to normal'
  return row({
    id: 'rec:el-nino',
    label: 'Pacific heat (Niño 3.4)',
    short: 'Pacific',
    unit: '°C above normal',
    sourceLabel: 'NOAA Climate Prediction Center',
    cadence: 'weekly',
    change: 'points',
    values: list.map(([, x]) => x),
    periods: list.map(([d]) => monthLabel(Date.parse(d))),
    asOf: day,
    standing: 'How far the central Pacific’s surface is from its normal temperature. Half a degree above, held for months, is an El Niño, which shifts rain and drought around the world.',
    reading: `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)} °C`,
    note: v >= 0.5 ? 'El Niño range' : v <= -0.5 ? 'La Niña range' : 'near normal',
    fact: `The central Pacific is ${Math.abs(v)} °C ${state} (NOAA, week of ${day})`,
  })
}

/** @param {{ days: [string, number, number][] }} data day, the world's mean temperature, the 1991–2020 mean for that date */
export function worldHeatRow(data) {
  const all = data?.days ?? []
  if (all.length < 60) return null
  // A week's mean: one day's weather over Siberia is not the climate.
  const weekly = []
  for (let i = all.length; i >= 7 && weekly.length < 104; i -= 7) {
    const w = all.slice(i - 7, i)
    weekly.unshift(/** @type {[string, number]} */ ([w[6][0], round(w.reduce((s, [, t, n]) => s + t - n, 0) / 7, 2)]))
  }
  const [day, v] = weekly[weekly.length - 1]
  return row({
    id: 'rec:world-heat',
    label: 'World temperature',
    short: 'World',
    unit: '°C above 1991–2020',
    sourceLabel: 'Copernicus ERA5, via Climate Reanalyzer',
    cadence: 'weekly',
    change: 'points',
    values: weekly.map(([, x]) => x),
    periods: weekly.map(([d]) => monthLabel(Date.parse(d))),
    asOf: day,
    standing: 'The air temperature over the whole planet, against the 1991–2020 average for the same dates. That average was itself about 0.9 °C above the late 1800s.',
    reading: `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)} °C`,
    note: 'against 1991–2020',
    fact: `The world's air was ${v} °C warmer than the 1991–2020 average in the week to ${day} (Copernicus ERA5)`,
  })
}

/** @param {{ days: [string, number][] }} data trillions of dollars */
export function usDebtRow(data) {
  const list = thin((data?.days ?? []).slice(-520), 10)
  if (list.length < 10) return null
  const [day, v] = list[list.length - 1]
  const first = list[0]
  return row({
    id: 'rec:us-debt',
    label: 'US national debt',
    short: 'US debt',
    unit: 'trillion dollars',
    sourceLabel: 'US Treasury',
    cadence: 'daily',
    values: list.map(([, x]) => round(x, 2)),
    periods: list.map(([d]) => monthLabel(Date.parse(d))),
    asOf: day,
    standing: 'Everything the US federal government owes, to investors and to its own trust funds, as the Treasury counts it each working day.',
    reading: `$${round(v, 1)} trillion`,
    note: `$${round(first[1], 1)} trillion in ${monthLabel(Date.parse(first[0]))}`,
    fact: `US national debt stood at $${round(v, 1)} trillion on ${day}, up $${round(v - first[1], 1)} trillion since ${monthLabel(Date.parse(first[0]))} (US Treasury)`,
  })
}

/** How far from a dateline a death is still the same fighting. At 100 km
 *  Beirut and Nabi Chit, or Taiz and Mokha, are one line under two names. */
const NEAR_KM = 50
/** Fewer than this near a town in a year, or in the newest three months, is not a front. */
const MIN_NEAR_YEAR = 40
const MIN_NEAR_RECENT = 10

const kmBetween = (/** @type {number} */ lat1, /** @type {number} */ lng1, /** @type {number} */ lat2, /** @type {number} */ lng2) => {
  const rad = Math.PI / 180
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(a))
}

/**
 * People killed a month in organised violence near one town, by UCDP.
 *
 * @param {{ months: string[], points?: [number, number, number, number][] }} data month's index, latitude, longitude, dead
 * @param {{ place: string, lat: number, lng: number }} at @param {string} cc
 */
export function deathsNearRow(data, at, cc) {
  // "Kharkiv Region" is the town's name and a word.
  const place = at.place.replace(/ (?:region|province|state|county|district|oblast)$/i, '')
  if (cc === 'IL' || cc === 'PS' || !data?.points || !placeKey(place) || isCountryName(place)) return null
  const values = data.months.map(() => 0)
  for (const [m, lat, lng, n] of data.points) if (Math.abs(lat - at.lat) < 1 && kmBetween(at.lat, at.lng, lat, lng) <= NEAR_KM) values[m] += n
  const total = (/** @type {number[]} */ list) => list.reduce((a, b) => a + b, 0)
  const year = total(values.slice(-12))
  if (values.length < 12 || year < MIN_NEAR_YEAR || total(values.slice(-3)) < MIN_NEAR_RECENT || !values[values.length - 1]) return null
  const periods = data.months.map((m) => monthLabel(monthMs(m)))
  const last = periods[periods.length - 1]
  return row({
    id: `rec:deaths-${cc.toLowerCase()}-${placeKey(place)}`,
    label: `Killed in conflict near ${place}`,
    short: 'War deaths nearby',
    unit: 'a month',
    sourceLabel: 'Uppsala Conflict Data Program',
    cadence: 'monthly',
    values,
    periods,
    asOf: monthEnd(data.months[data.months.length - 1]),
    standing: `Deaths a month within ${NEAR_KM} km of ${place} from battles, killings of civilians and fighting between armed groups. Researchers at Uppsala University place each event from published reports, so the count is a floor and rises as reports arrive.`,
    reading: `${grouped(year)} in a year`,
    note: `${grouped(values[values.length - 1])} in ${last.slice(0, 3)}`,
    fact: `Uppsala University's conflict researchers count at least ${grouped(year)} people killed in organised violence within ${NEAR_KM} km of ${place} in the year to ${last}, ${grouped(values[values.length - 1])} of them in that month`,
  })
}

/** @param {{ days: [string, number][] }} data settler attacks since October 2023, added up */
export function settlerRow(data) {
  // The total at the end of each month, and so the attacks within it.
  /** @type {Map<string, number>} */
  const ends = new Map()
  for (const [d, v] of data?.days ?? []) ends.set(d.slice(0, 7), v)
  const newest = data?.days?.at(-1)?.[0]
  if (!newest) return null
  // The month still running would draw as a fall.
  const months = [...ends].filter(([m]) => monthEnd(m) <= newest).slice(-25)
  if (months.length < 8) return null
  const values = months.slice(1).map(([, v], i) => v - months[i][1])
  if (values.some((v) => v < 0)) return null
  const names = months.slice(1).map(([m]) => m)
  const periods = names.map((m) => monthLabel(monthMs(m)))
  const last = values[values.length - 1]
  const year = values.slice(-12).reduce((a, b) => a + b, 0)
  return row({
    id: 'rec:settler-attacks',
    label: 'Settler attacks, West Bank',
    short: 'Settler attacks',
    unit: 'a month',
    sourceLabel: 'UN OCHA, via Tech for Palestine',
    cadence: 'monthly',
    values,
    periods,
    asOf: monthEnd(names[names.length - 1]),
    standing: 'Attacks by Israeli settlers on Palestinians in the occupied West Bank that hurt people, damaged property or both, as the UN humanitarian office records them.',
    reading: `${grouped(last)} in ${periods[periods.length - 1].slice(0, 3)}`,
    note: `${grouped(year)} in ${Math.min(12, values.length)} months`,
    fact: `The UN recorded ${grouped(last)} attacks by Israeli settlers on Palestinians in the West Bank in ${periods[periods.length - 1]}${comma(standsOut(values, periods))}`,
  })
}

// ── What is stolen, leaked and mined ───────────────────────────────────────

/** Sums by year up to this one, which is still running. @param {[string, number][]} list ISO day, amount @param {number} from */
function byYear(list, from) {
  /** @type {Map<number, number>} */
  const out = new Map()
  for (const [d, v] of list) {
    const y = Number(d.slice(0, 4))
    if (y >= from) out.set(y, (out.get(y) ?? 0) + v)
  }
  return [...out].sort((a, b) => a[0] - b[0])
}

/** @param {{ days: [string, number][] }} data each theft: its day and the dollars taken @param {number} now */
export function cryptoTheftRow(data, now) {
  const years = byYear(data?.days ?? [], 2017)
  const year = new Date(now).getUTCFullYear()
  if (years.length < 5 || years[years.length - 1][0] < year - 1) return null
  const [y, v] = years[years.length - 1]
  const before = years[years.length - 2]
  const billions = (/** @type {number} */ n) => `$${round(n / 1e9, 1)} billion`
  return row({
    id: 'rec:crypto-stolen',
    label: 'Cryptocurrency stolen each year',
    short: 'Crypto stolen',
    unit: 'billion dollars',
    sourceLabel: 'DefiLlama',
    cadence: 'yearly',
    values: years.map(([, x]) => round(x / 1e9, 2)),
    periods: years.map(([k]) => String(k)),
    asOf: /** @type {string} */ (data.days.map(([d]) => d).sort().at(-1)),
    standing: 'What was taken in the hacks of exchanges, wallets and blockchain services that DefiLlama has listed, at the day’s prices. The newest year is not over until its last day.',
    reading: `${billions(v)} in ${y}`,
    note: `${billions(before[1])} in ${before[0]}`,
    fact: `Hacks of crypto exchanges and services took ${billions(v)} in ${y}${y === year ? ' so far' : ''}, against ${billions(before[1])} in ${before[0]} (DefiLlama's list)`,
  })
}

/** @param {{ days: [string, number][] }} data each breach: the day it was listed and the accounts in it @param {number} now */
export function breachesRow(data, now) {
  const years = byYear((data?.days ?? []).map(([d]) => [d, 1]), 2014)
  const year = new Date(now).getUTCFullYear()
  if (years.length < 5 || years[years.length - 1][0] < year - 1) return null
  const [y, v] = years[years.length - 1]
  const before = years[years.length - 2]
  const accounts = data.days.filter(([d]) => d.startsWith(String(y))).reduce((s, [, n]) => s + n, 0)
  return row({
    id: 'rec:data-breaches',
    label: 'Data breaches made public',
    short: 'Data breaches',
    unit: 'a year',
    sourceLabel: 'Have I Been Pwned',
    cadence: 'yearly',
    values: years.map(([, x]) => x),
    periods: years.map(([k]) => String(k)),
    asOf: /** @type {string} */ (data.days.map(([d]) => d).sort().at(-1)),
    standing: 'Sites and companies whose stolen user records were added each year to Have I Been Pwned, the public register where people check whether their address has leaked.',
    reading: `${grouped(v)} in ${y}`,
    note: `${people(accounts)} accounts`,
    fact: `Have I Been Pwned, the public register of leaked data, added ${grouped(v)} breaches in ${y}, covering ${people(accounts)} accounts, against ${grouped(before[1])} breaches in ${before[0]}`,
  })
}

/** Fewer than this on the list and a maker has no line of its own. */
const MIN_MAKER_FLAWS = 12

/**
 * Software flaws the US cyber agency lists as used in attacks: those of the
 * maker the title names, where it has enough of them, and of every maker else.
 *
 * @param {{ flaws: [string, string][] }} data day listed, maker @param {string} title @param {number} now
 */
export function exploitedRow(data, title, now) {
  const flaws = data?.flaws ?? []
  const year = new Date(now).getUTCFullYear()
  /** @type {Map<string, number>} */
  const count = new Map()
  for (const [, maker] of flaws) count.set(maker, (count.get(maker) ?? 0) + 1)
  const maker = [...count].filter(([m, n]) => n >= MIN_MAKER_FLAWS && title.toLowerCase().split(/[^a-z0-9]+/).includes(m.toLowerCase())).sort((a, b) => b[1] - a[1])[0]?.[0]
  // The list opened in November 2021 with years of old flaws in it.
  const years = byYear(flaws.filter(([, m]) => !maker || m === maker).map(([d]) => [d, 1]), 2022)
  if (years.length < 4 || years[years.length - 1][0] < year - 1) return null
  const [y, v] = years[years.length - 1]
  const before = years[years.length - 2]
  return row({
    id: `rec:exploited${maker ? `-${placeKey(maker)}-flaws` : '-flaws'}`,
    label: maker ? `${maker} flaws used in attacks` : 'Software flaws used in attacks',
    short: 'Flaws in use',
    unit: 'a year',
    sourceLabel: 'US Cybersecurity and Infrastructure Security Agency',
    cadence: 'yearly',
    values: years.map(([, x]) => x),
    periods: years.map(([k]) => String(k)),
    asOf: /** @type {string} */ (flaws.map(([d]) => d).sort().at(-1)),
    standing: `Flaws in ${maker ? `${maker}’s products` : 'software and devices'} that the US cyber agency has added to its list of those attackers are known to be using, by the year each was added.`,
    reading: `${grouped(v)} in ${y}`,
    note: `${grouped(before[1])} in ${before[0]}`,
    fact: `The US cyber agency added ${grouped(v)} ${maker ? `${maker} ` : 'software '}flaws to its list of those known to be used in attacks in ${y}, against ${grouped(before[1])} in ${before[0]}`,
  })
}

/** @param {{ steps: [string, number][] }} data each change of difficulty, about one a fortnight */
export function miningRow(data) {
  const list = (data?.steps ?? []).slice(-53)
  if (list.length < 20) return null
  const [day, v] = list[list.length - 1]
  const top = Math.max(...list.map(([, x]) => x))
  const off = Math.round((1 - v / top) * 100)
  const peak = /** @type {[string, number]} */ (list.find(([, x]) => x === top))
  return row({
    id: 'rec:bitcoin-difficulty',
    label: 'Bitcoin mining difficulty',
    short: 'Mining difficulty',
    unit: 'trillion',
    sourceLabel: 'mempool.space',
    cadence: 'weekly',
    values: list.map(([, x]) => round(x / 1e12, 1)),
    periods: list.map(([d]) => monthLabel(Date.parse(d))),
    asOf: day,
    standing: 'How hard it is to mine a bitcoin. The network resets it about every two weeks to the computing power competing for coins: it falls when miners switch machines off.',
    reading: `${round(v / 1e12, 0)} trillion`,
    note: off > 0 ? `${off}% below ${monthLabel(Date.parse(peak[0]))}’s peak` : 'the highest yet',
    fact: `Bitcoin's mining difficulty, which follows the computing power competing for coins, stood at ${round(v / 1e12, 0)} trillion on ${day}${off > 0 ? `, ${off}% below its peak in ${monthLabel(Date.parse(peak[0]))}` : ', its highest yet'}`,
  })
}

// ── What a country sells, owes and makes ───────────────────────────────────

/** @param {{ years: Record<string, [number, number][]> }} data SIPRI's trend-indicator value @param {string} cc @param {number} now */
export function armsExportsRow(data, cc, now) {
  const list = (data?.years?.[cc] ?? []).slice(-LONG_YEARS)
  if (list.length < 10) return null
  const [year, v] = list[list.length - 1]
  // Below this it is a seller in single deals, and the line is noise.
  if (new Date(now).getUTCFullYear() - year > 2 || v < 100e6) return null
  const values = list.map(([, x]) => round(x / 1e9, 2))
  const periods = list.map(([y]) => String(y))
  const name = countryLabel(cc)
  return row({
    id: `rec:arms-${cc.toLowerCase()}`,
    label: `Arms exports, ${name}`,
    short: 'Arms exports',
    unit: 'billion, SIPRI value',
    sourceLabel: 'SIPRI, via World Bank',
    cadence: 'yearly',
    values,
    periods,
    asOf: `${year}-12-31`,
    standing: `Major weapons ${name} delivered abroad in a year. SIPRI values each by what it can do, not by its price, so the figure tracks volume and differs from the sales a government reports.`,
    reading: `${values[values.length - 1]} billion in ${year}`,
    note: standsOut(values, periods, { low: 'the least' }) || `${values[0]} billion in ${periods[0]}`,
    fact: `The volume of major weapons ${name} delivered abroad came to ${values[values.length - 1]} billion on SIPRI's scale in ${year}, which counts capability and not price${comma(standsOut(values, periods, { low: 'the least' }))}`,
  })
}

/** The IMF's own two lines for a country's economy. */
export const OUTLOOK = {
  growth: {
    code: 'NGDP_RPCH', label: 'Economic growth', short: 'Growth', unit: '%', words: /\b(?:economic growth|GDP|recession|econom(?:y|ies) (?:grew|grow\w*|shr[aiu]nk\w*|contract\w*|expand\w*|slow\w*))\b/i,
    standing: 'How much more the country produced than the year before, after inflation. The newest year is the IMF’s estimate.',
  },
  debt: {
    code: 'GGXWDG_NGDP', label: 'Government debt', short: 'Public debt', unit: '% of GDP', words: /\b(?:(?:public|government|national|sovereign|foreign|external) debts?|debt (?:relief|crisis|burden|ratio|levels?)|IMF|bailout|(?:sovereign|government) bonds?)\b/i,
    standing: 'What the government owes, as a share of what the country produces in a year. The newest year is the IMF’s estimate.',
  },
}

/** @param {keyof typeof OUTLOOK} key @param {{ years: Record<string, [number, number][]> }} data @param {string} cc @param {number} now */
export function outlookRow(key, data, cc, now) {
  // Its debt is counted daily (`usDebtRow`).
  if (key === 'debt' && cc === 'US') return null
  const thisYear = new Date(now).getUTCFullYear()
  // The IMF writes its forecasts into the same row: none is drawn.
  const list = (data?.years?.[cc] ?? []).filter(([y]) => y <= thisYear).slice(-25)
  if (list.length < 10 || list[list.length - 1][0] < thisYear - 1) return null
  const def = OUTLOOK[key]
  const values = list.map(([, v]) => round(v, 1))
  const periods = list.map(([y]) => String(y))
  const [year] = list[list.length - 1]
  const last = values[values.length - 1]
  const name = countryLabel(cc)
  const words = key === 'growth' ? { high: 'the fastest', low: 'the slowest' } : { high: 'the highest', low: 'the lowest' }
  return row({
    id: `rec:${key}-${cc.toLowerCase()}`,
    label: `${def.label}, ${name}`,
    short: def.short,
    unit: def.unit,
    sourceLabel: 'IMF',
    cadence: 'yearly',
    change: 'points',
    values,
    periods,
    asOf: `${year}-12-31`,
    standing: def.standing,
    reading: `${last}%${key === 'debt' ? ' of GDP' : ''} in ${year}`,
    note: standsOut(values, periods, words) || `${values[values.length - 2]}% in ${periods[periods.length - 2]}`,
    fact:
      key === 'growth'
        ? `The IMF estimates the economy of ${name} ${last < 0 ? 'shrank' : 'grew'} ${Math.abs(last)}% in ${year}${comma(standsOut(values, periods, words))}`
        : `The IMF puts the government debt of ${name} at ${last}% of GDP in ${year}${comma(standsOut(values, periods, words))}`,
  })
}

// ── Long views: Our World in Data, by country and year ─────────────────────

/**
 * The yearly series a country's story can be set against. `words` are what the
 * story's own text must say; the desk then judges whether the line is its own.
 *
 * Only charts Our World in Data serves as a file are here. It answers 403 for
 * the ones it holds under a licence that forbids passing them on.
 *
 * @type {Record<string, { slug: string, label: string, unit: string, by: string, words: RegExp, scale?: number, places?: number, points?: true, stale?: number, says: string, standing: string }>}
 */
export const LONG_VIEWS = {
  coal: {
    slug: 'share-electricity-coal', label: 'Electricity from coal', unit: '%', by: 'Ember, Energy Institute', points: true, places: 1,
    words: /\bcoal\b/i, says: 'of electricity came from coal', standing: 'The share of the country’s electricity generated from coal.',
  },
  solar: {
    slug: 'share-electricity-solar', label: 'Electricity from solar', unit: '%', by: 'Ember, Energy Institute', points: true, places: 1,
    words: /\bsolar\b(?! (?:system|flare|storm|eclipse|wind|probe|physic|observ))/i, says: 'of electricity came from solar', standing: 'The share of the country’s electricity generated from sunlight.',
  },
  ev: {
    slug: 'electric-car-sales-share', label: 'Electric share of new cars', unit: '%', by: 'International Energy Agency', points: true, places: 0,
    words: /\b(?:electric (?:[\w-]+ )?(?:cars?|vehicles?|trucks?|vans?|buses)|EVs?|new.energy (?:[\w-]+ )?(?:cars?|vehicles?|trucks?))\b/i, says: 'of new cars sold were electric', standing: 'The share of new cars sold that are battery-electric or plug-in hybrid.',
  },
  military: {
    slug: 'military-spending-as-a-share-of-gdp-sipri', label: 'Military spending', unit: '% of GDP', by: 'SIPRI', points: true, places: 1,
    words: /\b(?:(?:defen[cs]e|military|arms) (?:budget|spending|exports?|expenditure|build-?up)|conscript(?:ion|s)?|rearm\w*)\b/i, says: 'of GDP went to the military', standing: 'What the country spends on its armed forces, as a share of its economy.',
  },
  fertility: {
    slug: 'children-per-woman-un', label: 'Births per woman', unit: '', by: 'UN Population Division', points: true, places: 2,
    words: /\b(?:birth ?rates?|fertility|births? (?:fall|fell|drop|declin)\w*|childless\w*|shrinking population|population decline)\b/i, says: 'births per woman were recorded', standing: 'How many children a woman would have over her life at that year’s birth rates. About 2.1 keeps a population level.',
  },
  measles: {
    slug: 'reported-cases-of-measles', label: 'Measles cases', unit: 'a year', by: 'WHO', words: /\bmeasles\b/i, says: 'measles cases were reported', standing: 'Measles cases the country reported to the World Health Organization each year.',
  },
  warheads: {
    slug: 'nuclear-warhead-stockpiles', label: 'Nuclear warheads', unit: '', by: 'Federation of American Scientists',
    words: /\b(?:nuclear (?:arsenal|warheads?|weapons?|arms|stockpiles?)|warheads?)\b/i, says: 'nuclear warheads were in the stockpile', standing: 'Warheads the country’s military holds for use, as the Federation of American Scientists estimates them. Retired ones waiting to be dismantled are left out.',
  },
  homicide: {
    slug: 'homicide-rate-unodc', label: 'Homicide rate', unit: 'per 100,000', by: 'UN Office on Drugs and Crime', places: 1,
    words: /\b(?:homicides?|murder rate|gang (?:violence|war)|femicides?)\b/i, says: 'homicides per 100,000 people were recorded', standing: 'People killed in homicides each year for every 100,000 who live there.',
  },
  launches: {
    slug: 'yearly-number-of-objects-launched-into-outer-space', label: 'Objects launched into space', unit: 'a year', by: 'UN Office for Outer Space Affairs',
    words: /\b(?:rockets? (?:launch\w*|production|maker)|launch(?:ed)? (?:a |its |the )?(?:satellites?|rockets?)|satellite launch\w*|(?:earth.observation|communications?|radar) satellites?|satellite constellation|space agency)\b/i, says: 'objects were launched into space', standing: 'Satellites, probes, landers and crewed craft the country registered as launched each year.',
  },
  hunger: {
    slug: 'prevalence-of-undernourishment', label: 'Undernourished', unit: '%', by: 'UN Food and Agriculture Organization', points: true, places: 1,
    words: /\b(?:hunger|famine|malnutrition|malnourish\w*|undernourish\w*|starv\w+|food aid)\b/i, says: 'of people were undernourished', standing: 'The share of people who do not get enough food for an active life.',
  },
  jobless: {
    slug: 'unemployment-rate', label: 'Unemployment', unit: '%', by: 'ILO, via World Bank', points: true, places: 1,
    words: /\b(?:unemployment|jobless\w*|unemployed)\b/i, says: 'of the workforce was unemployed', standing: 'The share of people who want work and have none, as the International Labour Organization models it.',
  },
  parliament: {
    slug: 'seats-held-by-women-in-national-parliaments', label: 'Women in parliament', unit: '%', by: 'Inter-Parliamentary Union', points: true, places: 0,
    words: /\bwomen(?:'s)?\b[^.]{0,60}\b(?:parliament|lawmakers|seats|quota|MPs)\b/i, says: 'of seats in parliament were held by women', standing: 'The share of seats in the national parliament’s lower house held by women.',
  },
  electricity: {
    slug: 'share-of-the-population-with-access-to-electricity', label: 'People with electricity', unit: '%', by: 'World Bank', points: true, places: 0,
    words: /\b(?:power (?:grid|cuts?|outages?|shortages?)|blackouts?|electricity (?:access|supply|shortages?)|(?:no|without|lacks?|unreliable) (?:electricity|power)|electrif\w+)\b/i, says: 'of people had electricity', standing: 'The share of people with electricity at home. It counts a connection, not how many hours a day it works.',
  },
  children: {
    slug: 'child-mortality', label: 'Children who die before five', unit: '%', by: 'UN Inter-agency Group for Child Mortality Estimation', points: true, places: 1,
    words: /\b(?:child mortality|infant mortality|newborns?|maternity|midwi(?:fe|ves))\b/i, says: 'of children died before they turned five', standing: 'The share of newborns who die before their fifth birthday.',
  },
  emissions: {
    slug: 'annual-co2-emissions-per-country', label: 'Carbon dioxide emissions', unit: 'million tonnes', by: 'Global Carbon Project', scale: 1e-6, places: 0,
    words: /\b(?:carbon (?:emissions?|dioxide|tax|market|border)|CO2|greenhouse gas(?:es)?|climate (?:target|pledge|goal))\b/i, says: 'million tonnes of carbon dioxide were emitted from fossil fuels and cement', standing: 'Carbon dioxide from burning fossil fuels and making cement inside the country, a year.',
  },
  oil: {
    slug: 'oil-production-by-country', label: 'Oil production', unit: 'million tonnes', by: 'Energy Institute', scale: 1 / 11.63, places: 0,
    words: /\b(?:(?:crude|oil) (?:exports?|output|production|shipments?|fields?|terminals?|industry|embargo|sales)|crude|oilfields?|barrels (?:a|per) day|OPEC\+?)\b/i, says: 'million tonnes of oil were produced', standing: 'Crude oil and the liquids that come up with natural gas, produced inside the country in a year.',
  },
  gas: {
    slug: 'gas-production-by-country', label: 'Natural gas production', unit: 'billion cubic metres', by: 'Energy Institute', scale: 0.1, places: 0,
    words: /\b(?:natural gas|gas (?:exports?|fields?|production|pipelines?|supply|supplies|sales)|LNG)\b/i, says: 'billion cubic metres of natural gas were produced', standing: 'Natural gas produced inside the country in a year.',
  },
  nuclear: {
    slug: 'share-electricity-nuclear', label: 'Electricity from nuclear', unit: '%', by: 'Ember, Energy Institute', points: true, places: 1,
    words: /\b(?:nuclear (?:power|plants?|energy|reactors?)|reactors?)\b/i, says: 'of electricity came from nuclear plants', standing: 'The share of the country’s electricity generated in nuclear plants.',
  },
  renewables: {
    slug: 'share-electricity-renewables', label: 'Electricity from renewables', unit: '%', by: 'Ember, Energy Institute', points: true, places: 0,
    words: /\b(?:renewables?|renewable (?:energy|power)|wind (?:farms?|power|turbines?)|hydro(?:power|electric\w*))\b/i, says: 'of electricity came from renewables', standing: 'The share of the country’s electricity generated from water, wind, sun and other renewables.',
  },
  wheat: {
    slug: 'wheat-production', label: 'Wheat harvest', unit: 'million tonnes', by: 'UN Food and Agriculture Organization', scale: 1e-6, places: 1,
    words: /\b(?:wheat|flour)\b/i, says: 'million tonnes of wheat were harvested', standing: 'Wheat harvested in the country in a year.',
  },
  rice: {
    slug: 'rice-production', label: 'Rice harvest', unit: 'million tonnes', by: 'UN Food and Agriculture Organization', scale: 1e-6, places: 1,
    words: /\b(?:rice|paddy)\b/, says: 'million tonnes of rice were harvested', standing: 'Rice harvested in the country in a year, weighed in the husk.',
  },
  robots: {
    slug: 'annual-industrial-robots-installed', label: 'Factory robots installed', unit: 'a year', by: 'International Federation of Robotics',
    words: /\b(?:(?:industrial|factory|manufacturing) (?:robots?|automation)|robot(?:ics)? (?:makers?|manufacturers?|industry|density)|robots?\b[^.]{0,80}\b(?:factor(?:y|ies)|assembly|production lines?))\b/i, says: 'industrial robots were installed', standing: 'New industrial robots put to work in the country’s factories each year.',
  },
  aimoney: {
    slug: 'private-investment-in-artificial-intelligence', label: 'Private investment in AI', unit: 'billion dollars', by: 'Stanford AI Index', scale: 1e-9, places: 1,
    words: /\b(?:AI|artificial intelligence|chatbots?)\b[^.]{0,80}\b(?:invest\w*|fund(?:s|ing|raising)?|borrow\w*|bonds?|valuation|valued|billion|bubble|data cent(?:er|re)s?|spending)\b/i, says: 'billion dollars of private money went into AI companies', standing: 'Private money put into companies that build or use artificial intelligence, in a year, after inflation.',
  },
  internet: {
    slug: 'share-of-individuals-using-the-internet', label: 'People online', unit: '%', by: 'International Telecommunication Union', points: true, places: 0,
    words: /\b(?:internet|social media|offline|smartphones?|broadband|digital (?:divide|wallets?|payments?)|mobile (?:data|money|wallets?))\b/i, says: 'of people used the internet', standing: 'The share of people who used the internet in the last three months.',
  },
  speech: {
    slug: 'freedom-of-expression-index', label: 'Freedom of expression, 0 to 1', unit: '', by: 'V-Dem Institute', points: true, places: 2,
    words: /\b(?:journalis\w+|press freedom|free speech|freedom of (?:expression|speech|the press)|censor\w*|broadcasters?|news (?:channel|outlet|website)s?|bloggers?)\b/i, says: 'on a scale from 0 to 1 was the rating for freedom of expression', standing: 'How free people and the press are to discuss politics, from 0 to 1, as country experts judge it for the V-Dem Institute in Gothenburg.',
  },
  vaccinated: {
    slug: 'share-of-children-vaccinated-against-measles', label: 'Vaccinated against measles', unit: '%', by: 'WHO and UNICEF', points: true, places: 0,
    words: /\b(?:vaccin\w+|immuni[sz]ation|measles)\b/i, says: 'of one-year-olds had a first measles vaccine', standing: 'The share of one-year-olds given a first dose of measles vaccine. About 95% stops the disease from spreading.',
  },
  tourists: {
    slug: 'international-tourist-arrivals', label: 'Tourist arrivals', unit: 'million', by: 'UN Tourism', scale: 1e-6, places: 1,
    words: /\b(?:tourists?|tourism|holidaymakers|resorts?)\b/i, says: 'million tourists arrived', standing: 'Visitors from abroad who stayed at least one night, in a year.',
  },
  migrants: {
    slug: 'migrant-stock-share', label: 'People born abroad', unit: '%', by: 'UN Population Division', points: true, places: 1,
    words: /\b(?:immigra\w+|migrants?|deport\w+|citizenship|naturali[sz]\w+|visas?|asylum)\b/i, says: 'of the people living there were born abroad', standing: 'The share of the people living in the country who were born in another, by the UN’s count, taken every five years or so.',
  },
  prison: {
    slug: 'prison-population-rate', label: 'People in prison', unit: 'per 100,000', by: 'World Prison Brief and UNODC',
    words: /\b(?:prisons?|jails?|inmates?|prison(?:ers| conditions)|overcrowded)\b/i, says: 'people in every 100,000 were in prison', standing: 'People held in the country’s prisons, awaiting trial or sentenced, for every 100,000 who live there.',
  },
  forest: {
    slug: 'tree-cover-loss', label: 'Tree cover lost', unit: 'thousand hectares', by: 'Global Forest Watch', scale: 1e-3, places: 0,
    words: /\b(?:deforest\w*|logging|loggers?|rainforests?|wildfires?|forest fires?|bushfires?)\b/i, says: 'thousand hectares of tree cover were lost', standing: 'Tree cover cleared, logged or burned in a year, measured from satellites. Some of it grows back.',
  },
  malaria: {
    slug: 'incidence-of-malaria', label: 'Malaria cases', unit: 'per 1,000 at risk', by: 'WHO', places: 0,
    words: /\bmalaria\b/i, says: 'malaria cases were counted for every 1,000 people at risk', standing: 'New malaria cases in a year for every 1,000 people who live where it spreads.',
  },
  tb: {
    slug: 'incidence-of-tuberculosis-sdgs', label: 'Tuberculosis cases', unit: 'per 100,000', by: 'WHO', places: 0,
    words: /\btuberculosis\b/i, says: 'people in every 100,000 fell ill with tuberculosis', standing: 'People who fell ill with tuberculosis in a year for every 100,000, as the World Health Organization estimates it.',
  },
  cholera: {
    slug: 'number-reported-cases-of-cholera', label: 'Cholera cases', unit: 'a year', by: 'WHO',
    words: /\bcholera\b/i, says: 'cholera cases were reported', standing: 'Cholera cases the country reported to the World Health Organization each year.',
  },
  poverty: {
    slug: 'share-of-population-in-extreme-poverty', label: 'In extreme poverty', unit: '%', by: 'World Bank', points: true, places: 1, stale: 5,
    words: /\b(?:poverty|poorest|handouts?|cash transfers?|destitut\w+)\b/i, says: 'of people lived in extreme poverty', standing: 'The share of people who live on less than $3 a day, at what the money buys at home. Counted in the years with a household survey.',
  },
  remittances: {
    slug: 'remittances', label: 'Money sent home from abroad', unit: '% of GDP', by: 'World Bank', points: true, places: 1,
    words: /\b(?:remittances?|diaspora|migrant workers|send(?:ing)? money home)\b/i, says: 'of GDP came from money sent home by people abroad', standing: 'What people working abroad send home, as a share of the country’s economy.',
  },
  water: {
    slug: 'proportion-using-safely-managed-drinking-water', label: 'People with safe water at home', unit: '%', by: 'WHO and UNICEF', points: true, places: 0,
    words: /\b(?:(?:drinking|safe|clean|tap|piped) water|water (?:shortages?|supply|supplies|crisis|tankers?|scarcity|pumps?))\b/i, says: 'of people had safe drinking water at home', standing: 'The share of people with drinking water at home that is clean and there when they need it.',
  },
  doctors: {
    slug: 'physicians-per-1000-people', label: 'Doctors', unit: 'per 1,000 people', by: 'WHO, via World Bank', places: 1,
    words: /\b(?:(?:doctors?|medics|surgeons?|physicians)\b[^.]{0,60}\b(?:short\w*|strik\w+|emigrat\w+|leav\w+|quit\w*|unpaid|per)|short\w* of (?:doctors|medics|staff))\b/i, says: 'doctors worked for every 1,000 people', standing: 'Doctors working in the country for every 1,000 people who live there.',
  },
  cobalt: {
    slug: 'cobalt-production', label: 'Cobalt mined', unit: 'thousand tonnes', by: 'Energy Institute', scale: 1e-3, places: 0,
    words: /\b(?:cobalt|critical minerals|battery (?:metals|minerals))\b/i, says: 'thousand tonnes of cobalt were mined', standing: 'Cobalt, a metal batteries need, mined in the country in a year.',
  },
  lithium: {
    slug: 'lithium-production', label: 'Lithium mined', unit: 'thousand tonnes', by: 'Energy Institute', scale: 1e-3, places: 0,
    words: /\b(?:lithium|critical minerals|battery (?:metals|minerals))\b/i, says: 'thousand tonnes of lithium were mined', standing: 'Lithium, the metal batteries are named after, mined in the country in a year.',
  },
  students: {
    slug: 'gross-enrollment-ratio-in-tertiary-education', label: 'In higher education', unit: '%', by: 'UNESCO', points: true, places: 0,
    words: /\b(?:student loans?|universit(?:y|ies) (?:fees|places|students|admissions?|entrance)|higher education|graduates)\b/i, says: 'of the university age group was enrolled in higher education', standing: 'Students in higher education as a share of the age group that would be there.',
  },
}

/** Years a long view draws. */
const LONG_YEARS = 30
/** A yearly figure older than this says little about today's story: Ukraine's
 *  electricity to 2022 is the line from before its power plants were bombed. */
const LONG_STALE_YEARS = 3

/** @param {keyof typeof LONG_VIEWS | string} key @param {Record<string, [number, number][]>} data by country: year, value @param {string} cc @param {number} now */
export function longViewRow(key, data, cc, now) {
  const def = LONG_VIEWS[key]
  const list = (data?.[cc] ?? []).slice(-LONG_YEARS)
  if (!def || list.length < 6) return null
  const [year] = list[list.length - 1]
  if (new Date(now).getUTCFullYear() - year > (def.stale ?? LONG_STALE_YEARS)) return null
  const values = list.map(([, v]) => round(v * (def.scale ?? 1), def.places ?? 0))
  // Everyone has electricity, or nobody has a warhead: nothing to draw.
  if (def.unit === '%' && values[values.length - 1] >= 99) return null
  if (values.every((v) => v === values[0])) return null
  const name = countryLabel(cc)
  const first = list[0]
  const say = (/** @type {number} */ v) => `${v >= 1000 ? grouped(v) : v}${def.unit.startsWith('%') ? '%' : ''}`
  return row({
    id: `rec:${key}-${cc.toLowerCase()}`,
    label: `${def.label}, ${name}`,
    short: def.label,
    unit: def.unit,
    sourceLabel: `${def.by}, via Our World in Data`,
    cadence: 'yearly',
    ...(def.points ? { change: /** @type {const} */ ('points') } : {}),
    values,
    periods: list.map(([y]) => String(y)),
    asOf: `${year}-12-31`,
    standing: def.standing,
    reading: `${say(values[values.length - 1])}${def.unit && !def.unit.startsWith('%') && def.unit !== 'a year' ? ` ${def.unit}` : def.unit === '% of GDP' ? ' of GDP' : ''} in ${year}`,
    note: `${say(values[0])} in ${first[0]}`,
    fact: `In ${name}, ${say(values[values.length - 1])} ${def.says} in ${year}, against ${say(values[0])} in ${first[0]} (${def.by})`,
  })
}

// ── The weather and the ground at the dateline ─────────────────────────────

/**
 * What the weather record is asked for under each kind of story. The words are
 * the event's own names: "storm" and "freeze" are left to the desk's reading
 * only where a second word pins them to weather.
 */
export const WEATHER = {
  heat: { words: /\b(?:heat ?waves?|extreme heat|record heat|hottest|sweltering|scorching|heat ?stroke)\b/i, parameter: 'T2M_MAX' },
  cold: { words: /\b(?:cold (?:wave|snap|spell)|blizzards?|snow ?storms?|snowfall|heavy snow|frostbite|sub-?zero|freezing (?:temperatures|cold|weather)|avalanches?)\b/i, parameter: 'T2M_MIN' },
  rain: { words: /\b(?:floods?|flooding|flooded|landslides?|mudslides?|torrential|monsoon|heavy rains?|downpours?|cyclone|typhoon|hurricane|drought)\b/i, parameter: 'PRECTOTCORR' },
}

/** Days of weather drawn, and years behind the normal. */
export const WEATHER_DAYS = 60
export const NORMAL_YEARS = 10

const placeKey = (/** @type {string} */ place) =>
  place.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/**
 * The days at one place against the same dates of the years before.
 *
 * @param {'heat' | 'cold' | 'rain'} kind
 * @param {{ place: string, lat: number, lng: number }} at
 * @param {[string, number][]} days every day held, oldest first: `NORMAL_YEARS` and the window
 */
export function weatherRow(kind, at, days) {
  const window = days.slice(-WEATHER_DAYS)
  if (window.length < 30 || !placeKey(at.place)) return null
  const end = Date.parse(window[window.length - 1][0])
  const start = Date.parse(window[0][0])
  const past = []
  for (let y = 1; y <= NORMAL_YEARS; y++) {
    const back = (/** @type {number} */ ms) => {
      const d = new Date(ms)
      return Date.UTC(d.getUTCFullYear() - y, d.getUTCMonth(), d.getUTCDate())
    }
    const same = days.filter(([d]) => Date.parse(d) >= back(start) && Date.parse(d) <= back(end)).map(([, v]) => v)
    if (same.length >= window.length * 0.9) past.push(same)
  }
  if (past.length < 5) return null
  const mean = (/** @type {number[]} */ list) => list.reduce((a, b) => a + b, 0) / list.length
  const sum = (/** @type {number[]} */ list) => list.reduce((a, b) => a + b, 0)
  const values = window.map(([, v]) => round(v, 1))
  const day = window[window.length - 1][0]
  const rain = kind === 'rain'
  const normal = rain ? mean(past.map(sum)) : mean(past.map(mean))
  const reading = rain ? sum(values) : mean(values.slice(-7))
  // A chart of an ordinary week under a story of a heatwave says the story is
  // wrong, when it is the grid cell or the date that is.
  const lately = values.slice(-14)
  const shows = { heat: Math.max(...lately) >= normal + 4, cold: Math.min(...lately) <= normal - 4, rain: reading >= normal * 1.3 || Math.max(...lately) >= 40 }[kind]
  if (!shows) return null
  const name = { heat: 'Daily high', cold: 'Nightly low', rain: 'Rain' }[kind]
  const facts = rain
    ? `${at.place} had ${Math.round(reading)} mm of rain in the ${window.length} days to ${day}, against ${Math.round(normal)} mm in those dates on average over the ${past.length} years before (NASA)`
    : `${at.place}'s ${kind === 'heat' ? 'daily highs' : 'nightly lows'} averaged ${round(reading, 1)} °C in the week to ${day}; over the same season in the ${past.length} years before the average was ${round(normal, 1)} °C (NASA)`
  return row({
    id: `rec:${kind}-${placeKey(at.place)}`,
    label: `${name}, ${at.place}`,
    short: name,
    unit: rain ? 'mm' : '°C',
    sourceLabel: 'NASA POWER',
    cadence: 'daily',
    ...(rain ? {} : { change: /** @type {const} */ ('points') }),
    values,
    periods: window.map(([d]) => dayLabel(Date.parse(d))),
    asOf: day,
    standing: `${facts.replace(/ \(NASA\)$/, '')}. Estimated for the area around the place from satellites and weather models, not read off one station.`,
    reading: rain ? `${Math.round(reading)} mm in ${window.length} days` : `${round(reading, 1)} °C`,
    note: `${rain ? `${Math.round(normal)} mm` : `${round(normal, 1)} °C`} is usual`,
    fact: facts,
  })
}

export const QUAKE_WORDS = /\b(?:earthquakes?|aftershocks?|tremors?|seismic|magnitude[- ]\d)/i

/**
 * The strongest earthquake of each year within 300 km, by the USGS.
 *
 * @param {{ place: string, lat: number, lng: number }} at
 * @param {[string, number][]} quakes day and magnitude, any order
 * @param {number} now
 */
export function quakeRow(at, quakes, now) {
  /** @type {Map<number, number>} */
  const best = new Map()
  for (const [d, m] of quakes) {
    const y = Number(d.slice(0, 4))
    if (Number.isFinite(m) && m > (best.get(y) ?? 0)) best.set(y, m)
  }
  const list = [...best].sort((a, b) => a[0] - b[0])
  if (list.length < 5 || list[list.length - 1][0] !== new Date(now).getUTCFullYear() || !placeKey(at.place)) return null
  const newest = quakes.map(([d]) => d).sort().at(-1)
  const strong = quakes.filter(([, m]) => m >= 6).length
  return row({
    id: `rec:quakes-${placeKey(at.place)}`,
    label: `Strongest quake each year, near ${at.place}`,
    short: 'Strongest quake',
    unit: '',
    sourceLabel: 'US Geological Survey',
    cadence: 'yearly',
    change: 'points',
    values: list.map(([, m]) => round(m, 1)),
    periods: list.map(([y]) => String(y)),
    asOf: String(newest),
    standing: `The largest earthquake within 300 km of ${at.place} in each year that had one of magnitude 5 or more. Each whole step is about 32 times the energy.`,
    reading: `${round(list[list.length - 1][1], 1)} in ${list[list.length - 1][0]}`,
    note: `${strong} of magnitude 6 or more since ${list[0][0]}`,
    fact: `The USGS records ${quakes.length} earthquakes of magnitude 5 or more within 300 km of ${at.place} since ${list[0][0]}, ${strong} of them magnitude 6 or more`,
  })
}

// ── Which records a story has ──────────────────────────────────────────────

// The means and the fighters, never the dead alone: a crush, a flood and an
// outbreak have a toll too, and none of them is a war's.
const VIOLENCE = /\b(?:air ?strikes?|strikes? (?:on|hit|kill\w*)|drones?|missiles?|shell(?:ed|ing)|bomb\w*|militants?|militias?|insurgents?|jihadists?|gunmen|clash\w*|offensive|massacre|ambush\w*|rebels?|paramilitar\w+|ceasefire|truce|attack(?:s|ed)?|troops|soldiers?|war)\b/i
const FLIGHT = /\b(?:displaced|displacement|refugees?|fled|flee(?:ing)?|asylum|returnees?)\b/i
const PRICES = /\b(?:inflation|cost of living|consumer prices|food prices|prices (?:rise|rose|jump|soar|climb)\w*|currency|devalu\w+|subsid\w+|wages?|rents?|budget|central bank|interest rates?)\b/i
const GAZA = /\b(?:gaza|gazans?|khan younis|rafah|deir el-balah|jabalia)\b/i
const EBOLA = /\bebola\b/i
const ELNINO = /\bel ni(?:ñ|n)o\b|\bla ni(?:ñ|n)a\b/i
const CLIMATE = /\b(?:global (?:warming|temperatures?|heating)|climate (?:change|crisis|record)|hottest year|warmest year|paris agreement)\b/i
const USDEBT = /\b(?:national debt|debt ceiling|debt limit|federal (?:debt|deficit)|budget deficit)\b/i
const WEST_BANK = /\b(?:west bank|settlers?|jordan valley|hebron|nablus|jenin|tubas|tulkarm|ramallah)\b/i
const CRYPTO_THEFT = /\b(?:crypto\w*|bitcoin|ether\w*|stablecoins?|blockchain)\b[\s\S]*\b(?:stole|stolen|thefts?|hack\w*|heists?|looted|drained)\b|\b(?:stole|stolen|thefts?|hack\w*|heists?|looted|drained)\b[\s\S]*\b(?:crypto\w*|bitcoin|ether\w*|stablecoins?)\b/i
const MINING = /\bbitcoin\b[\s\S]*\b(?:min(?:ing|ers?|ed)|hash ?rate)\b|\b(?:mining|miners?|hash ?rate)\b[\s\S]*\bbitcoin\b/i
const BREACH = /\b(?:data (?:breach\w*|leaks?|thefts?)|breach(?:es|ed)?|leaked (?:data|records|passwords)|stolen (?:data|records|credentials|passwords))\b/i
const EXPLOIT = /\b(?:vulnerabilit(?:y|ies)|zero-days?|security (?:flaws?|holes?|bugs?)|unpatched|patch(?:es|ed)|exploit(?:ed|s|ing)?)\b/i
const ARMS_TRADE = /\b(?:(?:arms|weapons?|defen[cs]e) (?:exports?|sales?|deals?|deliver\w+|transfers?|makers?|embargo)|arms trade)\b/i

/** The most records one story is shown. */
export const PER_STORY = 6

/**
 * The records a story could be set against, from the held data alone: no
 * request. In the order they are likeliest to be its own.
 *
 * @param {{ text: string, countries: string[], at?: { place: string, lat: number, lng: number } }} story
 *   its words with its title on the first line, the countries it is about with
 *   the one it is datelined in first, and its dateline
 * @param {Record<string, any>} base family → data (`fetch-records.js`)
 * @param {number} now
 * @returns {RecordRow[]}
 */
export function recordsFor({ text, countries, at }, base, now) {
  /** @type {(RecordRow | null)[]} */
  const out = []
  const where = countries.slice(0, 2)
  const [title] = text.split('\n', 1)
  const gaza = GAZA.test(text)
  if (EBOLA.test(text) && base.ebola) out.push(ebolaRow(base.ebola))
  if (gaza && VIOLENCE.test(text) && base.gaza) out.push(gazaRow(base.gaza))
  // The town's own line instead of its country's: it is another one for each
  // front, where the country's is the same under every story of the war. With
  // both on the list, a second strike on one town drew the whole country.
  const near = VIOLENCE.test(text) && base.deaths && at && where[0] ? deathsNearRow(base.deaths, at, where[0]) : null
  out.push(near)
  if (WEST_BANK.test(text) && base.westbank) out.push(settlerRow(base.westbank))
  if (VIOLENCE.test(text) && base.deaths) for (const cc of near ? where.slice(1) : where) out.push(deathsRow(base.deaths, cc))
  if (FLIGHT.test(text) && base.displaced) for (const cc of where) out.push(displacedRow(base.displaced, cc))
  if (PRICES.test(text) && base.inflation) for (const cc of where) out.push(inflationRow(base.inflation, cc, now))
  if (ELNINO.test(text) && base.elnino) out.push(elNinoRow(base.elnino))
  if (CLIMATE.test(text) && base.worldheat) out.push(worldHeatRow(base.worldheat))
  if (USDEBT.test(text) && where.includes('US') && base.usdebt) out.push(usDebtRow(base.usdebt))
  if (CRYPTO_THEFT.test(text) && base.cryptotheft) out.push(cryptoTheftRow(base.cryptotheft, now))
  if (MINING.test(text) && base.mining) out.push(miningRow(base.mining))
  if (BREACH.test(text) && base.breaches) out.push(breachesRow(base.breaches, now))
  if (EXPLOIT.test(text) && base.exploited) out.push(exploitedRow(base.exploited, title, now))
  if (ARMS_TRADE.test(text) && base.armsexports) for (const cc of where) out.push(armsExportsRow(base.armsexports, cc, now))
  for (const key of /** @type {const} */ (['growth', 'debt'])) {
    if (OUTLOOK[key].words.test(text) && base[key]) for (const cc of where) out.push(outlookRow(key, base[key], cc, now))
  }
  // Those the title names first: a word in the last paragraph is a mention.
  const long = Object.entries(LONG_VIEWS).filter(([, def]) => def.words.test(text))
  long.sort(([, a], [, b]) => Number(b.words.test(title)) - Number(a.words.test(title)))
  for (const [key] of long) {
    if (!base.longviews?.[key]) continue
    for (const cc of where) out.push(longViewRow(key, base.longviews[key], cc, now))
  }
  return out.filter((r) => r !== null).slice(0, PER_STORY)
}

/** The kinds of place record a story asks for: weather at most once, and quakes. @param {string} text */
export function placeKindsFor(text) {
  /** @type {('heat' | 'cold' | 'rain' | 'quakes')[]} */
  const kinds = []
  for (const kind of /** @type {const} */ (['heat', 'cold', 'rain'])) {
    if (WEATHER[kind].words.test(text)) {
      kinds.push(kind)
      break
    }
  }
  if (QUAKE_WORDS.test(text)) kinds.push('quakes')
  return kinds
}

/** The words that name a country in a headline, longest first: "South Sudan" before "Sudan". @type {[RegExp, string][]} */
const NAMED = Object.entries(CC_TO_TOPOJSON_NAME)
  .flatMap(([cc, name]) => [...new Set([name, regionNames.of(cc) ?? name])].map((n) => /** @type {[string, string]} */ ([n, cc])))
  .concat([['United States', 'US'], ['Britain', 'GB'], ['DR Congo', 'CD'], ['Democratic Republic of the Congo', 'CD'], ['Türkiye', 'TR'], ['Gaza', 'PS'], ['West Bank', 'PS'], ['Khartoum', 'SD'], ['Darfur', 'SD'], ['Kyiv', 'UA']])
  .sort((a, b) => b[0].length - a[0].length)
  .map(([n, cc]) => [new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`), cc])

/**
 * The countries a selected story names, before it has a dateline: its title
 * first, then its angle, in the order they stand. The first is the one its
 * records are offered for, so a name that only opens a longer one does not count.
 *
 * @param {{ title?: string, angle?: string }} story
 * @returns {string[]}
 */
export function countriesNamed(story) {
  /** @type {string[]} */
  const out = []
  for (const text of [story.title, story.angle]) {
    let rest = String(text ?? '')
    /** @type {[number, string][]} */
    const found = []
    for (const [re, cc] of NAMED) {
      const at = rest.search(re)
      if (at < 0) continue
      found.push([at, cc])
      rest = rest.replace(new RegExp(re, 'g'), (m) => ' '.repeat(m.length))
    }
    out.push(...found.sort((a, b) => a[0] - b[0]).map(([, cc]) => cc))
  }
  return [...new Set(out)]
}

/**
 * What the writer is offered, from the held data alone: the records of the
 * story's own country, two at most, as a sentence each. The desk sees them all
 * and judges; a writer handed a figure tends to use it.
 *
 * @param {{ text: string, countries: string[] }} story @param {Record<string, any>} base @param {number} now
 */
export const recordOffer = ({ text, countries }, base, now) =>
  recordsFor({ text, countries: countries.slice(0, 1) }, base, now)
    .slice(0, 2)
    .map((r) => ({ id: r.id, kind: 'record', fact: r.fact, level: r.values[r.values.length - 1], unit: r.unit, asOf: r.asOf, source: r.sourceLabel }))

/**
 * The record an id names, from the held data: how one a published story draws
 * is brought up to date. Null for a place's, which the id cannot rebuild.
 *
 * @param {string} id @param {Record<string, any>} base @param {number} now
 * @returns {RecordRow | null}
 */
export function rowById(id, base, now) {
  if (id === 'rec:gaza-killed') return base.gaza ? gazaRow(base.gaza) : null
  if (id === 'rec:ebola-cd') return base.ebola ? ebolaRow(base.ebola) : null
  if (id === 'rec:el-nino') return base.elnino ? elNinoRow(base.elnino) : null
  if (id === 'rec:world-heat') return base.worldheat ? worldHeatRow(base.worldheat) : null
  if (id === 'rec:us-debt') return base.usdebt ? usDebtRow(base.usdebt) : null
  if (id === 'rec:settler-attacks') return base.westbank ? settlerRow(base.westbank) : null
  if (id === 'rec:crypto-stolen') return base.cryptotheft ? cryptoTheftRow(base.cryptotheft, now) : null
  if (id === 'rec:data-breaches') return base.breaches ? breachesRow(base.breaches, now) : null
  if (id === 'rec:bitcoin-difficulty') return base.mining ? miningRow(base.mining) : null
  const m = /^rec:([a-z]+)-([a-z]{2})$/.exec(id)
  if (!m) return null
  const cc = m[2].toUpperCase()
  if (m[1] === 'deaths') return base.deaths ? deathsRow(base.deaths, cc) : null
  if (m[1] === 'displaced') return base.displaced ? displacedRow(base.displaced, cc) : null
  if (m[1] === 'inflation') return base.inflation ? inflationRow(base.inflation, cc, now) : null
  if (m[1] === 'arms') return base.armsexports ? armsExportsRow(base.armsexports, cc, now) : null
  if (m[1] === 'growth' || m[1] === 'debt') return base[m[1]] ? outlookRow(m[1], base[m[1]], cc, now) : null
  return LONG_VIEWS[m[1]] && base.longviews?.[m[1]] ? longViewRow(m[1], base.longviews[m[1]], cc, now) : null
}

/** The prefix that says an id is a record. */
export const isRecordId = (/** @type {unknown} */ id) => typeof id === 'string' && id.startsWith('rec:')
