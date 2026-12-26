#!/usr/bin/env node
// The country tables' figures, from their sources, each with the year it is of.
//
// Rewrites three committed files, and is run by hand about twice a year:
//   shared/countries/country-data.ts       the figures only: names, capitals,
//                                          languages and currencies are edited
//                                          by hand and are left as they are
//   shared/countries/country-augmented.ts  whole
//   shared/countries/country-years.ts      whole
//
// Sources: the World Bank, Our World in Data (V-Dem, Transparency
// International, UNDP, UNHCR), Reporters Without Borders, and the IMF for
// Taiwan, which the World Bank has no row for. All or nothing: a source that
// fails, or that has lost a tenth of its countries, stops the run before
// anything is written.
//
// Run: node scripts/fetch-country-figures.js [--dry]

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { COUNTRY_AUGMENTED } from '../shared/countries/country-augmented.ts'
import { COUNTRY_DATA } from '../shared/countries/country-data.ts'
import { codeFromTopojsonName } from '../shared/countries/iso.ts'
import { loadShared } from './build/shared-ts.js'
import { ALPHA3_TO_ALPHA2 } from './lib/country-codes.js'
import { csvObjects } from './lib/csv.js'
import { fetchJson, fetchOk, fetchText } from './lib/http.js'
import { writeText } from './lib/json-file.js'
import { ROOT } from './lib/paths.js'

const { parseStat } = await loadShared('countries/country-ranking.ts')

const DRY = process.argv.includes('--dry')
const DIR = join(ROOT, 'shared', 'countries')
const GET = { timeoutMs: 60_000, headers: { 'user-agent': 'Mozilla/5.0 (compatible; data-refresh)' } }

/**
 * A figure older than this is not taken up: it would be ranked against figures
 * of this decade. One the tables already show stays, with its year, and not
 * from the last century: Palestine's democracy score was of 1948.
 */
const OLDEST = new Date().getUTCFullYear() - 11
const OLDEST_KEPT = 2000

/** @typedef {{ value: number, year: number }} Figure */
/** @typedef {Map<string, Figure>} ByCode by ISO 3166-1 alpha-2 */

// ---- How a figure is written. `parseStat` reads the leading number back. ----

const pct = (digits) => (n) => `${n.toFixed(digits)}%`
/** `44M`, `2.4M`, `601K`: a decimal under ten, where a whole number is too coarse to rank by. */
const compact = (n) => {
  for (const [size, suffix] of /** @type {Array<[number, string]>} */ ([[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']])) {
    // Half a unit of the smaller size rounds up into this one: 999,700 is 1.0M.
    if (n >= size * 0.9995) return `${(n / size).toFixed(suffix === 'T' || n < size * 9.95 ? 1 : 0)}${suffix}`
  }
  return `${Math.round(n)}`
}
const usd = (n) => `$${compact(n)}`
const whole = (n) => Math.round(n).toLocaleString('en-US')
const density = (n) => `${n >= 100 ? whole(n) : n.toFixed(1)} /km²`

/** `country-data.ts`'s fields. @type {Record<string, { id: string, write: (n: number) => string }>} */
const BASE = {
  population: { id: 'SP.POP.TOTL', write: compact },
  gdp: { id: 'NY.GDP.MKTP.CD', write: usd },
  gdpPerCapita: { id: 'NY.GDP.PCAP.CD', write: (n) => `$${whole(n)}` },
  military: { id: 'MS.MIL.XPND.CD', write: usd },
  militaryPctGdp: { id: 'MS.MIL.XPND.GD.ZS', write: pct(1) },
  lifeExpectancy: { id: 'SP.DYN.LE00.IN', write: (n) => `${n.toFixed(1)} yr` },
  internetPct: { id: 'IT.NET.USER.ZS', write: pct(0) },
}

/** `country-augmented.ts`'s, in the order they are written. */
const AUGMENTED = {
  co2PerCapita: { id: 'EN.GHG.CO2.PC.CE.AR5', write: (n) => `${n.toFixed(n < 1 ? 2 : 1)} t`, doc: 'CO₂ emissions per capita (tonnes CO₂e/year, excl. LULUCF).' },
  urbanPct: { id: 'SP.URB.TOTL.IN.ZS', write: pct(0), doc: 'Urban population share (%).' },
  fertilityRate: { id: 'SP.DYN.TFRT.IN', write: (n) => n.toFixed(1), doc: 'Fertility rate (births per woman).' },
  migrantPct: { id: 'SM.POP.TOTL.ZS', write: (n) => `${n.toFixed(n < 10 ? 1 : 0)}%`, doc: 'International migrant stock (%).' },
  remittancePctGdp: { id: 'BX.TRF.PWKR.DT.GD.ZS', write: (n) => `${n.toFixed(n < 10 ? 1 : 0)}%`, doc: 'Personal remittances received, % of GDP.' },
  rdPctGdp: { id: 'GB.XPD.RSDV.GD.ZS', write: pct(1), doc: 'R&D expenditure, % of GDP.' },
  researchersPerMillion: { id: 'SP.POP.SCIE.RD.P6', write: whole, doc: 'Researchers in R&D, per million people.' },
  scientificArticles: { id: 'IP.JRN.ARTC.SC', write: compact, doc: 'Scientific and technical journal articles (annual count).' },
  highTechExportsPct: { id: 'TX.VAL.TECH.MF.ZS', write: pct(0), doc: 'High-technology exports, % of manufactured exports.' },
  giniIndex: { id: 'SI.POV.GINI', write: (n) => n.toFixed(1), doc: 'Gini index of income inequality (0–100).' },
  youthUnemploymentPct: { id: 'SL.UEM.1524.ZS', write: pct(0), doc: 'Youth unemployment, ages 15–24 (%).' },
  literacyPct: { id: 'SE.ADT.LITR.ZS', write: pct(0), doc: 'Adult literacy rate (%).' },
  democracyIndex: { owid: 'liberal-democracy-index', write: (n) => n.toFixed(2), doc: 'V-Dem Liberal Democracy Index (0–1, higher = more democratic).' },
  corruptionCpi: { owid: 'corruption-perceptions-index', write: whole, doc: 'Transparency International CPI (0–100, higher = cleaner).' },
  pressFreedomScore: { rsf: true, write: (n) => n.toFixed(1), doc: 'RSF Press Freedom score (0–100, higher = freer: the scale RSF has used since 2022).' },
  hdi: { owid: 'human-development-index', write: (n) => n.toFixed(3), doc: 'UNDP Human Development Index (0–1).' },
  refugeesHosted: { owid: 'refugee-population-by-country-or-territory-of-asylum', write: compact, doc: 'Refugees hosted (UNHCR, country of asylum).' },
  refugeesProduced: { owid: 'refugee-population-by-country-or-territory-of-origin', write: compact, doc: 'Refugees produced (UNHCR, country of origin).' },
}

/**
 * Palestine's life expectancy is the last one from before the war on Gaza, by
 * the site's own decision (2026-03-23): what a life there is, not what was
 * done to it. Its year is printed beside it.
 */
const HELD = { PS: { lifeExpectancy: 2022 } }

// ---- Sources ----

/** @returns {Promise<ByCode>} each country's latest */
async function worldBank(id) {
  const json = await fetchJson(`https://api.worldbank.org/v2/country/all/indicator/${id}?format=json&mrnev=1&per_page=1000`, GET)
  if (!Array.isArray(json?.[1])) throw new Error(`World Bank ${id}: not the shape it was`)
  const out = new Map()
  for (const r of json[1]) {
    const code = ALPHA3_TO_ALPHA2[r.countryiso3code]
    if (code && Number.isFinite(r.value)) out.set(code, { value: r.value, year: Number(r.date) })
  }
  return out
}

/** @returns {Promise<ByCode>} */
async function owid(slug) {
  const text = await fetchText(`https://ourworldindata.org/grapher/${slug}.csv?csvType=full&useColumnShortNames=true`, GET)
  const rows = csvObjects(text, ['code', 'year'])
  const column = Object.keys(rows[0] ?? {}).find((k) => !['entity', 'code', 'year', 'owid_region'].includes(k))
  if (!column) throw new Error(`Our World in Data ${slug}: no figures`)
  const out = new Map()
  for (const r of rows) {
    const code = r.code === 'OWID_KOS' ? 'XK' : ALPHA3_TO_ALPHA2[r.code]
    if (!code || r[column] === '') continue
    const figure = { value: Number(r[column]), year: Number(r.year) }
    if (Number.isFinite(figure.value) && figure.year > (out.get(code)?.year ?? 0)) out.set(code, figure)
  }
  return out
}

/**
 * RSF's own table: Our World in Data's ends in 2021, on a scale that ran the
 * other way. Semicolons, decimal commas, and Latin-1 in columns not read here.
 *
 * @returns {Promise<ByCode>}
 */
async function rsf() {
  const thisYear = new Date().getUTCFullYear()
  for (const year of [thisYear, thisYear - 1]) {
    const res = await fetchOk(`https://rsf.org/sites/default/files/import_classement/${year}.csv`, GET).catch(() => null)
    if (!res) continue
    const [head, ...lines] = (await res.text()).replace(/^\uFEFF/, '').split(/\r?\n/)
    const columns = head.split(';')
    const iso = columns.indexOf('ISO')
    const score = columns.findIndex((c) => c === `Score ${year}` || c === 'Score')
    if (iso < 0 || score < 0) throw new Error(`RSF ${year}: columns ${columns.slice(0, 4)}`)
    const out = new Map()
    for (const line of lines) {
      const cells = line.split(';')
      const code = ALPHA3_TO_ALPHA2[cells[iso]]
      const value = Number(cells[score]?.replace(',', '.'))
      if (code && cells[score] && Number.isFinite(value)) out.set(code, { value, year })
    }
    // Norway leads it on this scale. If it does not, the scale has turned again.
    if ((out.get('NO')?.value ?? 0) < 80) throw new Error('RSF: a high score no longer means a free press')
    return out
  }
  throw new Error('RSF: no table for this year or the last')
}

/** Taiwan, and the lives of two places the World Bank has no row for. */
async function patches() {
  const [people, gdp, perHead, lives, share] = await Promise.all([
    ...['LP', 'NGDPD', 'NGDPDPC'].map((id) => fetchJson(`https://www.imf.org/external/datamapper/api/v1/${id}/TWN`, GET)),
    owid('life-expectancy'),
    owid('military-spending-as-a-share-of-gdp-sipri'),
  ])
  const year = new Date().getUTCFullYear() - 1
  const imf = (json, id, unit) => {
    const value = json?.values?.[id]?.TWN?.[year]
    if (!Number.isFinite(value)) throw new Error(`IMF ${id}: no ${year} for Taiwan`)
    return { value: value * unit, year }
  }
  const output = imf(gdp, 'NGDPD', 1e9)
  const defence = share.get('TW')
  return {
    TW: {
      population: imf(people, 'LP', 1e6),
      gdp: output,
      gdpPerCapita: imf(perHead, 'NGDPDPC', 1),
      militaryPctGdp: defence,
      // SIPRI's share of the IMF's GDP: its own dollars are at another year's prices.
      ...(defence?.year === year ? { military: { value: (output.value * defence.value) / 100, year } } : {}),
      lifeExpectancy: lives.get('TW'),
    },
    EH: { lifeExpectancy: lives.get('EH') },
    FK: { lifeExpectancy: lives.get('FK') },
  }
}

async function held() {
  /** @type {Record<string, Record<string, Figure>>} */
  const out = {}
  for (const [code, metrics] of Object.entries(HELD)) {
    for (const [metric, year] of Object.entries(metrics)) {
      const json = await fetchJson(`https://api.worldbank.org/v2/country/${code}/indicator/${BASE[metric].id}?format=json&date=${year}`, GET)
      const value = json?.[1]?.[0]?.value
      if (!Number.isFinite(value)) throw new Error(`${code} ${metric}: no figure for ${year}`)
      out[code] = { ...out[code], [metric]: { value, year } }
    }
  }
  return out
}

// ---- Fetch ----

const SPECS = { ...BASE, ...AUGMENTED }
const keys = Object.keys(SPECS)
const [tables, patched, kept] = await Promise.all([
  Promise.all(keys.map((k) => (SPECS[k].id ? worldBank(SPECS[k].id) : SPECS[k].owid ? owid(SPECS[k].owid) : rsf()))),
  patches(),
  held(),
])
const table = Object.fromEntries(keys.map((k, i) => [k, tables[i]]))

/** The Falklands are in no table of ours by code. */
const codeOf = (name) => codeFromTopojsonName(name) ?? (name === 'Falkland Is.' ? 'FK' : undefined)

/** What the tables say now, before this run. */
const shown = (name, metric) => (metric in BASE ? COUNTRY_DATA[name][metric] : COUNTRY_AUGMENTED[name]?.[metric]) ?? null

/** @type {Record<string, Record<string, { text: string, year: number | null }>>} */
const next = {}
const report = { gone: [], taken: 0, before: 0, after: 0 }
for (const name of Object.keys(COUNTRY_DATA)) {
  const code = codeOf(name)
  next[name] = {}
  for (const metric of keys) {
    const now = shown(name, metric)
    if (now != null) report.before++
    const figure = kept[code]?.[metric] ?? patched[code]?.[metric] ?? table[metric].get(code)
    if (figure && figure.year >= (now != null ? OLDEST_KEPT : OLDEST)) {
      next[name][metric] = { text: SPECS[metric].write(figure.value), year: figure.year }
      report.after++
      if (now !== next[name][metric].text) report.taken++
    } else if (now != null && (!code || code === 'TW' || code === 'EH' || code === 'FK')) {
      // Set by hand, for places no source here covers. Of no known year.
      next[name][metric] = { text: now, year: null }
      report.after++
    } else if (now != null) {
      report.gone.push(`${name} ${metric} ${now}${figure ? ` (${figure.year})` : ''}`)
    }
  }
  // Arithmetic on two of the figures, and of the same year as the people in it.
  const people = patched[code]?.population ?? table.population.get(code) ?? { value: parseStat(COUNTRY_DATA[name].population), year: null }
  const area = parseStat(COUNTRY_DATA[name].area)
  if (people.value && area) next[name].populationDensity = { text: density(people.value / area), year: people.year }
}

for (const metric of keys) {
  const count = (/** @type {(n: string) => unknown} */ has) => Object.keys(COUNTRY_DATA).filter(has).length
  const before = count((n) => shown(n, metric) != null)
  const after = count((n) => next[n][metric])
  if (after < before * 0.9) throw new Error(`${metric}: ${after} countries, and the table has ${before}`)
}

// ---- Write ----

const q = (s) => (s.includes("'") && !s.includes('"') ? `"${s}"` : `'${s.replace(/'/g, "\\'")}'`)
const nameKey = (name) => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : q(name))

let base = readFileSync(join(DIR, 'country-data.ts'), 'utf8')
for (const [name, figures] of Object.entries(next)) {
  const start = base.indexOf(`\n  ${nameKey(name)}: {\n`)
  const end = base.indexOf('\n  },', start)
  if (start < 0 || end < 0) throw new Error(`country-data.ts: no block for ${name}`)
  let block = base.slice(start, end)
  for (const metric of Object.keys(BASE)) {
    const line = new RegExp(`(\\n    ${metric}: )(?:null|'[^']*'),`)
    if (!line.test(block)) throw new Error(`country-data.ts: ${name} has no ${metric}`)
    block = block.replace(line, (_, head) => `${head}${figures[metric] ? q(figures[metric].text) : 'null'},`)
  }
  base = base.slice(0, start) + block + base.slice(end)
}

const written = ['populationDensity', ...Object.keys(AUGMENTED)]
const augmented = `// Written by scripts/fetch-country-figures.js. Do not edit by hand.
// Sources: World Bank, Our World in Data (V-Dem, Transparency International,
// UNDP, UNHCR), RSF. The year of each figure is in country-years.ts.

export interface CountryAugmented {
  /** Derived from population / area — "344 /km²". */
  populationDensity?: string;
${Object.entries(AUGMENTED).map(([k, s]) => `  /** ${s.doc} */\n  ${k}?: string;`).join('\n')}
}

export const COUNTRY_AUGMENTED: Record<string, CountryAugmented> = {
${Object.entries(next)
  .map(([name, f]) => [name, written.filter((k) => f[k]).map((k) => `    ${k}: ${q(f[k].text)},`)])
  .filter(([, lines]) => lines.length)
  .map(([name, lines]) => `  ${nameKey(String(name))}: {\n${/** @type {string[]} */ (lines).join('\n')}\n  },`)
  .join('\n')}
};
`

/** The year most countries' figure is of, and then only who differs. */
const usual = {}
const differs = {}
for (const metric of [...Object.keys(BASE), ...written]) {
  const tally = new Map()
  for (const f of Object.values(next)) if (f[metric]?.year) tally.set(f[metric].year, (tally.get(f[metric].year) ?? 0) + 1)
  usual[metric] = [...tally].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0]
  for (const [name, f] of Object.entries(next)) {
    if (f[metric] && f[metric].year !== usual[metric]) differs[name] = { ...differs[name], [metric]: f[metric].year }
  }
}
const years = `// Written by scripts/fetch-country-figures.js. Do not edit by hand.
//
// The year each country's figure is of. Most of a table is of one year, so that
// is said once, and by country only where it is another. \`null\`: set by hand,
// of no known year.

export const USUAL_YEAR: Record<string, number> = {
${Object.entries(usual).map(([k, y]) => `  ${k}: ${y},`).join('\n')}
};

export const OTHER_YEARS: Record<string, Record<string, number | null>> = {
${Object.entries(differs).map(([name, m]) => `  ${nameKey(name)}: { ${Object.entries(m).map(([k, y]) => `${k}: ${y}`).join(', ')} },`).join('\n')}
};
`

console.log(`${report.before} figures before, ${report.after} after; ${report.taken} new or changed`)
console.log(`left out, for their age or because the source withdrew them: ${report.gone.join('; ') || 'none'}`)
if (DRY) process.exit(0)
writeText(join(DIR, 'country-data.ts'), base)
writeText(join(DIR, 'country-augmented.ts'), augmented)
writeText(join(DIR, 'country-years.ts'), years)
