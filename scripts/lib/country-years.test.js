import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadShared } from '../build/shared-ts.js'

const [{ COUNTRY_DATA }, { METRICS, getMetricValue, getRanking, metricYear, metricYears }, { OTHER_YEARS, USUAL_YEAR }] =
  await Promise.all([
    loadShared('countries/country-data.ts'),
    loadShared('countries/country-ranking.ts'),
    loadShared('countries/country-years.ts'),
  ])
const names = Object.keys(COUNTRY_DATA)
const NOW = new Date().getUTCFullYear()

test('every figure on a country page has a year, but its area and what was set by hand', () => {
  const byHand = new Set(['Antarctica', 'Falkland Is.', 'N. Cyprus', 'Somaliland', 'W. Sahara', 'Taiwan'])
  for (const metric of Object.keys(METRICS)) {
    if (metric === 'area') continue
    for (const name of names) {
      if (getMetricValue(name, COUNTRY_DATA[name], metric) == null) continue
      const year = metricYear(name, metric)
      if (year == null) assert.ok(byHand.has(name), `${name} ${metric} has no year`)
      // Palestine's democracy score was of 1948, and printed as today's.
      else assert.ok(year >= 2000 && year <= NOW, `${name} ${metric} is of ${year}`)
    }
  }
})

test('a density has the year of the people in it', () => {
  for (const name of names) assert.equal(metricYear(name, 'populationDensity'), metricYear(name, 'population'), name)
})

test('the years are for figures that exist', () => {
  for (const [name, years] of Object.entries(OTHER_YEARS)) {
    for (const metric of Object.keys(years)) {
      assert.ok(getMetricValue(name, COUNTRY_DATA[name], metric) != null, `${name} ${metric}`)
      assert.notEqual(years[metric], USUAL_YEAR[metric], `${name} ${metric} says the usual year again`)
    }
  }
})

test('a table of one year says it once, and one of several its first and last', () => {
  assert.match(metricYears('pressFreedomScore'), /^\d{4}$/)
  assert.match(metricYears('literacyPct'), /^\d{4}–\d{4}$/)
  assert.equal(metricYears('area'), '')
})

test('a press score is on the scale where the freest country leads', () => {
  const table = getRanking('pressFreedomScore')
  assert.ok(table[0].numeric > 80 && table.at(-1).numeric < 25, `${table[0].name} ${table[0].value}`)
  assert.ok(table.findIndex((e) => e.name === 'Norway') < 5)
  assert.ok(table.findIndex((e) => e.name === 'Eritrea') > table.length - 10)
})
