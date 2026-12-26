// What stands out about a country (`shared/countries/country-standouts.ts`).

import test from 'node:test'
import assert from 'node:assert/strict'
import { bundleIsland, scratchDir } from './island-bundle.js'

const dir = scratchDir('country-standouts')
const load = async (path, out) => import(await bundleIsland(dir, path, out))
const { countryStandouts } = await load('shared/countries/country-standouts.ts', 'standouts.mjs')
const { COUNTRY_DATA } = await load('shared/countries/country-data.ts', 'data.mjs')
const { getRanking, METRICS } = await load('shared/countries/country-ranking.ts', 'ranking.mjs')
const { codeFromTopojsonName } = await load('shared/countries/iso.ts', 'iso.mjs')
const { USUAL_YEAR } = await load('shared/countries/country-years.ts', 'years.mjs')

const routed = Object.keys(COUNTRY_DATA).filter((n) => codeFromTopojsonName(n))
const of = (name) => Object.fromEntries(countryStandouts(name).map((s) => [s.key, s]))

test('nearly every country has five, each of another figure', () => {
  const short = routed.filter((n) => countryStandouts(n).length < 5)
  assert.ok(short.length <= 3, `fewer than five: ${short}`)
  for (const name of routed) {
    const keys = countryStandouts(name).map((s) => s.key)
    assert.equal(new Set(keys).size, keys.length, name)
    assert.ok(!keys.includes('population'), `${name}: its population is in the line under its name`)
  }
})

test('both ends of a table count', () => {
  // By pattern: the figures are refreshed, and a place in a table moves.
  assert.match(of('Chad').lifeExpectancy.note, /shortest of \d+$/)
  assert.match(of('Japan').lifeExpectancy.note, /longest of \d+$/)
  assert.match(of('South Korea').fertilityRate.note, /^(joint )?lowest of \d+$/)
})

test('so does the end of the table of countries at a similar income', () => {
  assert.match(of('Sweden').youthUnemploymentPct.note, /highest of \d+ at similar income$/)
})

test('a place in the world is the place the table gives it', () => {
  for (const name of routed) {
    for (const s of countryStandouts(name)) {
      const m = /^(joint )?(?:(\d+)\w\w )?([a-z ]+) of (\d+)$/.exec(s.note)
      if (!m) continue
      const table = getRanking(s.key)
      const own = table.find((e) => e.name === name).numeric
      const at = Number(m[2] ?? 1)
      assert.equal(Number(m[4]), table.length, `${name} ${s.key}`)
      const high = /highest|longest|largest|most$|most unequal|freest/.test(m[3])
      const beyond = table.filter((e) => (high ? e.numeric > own : e.numeric < own)).length
      assert.equal(beyond + 1, at, `${name} ${s.key}: ${s.note}`)
      assert.equal(table.filter((e) => e.numeric === own).length > 1, !!m[1], `${name} ${s.key}: joint`)
    }
  }
})

test('a figure ten years behind its table is not what a country opens on', () => {
  for (const name of routed) {
    for (const s of countryStandouts(name).filter((s) => s.note)) {
      if (s.year != null) assert.ok(USUAL_YEAR[s.key] - s.year < 10, `${name} ${s.key} is of ${s.year}`)
    }
  }
})

test('press freedom reads the right way round, now that a high score is a free press', () => {
  assert.equal(METRICS.pressFreedomScore.ascending, undefined)
  assert.match(of('Norway').pressFreedomScore.note, /^freest of \d+$/)
  assert.match(of('China').pressFreedomScore.note, /least free/)
})

test('figures that do not mean what they appear to are never picked', () => {
  const income = new Map(getRanking('gdpPerCapita').map((e) => [e.name, e.numeric]))
  for (const name of routed) {
    const s = of(name)
    if ((income.get(name) ?? 0) < 10_000) assert.doesNotMatch(s.youthUnemploymentPct?.note ?? '', /lowest/, name)
    if ((income.get(name) ?? 0) < 15_000) assert.doesNotMatch(s.giniIndex?.note ?? '', /equal(?<!unequal) /, name)
  }
  // UNHCR's counts leave out everyone registered with UNRWA.
  assert.equal(of('Palestine').refugeesProduced, undefined)
  for (const name of ['Palestine', 'Jordan', 'Lebanon', 'Syria']) assert.equal(of(name).refugeesHosted, undefined, name)
})
