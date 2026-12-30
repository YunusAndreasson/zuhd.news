// Where the records come from: each source asked, and its answer cut down to
// what `records.js` builds a row from. All of them are keyless.
//
// What was looked at and left out (2026-12-29): Open-Meteo and its river
// forecasts, whose free service is for non-commercial use; IDMC's displacement
// events, which need a client key, and whose copies on HDX are 121 files
// behind a bot check; and the INRB's own outbreak repository, which asks to be
// written to first. The Ebola counts here are the health ministry's CC-BY
// copy on HDX.

import { candidateCsvUrl, compareReleases, newestRelease } from './conflict.js'
import { ALPHA3_TO_ALPHA2 } from './country-codes.js'
import { csvObjects } from './csv.js'
import { fetchJson, fetchOk, fetchText } from './http.js'
import { iso2OfCountryName } from './country-hazards.js'
import { codeFromTopojsonName } from '../../shared/countries/iso.ts'
import { LONG_VIEWS, NORMAL_YEARS, OUTLOOK, WEATHER, WEATHER_DAYS } from './records.js'
import { runSettled } from './concurrency.js'

const HOUR = 3600_000
const DAY = 24 * HOUR
const isoOf = (/** @type {number} */ ms) => new Date(ms).toISOString().slice(0, 10)
const iso2 = (/** @type {string} */ iso3) => /** @type {Record<string, string>} */ (ALPHA3_TO_ALPHA2)[iso3]

// ── Deaths in conflict ─────────────────────────────────────────────────────

/** The first release the monthly line starts from: January 2025. */
const DEATHS_FROM = '25.0.1'
/** The newest release known when this was written, where the walk forward starts on a first run. */
const DEATHS_FLOOR = '26.0.11'

/** UCDP writes some countries with their former names in brackets. */
const ucdpCountry = (/** @type {string} */ name) => iso2OfCountryName(name.replace(/\s*\(.*\)\s*$/, ''), codeFromTopojsonName)[0] ?? UCDP_NAMES[name]
/** @type {Record<string, string>} */
const UCDP_NAMES = { 'DR Congo (Zaire)': 'CD', 'Yemen (North Yemen)': 'YE', 'Bosnia-Herzegovina': 'BA', 'Ivory Coast': 'CI' }

/** Every release from the first to `newest`, a month each. */
export function releasesTo(/** @type {string} */ newest) {
  const out = []
  let [y, , m] = DEATHS_FROM.split('.').map(Number)
  while (compareReleases(`${y}.0.${m}`, newest) <= 0) {
    out.push(`${y}.0.${m}`)
    if (++m > 12) {
      m = 1
      y++
    }
  }
  return out
}

/** One release's deaths, by country and by place: the events that began in its own month. @param {string} csv @param {string} version */
export function deathsInRelease(csv, version) {
  const [y, , m] = version.split('.')
  const month = `20${y}-${m.padStart(2, '0')}`
  /** @type {Record<string, number>} */
  const totals = {}
  /** @type {[number, number, number][]} */
  const points = []
  for (const r of csvObjects(csv, ['date_start', 'country', 'best', 'where_prec', 'latitude', 'longitude'])) {
    if (!r.date_start.startsWith(month)) continue
    const cc = ucdpCountry(r.country)
    const n = Number(r.best)
    if (!(n > 0)) continue
    if (cc) totals[cc] = (totals[cc] ?? 0) + n
    // 1 to 3 is a town, its surroundings or its district; above that the point
    // is the middle of a province.
    const lat = Number(r.latitude)
    const lng = Number(r.longitude)
    if (Number(r.where_prec) <= 3 && Number.isFinite(lat) && Number.isFinite(lng)) points.push([Number(lat.toFixed(2)), Number(lng.toFixed(2)), n])
  }
  return { month, totals, points }
}

/**
 * A release is read once and kept: a month's file does not change, and the
 * whole line is some twenty-three of them.
 *
 * @param {any} previous @param {AbortSignal} signal
 */
async function fetchDeaths(previous, signal) {
  const held = previous?.releases ?? {}
  const newestHeld = Object.keys(held).sort(compareReleases).at(-1) ?? DEATHS_FLOOR
  const { version } = await newestRelease(compareReleases(newestHeld, DEATHS_FLOOR) > 0 ? newestHeld : DEATHS_FLOOR, async (v) => {
    const head = await fetch(candidateCsvUrl(v), { method: 'HEAD', signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) })
    return { ok: head.ok, said: `HTTP ${head.status}` }
  })
  const wanted = releasesTo(version)
  const missing = wanted.filter((v) => !held[v]?.points)
  const { values } = await runSettled(missing, 4, async (v) => deathsInRelease(await fetchText(candidateCsvUrl(v), { timeoutMs: 40_000, signal }), v))
  /** @type {Record<string, { month: string, totals: Record<string, number>, points: [number, number, number][] }>} */
  const releases = {}
  for (const v of wanted) {
    const r = held[v] ?? values[missing.indexOf(v)]
    if (r) releases[v] = r
  }
  // A month with no file would draw as a month of peace: the line starts after
  // the last hole in it.
  const run = []
  for (const v of [...wanted].reverse()) {
    if (!releases[v]) break
    run.unshift(releases[v])
  }
  if (run.length < 6) throw new Error(`only ${run.length} months in a row`)
  /** @type {Record<string, number[]>} */
  const byCountry = {}
  for (const cc of new Set(run.flatMap((r) => Object.keys(r.totals)))) byCountry[cc] = run.map((r) => r.totals[cc] ?? 0)
  return { releases, months: run.map((r) => r.month), byCountry, points: run.flatMap((r, i) => (r.points ?? []).map(([lat, lng, n]) => [i, lat, lng, n])) }
}

// ── Displacement, prices ───────────────────────────────────────────────────

const UNHCR = 'https://api.unhcr.org/population/v1/population/?limit=6000&coo_all=true&cf_type=ISO'

/** @param {any} json */
export function displacedFrom(json) {
  /** @type {Record<string, [number, number, number][]>} */
  const years = {}
  for (const r of json?.items ?? []) {
    const cc = iso2(r.coo_iso)
    if (!cc) continue
    const abroad = (Number(r.refugees) || 0) + (Number(r.asylum_seekers) || 0) + (Number(r.oip) || 0)
    years[cc] ??= []
    years[cc].push([Number(r.year), abroad, Number(r.idps) || 0])
  }
  for (const list of Object.values(years)) list.sort((a, b) => a[0] - b[0])
  return { years }
}

const IMF_CPI = 'https://api.imf.org/external/sdmx/2.1/data/IMF.STA,CPI/.CPI._T.YOY_PCH_PA_PT.M'

/** The IMF's SDMX, which is flat enough to be read as text. @param {string} xml */
export function inflationFrom(xml) {
  /** @type {Record<string, [string, number][]>} */
  const months = {}
  for (const s of xml.matchAll(/<Series ([^>]*)>([\s\S]*?)<\/Series>/g)) {
    const cc = iso2(/COUNTRY="(\w+)"/.exec(s[1])?.[1] ?? '')
    if (!cc) continue
    /** @type {[string, number][]} */
    const list = []
    for (const o of s[2].matchAll(/<Obs ([^>]*)\/>/g)) {
      const t = /TIME_PERIOD="(\d{4})-M(\d{2})"/.exec(o[1])
      const v = Number(/OBS_VALUE="([^"]+)"/.exec(o[1])?.[1])
      if (t && Number.isFinite(v)) list.push([`${t[1]}-${t[2]}`, v])
    }
    list.sort((a, b) => (a[0] < b[0] ? -1 : 1))
    if (list.length) months[cc] = list
  }
  return { months }
}

// ── Gaza, Ebola ────────────────────────────────────────────────────────────

const GAZA = 'https://data.techforpalestine.org/api/v2/casualties_daily.min.json'
const WEST_BANK = 'https://data.techforpalestine.org/api/v2/west_bank_daily.min.json'

/** @param {any[]} json */
export const gazaFrom = (json) => ({
  days: json
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d?.report_date) && Number.isFinite(d.ext_killed_cum))
    .map((d) => /** @type {[string, number]} */ ([d.report_date, d.ext_killed_cum])),
})

const EBOLA =
  'https://data.humdata.org/dataset/e902b209-b7bc-42f9-893a-294276d7cc62/resource/f7c9b552-0d41-4559-9fae-c450175fc39c/download/drc_ebola_cases_consolidated.csv'

/**
 * The ministry's file, confirmed and added up: the country's own rows (level 0),
 * and each health zone's cases now and four weeks before (level 3), for the map.
 *
 * @param {string} csv
 */
export function ebolaFrom(csv) {
  /** @type {{ cases: [string, number][], deaths: [string, number][], zones: { name: string, code: string, asOf: string, cases: number, before: number }[] }} */
  const out = { cases: [], deaths: [], zones: [] }
  /** @type {Map<string, { name: string, days: [string, number][] }>} */
  const zones = new Map()
  for (const r of csvObjects(csv, ['location_level', 'location_name', 'location_code', 'reference_date', 'measure', 'case_classification', 'value'])) {
    if (r.location_level !== '3' || r.case_classification !== 'confirmed' || r.measure !== 'cases' || r.value === '' || !/^CD\d/.test(r.location_code)) continue
    const z = zones.get(r.location_code) ?? { name: r.location_name, days: [] }
    z.days.push([r.reference_date, Number(r.value)])
    zones.set(r.location_code, z)
  }
  for (const [code, { name, days }] of zones) {
    days.sort((a, b) => (a[0] < b[0] ? -1 : 1))
    const [asOf, cases] = days[days.length - 1]
    const month = isoOf(Date.parse(asOf) - 28 * DAY)
    const before = days.findLast(([d]) => d <= month)?.[1] ?? 0
    if (cases > 0) out.zones.push({ name, code, asOf, cases, before })
  }
  out.zones.sort((a, b) => b.cases - a.cases)
  for (const r of csvObjects(csv, ['location_level', 'reference_date', 'measure', 'case_classification', 'value'])) {
    if (r.location_level !== '0' || r.case_classification !== 'confirmed') continue
    const list = r.measure === 'cases' ? out.cases : r.measure === 'deaths' ? out.deaths : null
    const n = Number(r.value)
    if (list && r.value !== '' && Number.isFinite(n)) list.push([r.reference_date, n])
  }
  for (const list of [out.cases, out.deaths]) list.sort((a, b) => (a[0] < b[0] ? -1 : 1))
  return out
}

/** Settler attacks since October 2023, day by day, from the same project's West Bank file. @param {any[]} json */
export const westBankFrom = (json) => ({
  days: json
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d?.report_date) && Number.isFinite(d.settler_attacks_cum))
    .map((d) => /** @type {[string, number]} */ ([d.report_date, d.settler_attacks_cum])),
})

// ── Thefts, breaches, flaws, mining ────────────────────────────────────────

/** @param {any[]} json */
export const cryptoTheftFrom = (json) => ({
  days: json.filter((h) => Number.isFinite(h?.date) && h.amount > 0).map((h) => /** @type {[string, number]} */ ([isoOf(h.date * 1000), h.amount])),
})

/** Breaches as the register lists them; the made-up ones and the plain spam lists are not breaches. @param {any[]} json */
export const breachesFrom = (json) => ({
  days: json
    .filter((b) => /^\d{4}-\d{2}-\d{2}T/.test(b?.AddedDate) && b.PwnCount > 0 && !b.IsFabricated && !b.IsSpamList)
    .map((b) => /** @type {[string, number]} */ ([b.AddedDate.slice(0, 10), b.PwnCount])),
})

/** The US cyber agency's list, from its own mirror on GitHub: its site refuses this server. @param {string} csv */
export const exploitedFrom = (csv) => ({
  flaws: csvObjects(csv, ['dateAdded', 'vendorProject'])
    .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.dateAdded))
    .map((r) => /** @type {[string, string]} */ ([r.dateAdded, r.vendorProject])),
})

/** @param {any} json */
export const miningFrom = (json) => ({
  steps: (json?.difficulty ?? []).filter((/** @type {any} */ d) => d?.time > 0 && d.difficulty > 0).map((/** @type {any} */ d) => /** @type {[string, number]} */ ([isoOf(d.time * 1000), d.difficulty])),
})

// ── The IMF's outlook, SIPRI's arms ────────────────────────────────────────

/** @param {any} json @param {string} code */
export function outlookFrom(json, code) {
  /** @type {Record<string, [number, number][]>} */
  const years = {}
  for (const [iso3, list] of Object.entries(json?.values?.[code] ?? {})) {
    const cc = iso2(iso3)
    if (cc) years[cc] = Object.entries(/** @type {Record<string, number>} */ (list)).map(([y, v]) => /** @type {[number, number]} */ ([Number(y), v])).filter(([y, v]) => y >= 1995 && Number.isFinite(v)).sort((a, b) => a[0] - b[0])
  }
  if (!Object.keys(years).length) throw new Error(`no countries in ${code}`)
  return { years }
}
const outlook = (/** @type {string} */ code) => async (/** @type {any} */ _, /** @type {AbortSignal} */ signal) =>
  outlookFrom(await fetchJson(`https://www.imf.org/external/datamapper/api/v1/${code}`, { timeoutMs: 30_000, signal }), code)

/** @param {any} json the World Bank's answer: a page's header, then its rows */
export function armsExportsFrom(json) {
  /** @type {Record<string, [number, number][]>} */
  const years = {}
  for (const r of json?.[1] ?? []) {
    const cc = iso2(r.countryiso3code)
    if (!cc || typeof r.value !== 'number') continue
    years[cc] ??= []
    years[cc].push([Number(r.date), r.value])
  }
  for (const list of Object.values(years)) list.sort((a, b) => a[0] - b[0])
  return { years }
}

// ── Volcanoes, for the map ─────────────────────────────────────────────────

const VOLCANOES = 'https://volcano.si.edu/news/WeeklyVolcanoRSS.xml'

/** The Smithsonian's weekly report, one item per volcano in eruption: its name, its place, whether it is new. @param {string} xml */
export function volcanoesFrom(xml) {
  /** @type {{ id: string, name: string, country: string, lat: number, lng: number, at: string, fresh: boolean }[]} */
  const volcanoes = []
  for (const [, item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const title = /<title>(.*?) \(([^)]*)\) - Report for .*? - (.*?)<\/title>/.exec(item)
    const point = /<georss:point>(-?[\d.]+) (-?[\d.]+)<\/georss:point>/.exec(item)
    const id = /#vn_(\d+)/.exec(item)?.[1]
    const at = Date.parse(/<pubDate>(.*?)<\/pubDate>/.exec(item)?.[1] ?? '')
    if (!title || !point || !id || !Number.isFinite(at)) continue
    volcanoes.push({ id, name: title[1], country: title[2], lat: Number(point[1]), lng: Number(point[2]), at: new Date(at).toISOString(), fresh: /^New/i.test(title[3]) })
  }
  return { volcanoes }
}

// ── The planet, the debt ───────────────────────────────────────────────────

const NINO = 'https://www.cpc.ncep.noaa.gov/data/indices/wksst9120.for'
const MONTH = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

/** Fixed columns: the week, then a temperature and its anomaly for each of four boxes; the third is Niño 3.4. @param {string} text */
export function ninoFrom(text) {
  /** @type {[string, number][]} */
  const weeks = []
  for (const line of text.split('\n')) {
    const m = /^\s*(\d{2})([A-Z]{3})(\d{4})\s+(.*)$/.exec(line)
    if (!m) continue
    // `26.5-0.2` runs together below zero.
    const n = [...m[4].matchAll(/-?\d+\.\d/g)].map((x) => Number(x[0]))
    if (n.length === 8) weeks.push([`${m[3]}-${String(MONTH.indexOf(m[2]) + 1).padStart(2, '0')}-${m[1]}`, n[5]])
  }
  return { weeks: weeks.slice(-160) }
}

const WORLD = 'https://climatereanalyzer.org/clim/t2_daily/json/era5_world_t2_day.json'

/** @param {any[]} json one entry a year and one a baseline, each a value a day of the year */
export function worldHeatFrom(json) {
  const normal = json.find((y) => y.name === '1991-2020')?.data
  if (!Array.isArray(normal)) throw new Error('no 1991-2020 baseline')
  /** @type {[string, number, number][]} */
  const days = []
  for (const y of json.filter((e) => /^\d{4}$/.test(e.name)).slice(-3)) {
    for (const [i, v] of y.data.entries()) {
      if (typeof v !== 'number') continue
      const ms = Date.UTC(Number(y.name), 0, 1 + i)
      if (new Date(ms).getUTCFullYear() !== Number(y.name)) continue
      days.push([isoOf(ms), v, normal[i]])
    }
  }
  return { days }
}

const DEBT =
  'https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v2/accounting/od/debt_to_penny?fields=record_date,tot_pub_debt_out_amt&sort=-record_date&page%5Bsize%5D=520'

/** @param {any} json */
export const usDebtFrom = (json) => ({
  days: (json?.data ?? [])
    .map((/** @type {any} */ d) => /** @type {[string, number]} */ ([d.record_date, Number(d.tot_pub_debt_out_amt) / 1e12]))
    .filter((/** @type {[string, number]} */ [, v]) => Number.isFinite(v))
    .reverse(),
})

// ── Our World in Data ──────────────────────────────────────────────────────

const owid = (/** @type {string} */ slug) => `https://ourworldindata.org/grapher/${slug}.csv?useColumnShortNames=true`

/** A chart's file: `entity,code,year,<value>`, with the regions' columns after. @param {string} csv @param {number} from the first year kept */
export function longViewFrom(csv, from) {
  /** @type {Record<string, [number, number][]>} */
  const out = {}
  const [header] = csv.split('\n', 1)
  const value = header.trim().split(',')[3]
  for (const r of csvObjects(csv, ['code', 'year', value])) {
    const cc = iso2(r.code)
    const year = Number(r.year)
    if (!cc || year < from || r[value] === '') continue
    const v = Number(r[value])
    if (!Number.isFinite(v)) continue
    out[cc] ??= []
    out[cc].push([year, Number(v.toPrecision(5))])
  }
  for (const list of Object.values(out)) list.sort((a, b) => a[0] - b[0])
  return out
}

/** @param {any} previous @param {AbortSignal} signal */
async function fetchLongViews(previous, signal) {
  const keys = Object.keys(LONG_VIEWS)
  const from = new Date().getUTCFullYear() - 32
  const { values, failed, firstError } = await runSettled(keys, 3, async (key) => longViewFrom(await fetchText(owid(LONG_VIEWS[key].slug), { timeoutMs: 30_000, signal }), from))
  if (failed === keys.length) throw new Error(firstError ?? 'no chart answered')
  if (failed) console.error(`  ⚠ longviews: ${failed} of ${keys.length} charts failed (${firstError}); the last ones read stand`)
  /** @type {Record<string, any>} */
  const out = {}
  keys.forEach((key, i) => {
    const data = values[i] ?? previous?.[key]
    if (data) out[key] = data
  })
  return out
}

// ── The families, and how long each stands ─────────────────────────────────

/**
 * `every`: how old an answer may be before the source is asked again. `keep`:
 * how old it may be and still be used when the source does not answer.
 *
 * @type {Record<string, { every: number, keep: number, get: (previous: any, signal: AbortSignal) => Promise<any> }>}
 */
export const FAMILIES = {
  deaths: { every: 20 * HOUR, keep: 40 * DAY, get: fetchDeaths },
  displaced: { every: 7 * DAY, keep: 90 * DAY, get: async (_, signal) => displacedFrom(await fetchJson(`${UNHCR}&yearFrom=2012&yearTo=${new Date().getUTCFullYear()}`, { timeoutMs: 30_000, signal })) },
  inflation: { every: 20 * HOUR, keep: 40 * DAY, get: async (_, signal) => inflationFrom(await fetchText(`${IMF_CPI}?startPeriod=${new Date().getUTCFullYear() - 2}-01`, { timeoutMs: 40_000, signal })) },
  gaza: { every: 4 * HOUR, keep: 7 * DAY, get: async (_, signal) => gazaFrom(await fetchJson(GAZA, { timeoutMs: 30_000, signal })) },
  ebola: { every: 8 * HOUR, keep: 10 * DAY, get: async (_, signal) => ebolaFrom(await csvOrThrow(EBOLA, signal)) },
  westbank: { every: 12 * HOUR, keep: 40 * DAY, get: async (_, signal) => westBankFrom(await fetchJson(WEST_BANK, { timeoutMs: 30_000, signal })) },
  cryptotheft: { every: 20 * HOUR, keep: 40 * DAY, get: async (_, signal) => cryptoTheftFrom(await fetchJson('https://api.llama.fi/hacks', { timeoutMs: 30_000, signal })) },
  breaches: { every: 20 * HOUR, keep: 40 * DAY, get: async (_, signal) => breachesFrom(await fetchJson('https://haveibeenpwned.com/api/v3/breaches', { timeoutMs: 30_000, signal })) },
  exploited: { every: 20 * HOUR, keep: 40 * DAY, get: async (_, signal) => exploitedFrom(await fetchText('https://raw.githubusercontent.com/cisagov/kev-data/main/known_exploited_vulnerabilities.csv', { timeoutMs: 30_000, signal })) },
  mining: { every: 20 * HOUR, keep: 30 * DAY, get: async (_, signal) => miningFrom(await fetchJson('https://mempool.space/api/v1/mining/hashrate/3y', { timeoutMs: 20_000, signal })) },
  growth: { every: 7 * DAY, keep: 200 * DAY, get: outlook(OUTLOOK.growth.code) },
  debt: { every: 7 * DAY, keep: 200 * DAY, get: outlook(OUTLOOK.debt.code) },
  armsexports: { every: 7 * DAY, keep: 200 * DAY, get: async (_, signal) => armsExportsFrom(await fetchJson(`https://api.worldbank.org/v2/country/all/indicator/MS.MIL.XPRT.KD?format=json&per_page=20000&date=1995:${new Date().getUTCFullYear()}`, { timeoutMs: 40_000, signal })) },
  volcanoes: { every: 12 * HOUR, keep: 14 * DAY, get: async (_, signal) => volcanoesFrom(await fetchText(VOLCANOES, { timeoutMs: 20_000, signal })) },
  elnino: { every: 20 * HOUR, keep: 21 * DAY, get: async (_, signal) => ninoFrom(await fetchText(NINO, { timeoutMs: 20_000, signal })) },
  worldheat: { every: 20 * HOUR, keep: 21 * DAY, get: async (_, signal) => worldHeatFrom(await fetchJson(WORLD, { timeoutMs: 30_000, signal })) },
  usdebt: { every: 20 * HOUR, keep: 21 * DAY, get: async (_, signal) => usDebtFrom(await fetchJson(DEBT, { timeoutMs: 20_000, signal })) },
  longviews: { every: 7 * DAY, keep: 90 * DAY, get: fetchLongViews },
}

/** HDX answers a bot check with `202` and an empty body, which `fetchOk` takes for an answer. @param {string} url @param {AbortSignal} signal */
async function csvOrThrow(url, signal) {
  const res = await fetchOk(url, { timeoutMs: 30_000, signal })
  if (res.status !== 200) throw new Error(`HTTP ${res.status}, no file`)
  return res.text()
}

// ── At the dateline ────────────────────────────────────────────────────────

const compact = (/** @type {number} */ ms) => isoOf(ms).replace(/-/g, '')

/** @param {'heat' | 'cold' | 'rain'} kind @param {number} lat @param {number} lng @param {number} now */
export async function fetchWeather(kind, lat, lng, now) {
  const { parameter } = WEATHER[kind]
  const url = new URL('https://power.larc.nasa.gov/api/temporal/daily/point')
  url.searchParams.set('parameters', parameter)
  url.searchParams.set('community', 'RE')
  url.searchParams.set('longitude', String(lng))
  url.searchParams.set('latitude', String(lat))
  url.searchParams.set('start', compact(now - (NORMAL_YEARS * 366 + WEATHER_DAYS + 10) * DAY))
  url.searchParams.set('end', compact(now))
  url.searchParams.set('format', 'JSON')
  const json = await fetchJson(url, { timeoutMs: 25_000 })
  return weatherFrom(json, parameter)
}

/** The days it holds; `-999` is a day not in yet. @param {any} json @param {string} parameter */
export const weatherFrom = (json, parameter) =>
  Object.entries(json?.properties?.parameter?.[parameter] ?? {})
    .filter(([, v]) => typeof v === 'number' && v > -900)
    .map(([d, v]) => /** @type {[string, number]} */ ([`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`, /** @type {number} */ (v)]))

/** @param {number} lat @param {number} lng @returns {Promise<[string, number][]>} */
export async function fetchQuakes(lat, lng) {
  const url = new URL('https://earthquake.usgs.gov/fdsnws/event/1/query')
  for (const [k, v] of Object.entries({ format: 'geojson', latitude: lat, longitude: lng, maxradiuskm: 300, minmagnitude: 5, starttime: '1976-01-01', limit: 5000 })) {
    url.searchParams.set(k, String(v))
  }
  const json = await fetchJson(url, { timeoutMs: 25_000 })
  return (json?.features ?? []).map((/** @type {any} */ f) => [isoOf(f.properties.time), Number(f.properties.mag)])
}
