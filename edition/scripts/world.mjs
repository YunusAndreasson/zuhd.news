// The long view: annual World Bank series, a few times a year.
//
//   node scripts/world.mjs
//
// Not a cycle step. These figures change a handful of times a year, so the file
// it writes (src/data/world.json) is committed and every edition reads it.
import { writeFileSync } from 'node:fs'
import { COUNTRY_DATA } from '../../shared/countries/country-data.ts'
import { codeFromTopojsonName } from '../../shared/countries/iso.ts'

const FIRST = 1990
const LAST = new Date().getUTCFullYear()
const api = async (path) => {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch('https://api.worldbank.org/v2/' + path, { signal: AbortSignal.timeout(90_000) })
      const body = await res.json()
      if (!body[1]) throw Error(path + ': ' + JSON.stringify(body[0]).slice(0, 200))
      return body
    } catch (error) {
      if (attempt === 4) throw error
      await new Promise((r) => setTimeout(r, attempt * 2000))
    }
  }
}
const round = (v) => (v === null ? null : Number(v.toPrecision(4)))

const PER_COUNTRY = {
  population: 'SP.POP.TOTL',
  income: 'NY.GDP.PCAP.PP.KD',
  life: 'SP.DYN.LE00.IN',
  child: 'SH.DYN.MORT',
  births: 'SP.DYN.TFRT.IN',
}
const WORLD = {
  child: 'SH.DYN.MORT',
  poverty: 'SI.POV.DDAY',
  life: 'SP.DYN.LE00.IN',
  electricity: 'EG.ELC.ACCS.ZS',
  girls: 'SE.PRM.CMPT.FE.ZS',
  measles: 'SH.IMM.MEAS',
  water: 'SH.H2O.BASW.ZS',
  literacy: 'SE.ADT.LITR.ZS',
  mothers: 'SH.STA.MMRT',
  hunger: 'SN.ITK.DEFC.ZS',
  parliament: 'SG.GEN.PARL.ZS',
  births: 'SP.DYN.TFRT.IN',
  emissions: 'EN.GHG.ALL.MT.CE.AR5',
  forest: 'AG.LND.FRST.ZS',
  population: 'SP.POP.TOTL',
  income: 'NY.GDP.PCAP.PP.KD',
}

const known = new Set(Object.keys(COUNTRY_DATA).map(codeFromTopojsonName).filter(Boolean))
const years = Array.from({ length: LAST - FIRST + 1 }, (_, i) => FIRST + i)
const countries = {}
let updated = ''
for (const [key, code] of Object.entries(PER_COUNTRY)) {
  const [meta, rows] = await api(
    `country/all/indicator/${code}?format=json&per_page=20000&date=${FIRST}:${LAST}`,
  )
  if (meta.pages > 1) throw Error(code + ' did not fit in one page')
  updated = meta.lastupdated
  for (const row of rows) {
    const cc = row.country.id
    if (!known.has(cc) || row.value === null) continue
    countries[cc] ??= {}
    countries[cc][key] ??= years.map(() => null)
    countries[cc][key][Number(row.date) - FIRST] = round(row.value)
  }
  console.log(key, code)
}
const world = {}
for (const [key, code] of Object.entries(WORLD)) {
  const [, rows] = await api(`country/WLD/indicator/${code}?format=json&per_page=200`)
  world[key] = {
    code,
    values: rows
      .filter((r) => r.value !== null)
      .map((r) => [Number(r.date), round(r.value)])
      .sort((a, b) => a[0] - b[0]),
  }
  console.log('world', key, world[key].values.length)
}
writeFileSync(
  new URL('../src/data/world.json', import.meta.url),
  JSON.stringify({
    source: 'World Bank',
    license: 'CC BY 4.0',
    updated,
    first: FIRST,
    years: years.length,
    world,
    countries,
  }) + '\n',
)
console.log(Object.keys(countries).length, 'countries, updated', updated)
