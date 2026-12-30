import assert from 'node:assert/strict'
import test from 'node:test'
import { applyCaps, candidatesFor, parseChartDesk, restingRecords } from './chart-desk.js'
import { LONG_VIEWS, breachesRow, countriesNamed, cryptoTheftRow, deathsNearRow, deathsRow, exploitedRow, miningRow, outlookRow, settlerRow, displacedRow, ebolaRow, inflationRow, longViewRow, placeKindsFor, quakeRow, recordOffer, recordsFor, rowById, standsOut, weatherRow } from './records.js'
import { armsExportsFrom, breachesFrom, cryptoTheftFrom, exploitedFrom, miningFrom, outlookFrom, volcanoesFrom, westBankFrom, deathsInRelease, displacedFrom, ebolaFrom, inflationFrom, longViewFrom, ninoFrom, releasesTo, weatherFrom, worldHeatFrom } from './record-sources.js'

const NOW = Date.parse('2026-12-29T22:00:00Z')
const months = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']
const deaths = { months, byCountry: { SD: [900, 500, 480, 450, 460, 470, 440, 700], AF: [1, 0, 2, 3, 1, 0, 4, 2], IL: [90, 90, 90, 90, 90, 90, 90, 90] } }

test('a war’s row says the month, the count and how it stands', () => {
  const r = deathsRow(deaths, 'SD')
  assert.equal(r?.id, 'rec:deaths-sd')
  assert.equal(r?.reading, '700 in Nov')
  assert.equal(r?.note, 'the most since Apr 2026')
  assert.equal(r?.asOf, '2026-11-30')
  assert.equal(r?.tone, 'plain')
})

test('no war, no row; and Gaza is never drawn as Israel’s count', () => {
  assert.equal(deathsRow(deaths, 'AF'), null)
  assert.equal(deathsRow(deaths, 'IL'), null)
  assert.equal(deathsRow(deaths, 'FR'), null)
})

test('a record level needs three readings beaten, and names the one it did not beat', () => {
  assert.equal(standsOut([9, 1, 2, 5], ['a', 'b', 'c', 'd']), '')
  assert.equal(standsOut([9, 1, 2, 3, 5], ['a', 'b', 'c', 'd', 'e']), 'the most since a')
  assert.equal(standsOut([4, 3, 5, 2], ['a', 'b', 'c', 'd']), 'the fewest in 4 months')
})

test('displacement leaves out a country people only emigrate from', () => {
  /** @returns {any} */
  const years = (/** @type {number} */ abroad, /** @type {number} */ inside) => ({ years: { XX: [2021, 2022, 2023, 2024, 2025].map((y) => [y, abroad, inside]) } })
  assert.equal(displacedRow(years(300_000, 0), 'XX'), null)
  assert.match(displacedRow(years(900_000, 0), 'XX')?.fact ?? '', /900,000 abroad/)
  assert.doesNotMatch(displacedRow(years(900_000, 0), 'XX')?.fact ?? '', /inside/)
})

test('inflation that stopped being published is not today’s', () => {
  /** @returns {any} */
  const at = (/** @type {string} */ last) => ({ months: { PK: ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', last].map((m, i) => [m, 5 + i]) } })
  assert.ok(inflationRow(at('2026-11'), 'PK', NOW))
  assert.equal(inflationRow(at('2026-06'), 'PK', NOW), null)
  /** @type {any} */
  const falling = { months: { XX: ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].map((m) => [m, -0.8]) } }
  assert.match(inflationRow(falling, 'XX', NOW)?.fact ?? '', /fell 0\.8%/)
})

test('a yearly line is not drawn when it says nothing or is years old', () => {
  /** @returns {any} */
  const list = (/** @type {number} */ from, /** @type {(i: number) => number} */ v) => ({ XX: Array.from({ length: 10 }, (_, i) => [from + i, v(i)]) })
  assert.ok(longViewRow('coal', list(2016, (i) => 50 - i), 'XX', NOW))
  assert.equal(longViewRow('coal', list(2010, (i) => 50 - i), 'XX', NOW), null)
  assert.equal(longViewRow('warheads', list(2016, () => 0), 'XX', NOW), null)
  assert.equal(longViewRow('electricity', list(2016, (i) => 91 + i), 'XX', NOW), null)
})

/** Eleven years of days, `usual` everywhere and `now` in the last `n`. */
const days = (usual, now, n) => {
  const end = Date.parse('2026-12-26')
  const total = 11 * 366
  return Array.from({ length: total }, (_, i) => /** @type {[string, number]} */ ([new Date(end - (total - 1 - i) * 86400000).toISOString().slice(0, 10), i >= total - n ? now : usual]))
}

test('weather is drawn only where it shows the event', () => {
  const at = { place: 'Porto Belo', lat: -27, lng: -48 }
  const hot = weatherRow('heat', at, days(26, 34, 7))
  assert.equal(hot?.id, 'rec:heat-porto-belo')
  assert.equal(hot?.reading, '34 °C')
  assert.equal(hot?.note, '26 °C is usual')
  assert.equal(weatherRow('heat', at, days(26, 27, 7)), null, 'an ordinary week')
  assert.equal(weatherRow('rain', at, days(2, 12, 60))?.note, '120 mm is usual')
  assert.equal(weatherRow('rain', at, days(2, 2, 60)), null)
  assert.equal(weatherRow('heat', at, days(26, 34, 7).slice(-90)), null, 'no years to be usual')
})

test('a story takes weather once, by the event’s own name', () => {
  assert.deepEqual(placeKindsFor('Landslides after a heatwave'), ['heat'])
  assert.deepEqual(placeKindsFor('A 6.1 earthquake shook the town'), ['quakes'])
  assert.deepEqual(placeKindsFor('A storm of criticism, a freeze on hiring'), [])
})

test('quakes need this year’s on the line', () => {
  const at = { place: 'Lata', lat: -10, lng: 165 }
  const list = [2019, 2020, 2021, 2022, 2026].map((y) => /** @type {[string, number]} */ ([`${y}-05-01`, 5.5]))
  assert.equal(quakeRow(at, list, NOW)?.values.length, 5)
  assert.equal(quakeRow(at, list.slice(0, 4), NOW), null)
})

const base = { deaths, ebola: { cases: Array.from({ length: 60 }, (_, i) => [new Date(Date.parse('2026-10-27') + i * 86400000).toISOString().slice(0, 10), 100 + i * 10]), deaths: [['2026-12-25', 300]] } }

test('a toll alone is no war: a crush, a flood, a crash', () => {
  const story = (text) => recordsFor({ text, countries: ['SD'] }, base, NOW).map((r) => r.id)
  assert.deepEqual(story('Crash kills 41 as death toll climbs'), [])
  assert.deepEqual(story('Drone attack kills nine in a market'), ['rec:deaths-sd'])
  assert.deepEqual(story('Ebola kills beyond clinics'), ['rec:ebola-cd'])
})

test('the writer is offered its own country’s records alone, with the sentence', () => {
  const rows = recordOffer({ text: 'Drones hit a school', countries: ['FR', 'SD'] }, base, NOW)
  assert.deepEqual(rows, [])
  const [row] = recordOffer({ text: 'Drones hit a school', countries: ['SD'] }, base, NOW)
  assert.equal(row.kind, 'record')
  assert.match(row.fact, /700 people killed .* in Sudan in Nov 2026/)
})

test('a headline’s countries, in its order, and the longer name first', () => {
  assert.deepEqual(countriesNamed({ title: 'South Sudan army helicopter explodes', angle: 'Sudan denies it' }), ['SS', 'SD'])
  assert.deepEqual(countriesNamed({ title: 'Saudi strike on Yemen', angle: 'Saudi Arabia says' }), ['YE', 'SA'])
  assert.deepEqual(countriesNamed({ title: 'Nigerian comic wins' }), [])
})

test('an id is rebuilt from the held data, and a place’s is not', () => {
  assert.equal(rowById('rec:deaths-sd', base, NOW)?.id, 'rec:deaths-sd')
  assert.equal(rowById('rec:ebola-cd', base, NOW)?.id, 'rec:ebola-cd')
  assert.equal(rowById('rec:rain-esmeraldas', base, NOW), null)
  assert.equal(rowById('brent', base, NOW), null)
})

test('every long view has a label short enough for a card, and one sentence of its own', () => {
  for (const [key, d] of Object.entries(LONG_VIEWS)) {
    assert.match(key, /^[a-z]+$/)
    assert.ok(d.label.length <= 32, d.label)
    assert.match(d.standing, /\.$/)
  }
})

test('the dead near a town are those within fifty kilometres of it', () => {
  const year = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`)
  /** @type {[number, number, number, number][]} */
  const points = year.flatMap((_, m) => /** @type {[number, number, number, number][]} */ ([[m, 13.6, 44, 10], [m, 15.4, 44.2, 500]]))
  const data = { months: year, points }
  const taiz = { place: 'Taiz', lat: 13.58, lng: 44.02 }
  const r = deathsNearRow(data, taiz, 'YE')
  assert.equal(r?.id, 'rec:deaths-ye-taiz')
  assert.equal(r?.reading, '120 in a year')
  assert.equal(deathsNearRow(data, { place: 'Aden', lat: 12.4, lng: 45.2 }, 'YE'), null)
  // A country's middle is no place, a region's word is not its name, and Gaza has its own count.
  assert.equal(deathsNearRow(data, { ...taiz, place: 'Yemen' }, 'YE'), null)
  assert.equal(deathsNearRow(data, { ...taiz, place: 'Taiz Region' }, 'YE')?.id, 'rec:deaths-ye-taiz')
  assert.equal(deathsNearRow(data, taiz, 'PS'), null)
  // The town's stands in for its country's, which is offered where the town has none.
  const war = { ...data, byCountry: { YE: year.map(() => 510) } }
  const ids = (/** @type {typeof taiz} */ at) => recordsFor({ text: 'Drone Strike Kills Nine', countries: ['YE'], at }, { deaths: war }, NOW).map((x) => x.id)
  assert.deepEqual(ids(taiz), ['rec:deaths-ye-taiz'])
  assert.deepEqual(ids({ place: 'Aden', lat: 12.4, lng: 45.2 }), ['rec:deaths-ye'])
  // The country's line is rebuilt from its id; a town's is not mistaken for one.
  assert.equal(rowById('rec:deaths-ye-taiz', { deaths: data }, NOW), null)
})

test('settler attacks are counted by the month, and the month still running is left out', () => {
  /** @type {[string, number][]} */
  const days = Array.from({ length: 12 }, (_, i) => [`2026-${String(i + 1).padStart(2, '0')}-${i === 11 ? '29' : '28'}`, (i + 1) * 100])
  days.splice(-1, 0, ['2026-11-30', 1150])
  const r = settlerRow({ days })
  assert.equal(r?.asOf, '2026-11-30')
  assert.equal(r?.values.at(-1), 150)
})

test('a forecast is never drawn as a year that has been', () => {
  /** @type {[number, number][]} */
  const list = Array.from({ length: 20 }, (_, i) => [2012 + i, i])
  assert.equal(outlookRow('growth', { years: { XX: list } }, 'XX', NOW)?.periods.at(-1), '2026')
  assert.equal(outlookRow('debt', { years: { US: list } }, 'US', NOW), null)
})

test('a maker has its own line of flaws only when the title names it and it has enough', () => {
  /** @type {[string, string][]} */
  const flaws = [2022, 2023, 2024, 2025, 2026].flatMap((y) => Array.from({ length: 4 }, (_, i) => /** @type {[string, string]} */ ([`${y}-0${i + 1}-01`, i < 3 ? 'Citrix' : 'Nu'])))
  assert.equal(exploitedRow({ flaws }, 'Citrix Breach Exposes Keys', NOW)?.id, 'rec:exploited-citrix-flaws')
  assert.equal(exploitedRow({ flaws }, 'Nu Flaw Found', NOW)?.id, 'rec:exploited-flaws')
  assert.equal(exploitedRow({ flaws }, 'Nu Flaw Found', NOW)?.values.at(-1), 4)
})

test('thefts and breaches are summed by year, and mining is set against its peak', () => {
  /** @type {[string, number][]} */
  const days = [2020, 2021, 2022, 2023, 2024, 2025, 2026].map((y) => [`${y}-05-01`, 2e9])
  assert.equal(cryptoTheftRow({ days }, NOW)?.reading, '$2 billion in 2026')
  assert.match(cryptoTheftRow({ days }, NOW)?.fact ?? '', /so far/)
  assert.equal(breachesRow({ days }, NOW)?.reading, '1 in 2026')
  /** @type {[string, number][]} */
  const steps = Array.from({ length: 30 }, (_, i) => [`2026-${String(1 + Math.floor(i / 3)).padStart(2, '0')}-${10 + (i % 3)}`, i === 20 ? 200e12 : 100e12])
  assert.match(miningRow({ steps })?.note ?? '', /^50% below Jul 2026/)
})

test('a story is offered what its title names before what its text mentions', () => {
  const years = /** @type {[number, number][]} */ (Array.from({ length: 10 }, (_, i) => [2016 + i, 10 + i]))
  const longviews = { coal: { US: years }, solar: { US: years }, remittances: { US: years } }
  const ids = recordsFor({ text: 'Trump Taxes Remittances\nCoal and solar power are not touched.', countries: ['US'] }, { longviews }, NOW).map((r) => r.id)
  assert.deepEqual(ids, ['rec:remittances-us', 'rec:coal-us', 'rec:solar-us'])
  assert.deepEqual(recordsFor({ text: 'Wallets Checked\nA hacker opened the ID wallet.', countries: [] }, { cryptotheft: { days: [2019, 2020, 2021, 2022, 2026].map((y) => [`${y}-01-01`, 1e9]) } }, NOW), [])
})

// ── The desk ───────────────────────────────────────────────────────────────

const rec = deathsRow(deaths, 'SD')

test('the desk is offered a story’s records, and takes one only as what it measures or is', () => {
  const article = { slug: 'a', title: 'Drones hit a school', body: 'x', meta: { category: 'politics' } }
  const own = candidatesFor(article, { storyRecords: { a: [rec] }, now: NOW })
  assert.deepEqual(own.map((c) => [c.id, c.kind]), [['rec:deaths-sd', 'record']])
  const read = (role) => parseChartDesk({ a: { chart: 'rec:deaths-sd', role } }, new Map([['a', own]]), []).get('a')?.chart
  assert.equal(read('measures'), 'rec:deaths-sd')
  assert.equal(read('subject'), 'rec:deaths-sd')
  assert.equal(read('cause'), null)
})

test('a record rests three days, but not under the story that is its number', () => {
  const rested = restingRecords([{ chart: 'rec:deaths-sd', at: NOW - 50 * 3600_000 }, { chart: 'rec:ebola-cd', at: NOW - 80 * 3600_000 }], NOW)
  assert.deepEqual([...rested], ['rec:deaths-sd'])
  const run = (role) => applyCaps(['a'], new Map([['a', { chart: 'rec:deaths-sd', role }]]), {}, rested).kept.get('a')?.chart
  assert.equal(run('measures'), null)
  assert.equal(run('subject'), 'rec:deaths-sd')
})

// ── The sources ────────────────────────────────────────────────────────────

test('UCDP: a release counts its own month, by where it happened', () => {
  const csv = 'id,date_start,country,best,where_prec,latitude,longitude\n1,2026-11-02,DR Congo (Zaire),7,1,1.561,30.25\n2,2026-10-30,DR Congo (Zaire),50,1,1.5,30.2\n3,2026-11-09,Yemen (North Yemen),3,4,15.5,48\n4,2026-11-09,Yemen (North Yemen),2,3,13.58,44.02\n'
  // The province's middle (4) counts for the country and for no town.
  assert.deepEqual(deathsInRelease(csv, '26.0.11'), { month: '2026-11', totals: { CD: 7, YE: 5 }, points: [[1.56, 30.25, 7], [13.58, 44.02, 2]] })
  assert.deepEqual(releasesTo('25.0.2'), ['25.0.1', '25.0.2'])
  assert.equal(releasesTo('26.0.1').length, 13)
})

test('UNHCR, IMF, HDX and Our World in Data, cut to what a row needs', () => {
  assert.deepEqual(displacedFrom({ items: [{ year: 2026, coo_iso: 'SDN', refugees: 10, asylum_seekers: '5', idps: 7, oip: '-' }] }).years, { SD: [[2026, 15, 7]] })
  assert.deepEqual(
    inflationFrom('<Series COUNTRY="PAK" X="1"> <Obs TIME_PERIOD="2026-M11" OBS_VALUE="9.7" D="O"/><Obs TIME_PERIOD="2026-M10" OBS_VALUE="NaN"/></Series>').months,
    { PK: [['2026-11', 9.7]] },
  )
  const csv = 'location_level,location_name,location_code,reference_date,measure,case_classification,value\n0,DRC,CD,2026-12-25,cases,confirmed,14001\n0,DRC,CD,2026-12-25,cases,suspected,9\n0,DRC,CD,2026-12-25,deaths,confirmed,7066\n'
  assert.deepEqual(ebolaFrom(csv), { cases: [['2026-12-25', 14001]], deaths: [['2026-12-25', 7066]], zones: [] })
  assert.deepEqual(longViewFrom('entity,code,year,coal,owid_region\nChina,CHN,2025,54.29,Asia\nWorld,OWID_WRL,2025,30,\nChina,CHN,1980,80,Asia\n', 1996), { CN: [[2025, 54.29]] })
  assert.equal(ebolaRow({ cases: [], deaths: [] }), null)
})

test('NOAA’s columns run together below zero; ERA5’s years end where they end', () => {
  assert.deepEqual(ninoFrom(' 02SEP1981     20.6-0.1     24.8-0.1     26.5-0.2     28.3-0.3\n').weeks, [['1981-09-02', -0.2]])
  const year = (name, n, v) => ({ name, data: Array.from({ length: 366 }, (_, i) => (i < n ? v : null)) })
  const { days: d } = worldHeatFrom([year('2025', 366, 14), year('2026', 3, 15), year('1991-2020', 366, 13)])
  assert.equal(d.length, 368)
  assert.deepEqual(d.at(-1), ['2026-01-03', 15, 13])
  assert.deepEqual(weatherFrom({ properties: { parameter: { T2M_MAX: { 20261226: 30, 20261227: -999 } } } }, 'T2M_MAX'), [['2026-12-26', 30]])
})

test('the map’s two: a zone’s four weeks, a volcano’s place', () => {
  const row = (d, v, code = 'CD540202') => `3,Bunia,${code},${d},cases,confirmed,${v}\n`
  const csv = `location_level,location_name,location_code,reference_date,measure,case_classification,value\n${row('2026-11-20', 9)}${row('2026-11-27', 10)}${row('2026-12-01', 14)}${row('2026-12-25', 30)}${row('2026-12-25', 5, 'NA')}`
  assert.deepEqual(ebolaFrom(csv).zones, [{ name: 'Bunia', code: 'CD540202', asOf: '2026-12-25', cases: 30, before: 10 }])
  const xml = '<item>\n<title>Aira (Japan) - Report for 17 December-23 December 2026 - New Eruptive Activity</title><guid>https://volcano.si.edu/reports_weekly.cfm#vn_282080</guid><pubDate>Tue, 22 Dec 2026 01:55:24 -0400</pubDate><georss:point>31.59 130.65</georss:point></item><item><title>Odd</title></item>'
  assert.deepEqual(volcanoesFrom(xml).volcanoes, [{ id: '282080', name: 'Aira', country: 'Japan', lat: 31.59, lng: 130.65, at: '2026-12-22T05:55:24.000Z', fresh: true }])
})

test('thefts, breaches, flaws, mining, the outlook, arms and the West Bank, cut to what a row needs', () => {
  assert.deepEqual(cryptoTheftFrom([{ date: 1798416000, amount: 3925 }, { date: 1798416000, amount: null }]).days, [['2026-12-28', 3925]])
  const breach = { AddedDate: '2026-12-01T01:02:03Z', PwnCount: 5, IsFabricated: false, IsSpamList: false }
  assert.deepEqual(breachesFrom([breach, { ...breach, IsFabricated: true }, { ...breach, IsSpamList: true }]).days, [['2026-12-01', 5]])
  assert.deepEqual(exploitedFrom('cveID,vendorProject,dateAdded\nCVE-1,Citrix,2026-12-29\nCVE-2,Citrix,\n').flaws, [['2026-12-29', 'Citrix']])
  assert.deepEqual(miningFrom({ difficulty: [{ time: 1798348127, difficulty: 1e14 }] }).steps, [['2026-12-27', 1e14]])
  assert.deepEqual(outlookFrom({ values: { X: { PAK: { 2025: 3, 1980: 1 }, WEOWORLD: { 2025: 2 } } } }, 'X').years, { PK: [[2025, 3]] })
  assert.throws(() => outlookFrom({}, 'X'))
  assert.deepEqual(armsExportsFrom([{}, [{ countryiso3code: 'DEU', date: '2025', value: 2 }, { countryiso3code: 'DEU', date: '2024', value: 1 }, { countryiso3code: 'EUU', date: '2024', value: 1 }]]).years, { DE: [[2024, 1], [2025, 2]] })
  assert.deepEqual(westBankFrom([{ report_date: '2026-12-29', settler_attacks_cum: 5545 }, { report_date: '2026-12-30' }]).days, [['2026-12-29', 5545]])
})
