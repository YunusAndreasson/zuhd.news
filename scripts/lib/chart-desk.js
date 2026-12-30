// The chart desk: which series, if any, is drawn under each story.
//
// The writer chose it for ten days (2026-10-01 to 10-10), from rows matched to
// the feed's title and the selector's angle before a word was written. Read
// back over 403 articles, the choice was mostly the match's:
//
// - 41 of 55 charts were three series, and 24 one strait. Traffic through it
//   was the story in 8 of those; in 14 it was the region's backdrop, under an
//   OPEC+ quota, a dinar devaluation, a power cut in Karachi.
// - No story about a company carried its share price. Which company a story is
//   about is read after it is written (`subjects:`), a stage too late.
// - 46 contracts were offered and 2 charted, one under an obituary, while the
//   election a contract priced was called without it.
//
// So the choice is made here, after the entity stage, in one call that reads
// the whole batch: the articles as written, every series the app can draw for
// each, the day's contracts, and how often each series has already run. The
// model answers one question a story; the list it chooses from and the limit
// on repeats are code.
//
// Pure. `pick-charts.js` is the reading and writing around it.

import { CC_TO_TOPOJSON_NAME } from '../../shared/countries/iso.ts'
import { visibleText } from './article.js'
import { companyMatcher, isAboutCompany, storyFacts } from './companies.js'
import { canonicalIndicatorId, matchesAnyTag } from './entity-registry.js'
import { isRecordId } from './records.js'
import { ageDays, closingSoon, exchangeRow, oddsRow, seriesRow, sig4, straitRow, weekMove } from './indicator-offer.js'

/**
 * Trends sources read apart or not at all: pageviews and a strait's vessel
 * classes are no story's chart; a share is offered only under a story about
 * its company (`shareRow`), never for a name in the text; contracts are
 * `contractRows`'.
 */
const NOT_DRAWN = new Set(['wikipedia', 'portwatch', 'stocks', 'polymarket'])

/** A company quote older than this is off the app's strip, and so has no card
 *  for a story to open (`exchangeIsStale`, mobile/lib/markets.ts). */
const QUOTE_DAYS = 4

/**
 * Sources whose series say something about one country's money: its currency
 * and its central bank's rate. The only series joined by country, and only
 * for a story filed under the economy. A country's name is on a third of all
 * stories; its exchange rate is news in few of them.
 */
const COUNTRY_SOURCES = new Set(['oer', 'bis'])
const COUNTRY_IDS = new Set(['fed-funds', 'us-cpi', 'ez-cpi'])
const MAX_COUNTRIES = 3

/** The most rows one story is shown. The order below puts what the story was
 *  read as being about first, so the cut falls on the country join. */
const MAX_CANDIDATES = 10

/** How a series may repeat inside `REPEAT_HOURS`: under a story whose subject
 *  it is, up to a ceiling; under any other, once. */
export const REPEAT_HOURS = 24
export const SUBJECT_DAY_CAP = 3
export const OTHER_DAY_CAP = 1

/** A record (`lib/records.js`) under a story that only adds to its count rests
 *  this long before another story draws it: a war is in the news every cycle,
 *  and its monthly count moves once a month. */
export const RECORD_REST_HOURS = 72

export const ROLES = /** @type {const} */ (['subject', 'cause', 'decides', 'measures'])

/**
 * @typedef {object} DeskSources
 * @property {any} [trends]         the trends snapshot
 * @property {any[]} [chokepoints]  `.chokepoints.json`'s `chokepoints`
 * @property {any[]} [markets]      `.markets.json`'s `exchanges`
 * @property {any[]} [companies]    `.companies.json`'s `companies`
 * @property {any} [aiModels]       `.ai-models.json`: `labs` and `frontier`
 * @property {Record<string, any[]>} [storyContracts] each story's own contracts, by slug (`find-story-contracts.js`)
 * @property {Record<string, any[]>} [storyRecords] each story's own records, by slug (`story-records.js`)
 * @property {Record<string, any>} [dispatch] `.indicator-dispatch.json`'s `items`
 * @property {number} [now]
 */

/**
 * @typedef {object} Candidate
 * @property {string} id
 * @property {string} kind  series, strait, exchange, company, lab, odds, record
 * @property {string} label
 * @property {string} reading  the level, its move and its date, as one phrase
 * @property {'about' | 'named' | 'country' | 'contract' | 'record'} via how it came to be on this story's list
 */

const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}`

/** A row's numbers as the phrase the model reads: enough to tell a line that
 *  moved from one that did not, and how old it is. */
function reading(row) {
  const parts = [`${row.level}${row.unit ? ` ${row.unit}` : ''}`]
  if (Number.isFinite(row.vsNormalPct)) parts.push(`${signed(row.vsNormalPct)}% against its normal`)
  const move = row.recent
  if (move && Number.isFinite(move.pct)) parts.push(`${signed(move.pct)}% over ${move.over}`)
  if (move && Number.isFinite(move.points)) parts.push(`${signed(move.points)} points over ${move.over}`)
  if (row.asOf) parts.push(`as of ${row.asOf}`)
  return parts.join(', ')
}

/**
 * A tracked company's share as a row, or null when the app has no card for it
 * today.
 *
 * @param {any} c  a `.companies.json` record
 * @param {number} now
 */
function companyRow(c, now) {
  const values = (c?.series?.values || []).filter(Number.isFinite)
  if (!c?.id || values.length < 2 || c.stale) return null
  const age = ageDays(c.asOf, 'daily', now)
  if (age == null || age > QUOTE_DAYS) return null
  return {
    id: `co:${c.id}`,
    kind: 'company',
    label: `${c.name} share price`,
    level: sig4(c.level),
    unit: `${c.currencyName || c.currency} a share`,
    recent: weekMove({ values: c.series.values, periods: c.series.periods, asOf: c.asOf }),
    asOf: c.asOf,
  }
}

/**
 * The share of a company outside the tracked twenty, as a row for a story that
 * is about it, or null with no quote from this week.
 *
 * The entity stage has just asked for the quote, so the row is there whenever
 * Yahoo answered. Its paragraph is not: that is written after the desk, for
 * whatever the snapshot then holds (Stage 3.67), so none is asked for here.
 * An installed app older than the card for these draws nothing for the id.
 *
 * @param {any} ind  a `stocks:` row of the trends snapshot
 * @param {number} now
 */
function shareRow(ind, now) {
  if (ind?.source !== 'stocks') return null
  const row = seriesRow(ind, { now })
  if (!row || row === 'stale' || row.ageDays == null || row.ageDays > QUOTE_DAYS) return null
  return { ...row, kind: 'company', label: `${ind.label} share price`, unit: `${ind.unit === '$' ? 'dollars' : ind.unit} a share` }
}

/** Offered beside a series a story names: what its central bank steers by. */
const BESIDE = new Map([['ecb-rate', 'ez-cpi']])

/**
 * The words a headline names an AI lab by: its own name, and the family name
 * of each model on its line (`Claude`, `GPT`, `Muse`), which a story about a
 * release leads with and often without the lab's.
 *
 * @param {any} lab  an `.ai-models.json` lab
 */
function labNames(lab) {
  const families = (lab?.series?.models || []).map((m) => String(m || '').split(/[\s-]/)[0])
  return [...new Set([lab?.name, ...families].filter((w) => typeof w === 'string' && w.length >= 3))]
}

/**
 * An AI lab's best capability score as a row, or null when the app's card for
 * it would have no line (`aiLabCard`, mobile/lib/ai-models.ts): a step at each
 * release that beat the last, with the best any lab has as its rule.
 *
 * @param {any} lab
 * @param {any} frontier  `.ai-models.json`'s `frontier`
 */
function labRow(lab, frontier) {
  const values = (lab?.series?.values || []).filter(Number.isFinite)
  if (!lab?.id || values.length < 2 || !lab.blurb) return null
  const n = values.length
  const lead = frontier?.lab && frontier.lab !== lab.name && Number.isFinite(frontier.score) ? `; the best any lab has is ${frontier.score} (${frontier.lab})` : '; the best any lab has'
  return {
    id: `ai:${lab.id}`,
    kind: 'lab',
    label: `${lab.name}'s best AI model, on Epoch's capability index`,
    level: lab.score,
    unit: `(${lab.model}${lab.series.periods?.[n - 1] ? `, released ${lab.series.periods[n - 1]}` : ''}, up from ${values[n - 2]}${lead})`,
    asOf: lab.asOf,
  }
}

/** The country codes a body links, in the order it links them. */
const countriesOf = (body) => [...new Set([...String(body).matchAll(/\]\(country:([A-Z]{2})\)/g)].map((m) => m[1]))]

/**
 * Every series the app can draw under this story: what the entity stage read
 * the story as being about, what it names, and, for an economy story, the
 * currency and policy rate of the countries it links.
 *
 * The app's own gate decides what is on the list (`instrumentCardFor`,
 * mobile/lib/instrument-catalog.ts): a series needs the desk's paragraph, a
 * strait a traffic history, a company a quote from this week. An id that
 * fails it draws nothing, and a choice spent on it is a story without a chart.
 *
 * @param {{ slug?: string, title?: string, body: string, meta: any }} article
 * @param {DeskSources} sources
 * @returns {Candidate[]}
 */
export function candidatesFor(article, { trends, chokepoints = [], markets = [], companies = [], aiModels = null, storyContracts = {}, storyRecords = {}, dispatch = {}, now = Date.now() } = {}) {
  const meta = article.meta || {}
  const indicators = (trends?.indicators || []).filter((i) => i?.id)
  const byId = new Map(indicators.map((i) => [i.id, i]))
  const hasStanding = (id) => Boolean(dispatch?.[id]?.standing)

  /** @type {Candidate[]} */
  const out = []
  /** @param {any} row @param {Candidate['via']} via */
  const add = (row, via) => {
    if (!row || row === 'stale' || out.some((c) => c.id === row.id)) return
    out.push({ id: row.id, kind: row.kind, label: row.label, reading: reading(row), via })
  }
  /** @param {string} raw @param {Candidate['via']} via */
  const addId = (raw, via) => {
    const id = canonicalIndicatorId(String(raw || ''))
    if (id.startsWith('cp:')) return add(straitRow(chokepoints.find((c) => `cp:${c.id}` === id), { now }), via)
    if (id.startsWith('mkt:')) return hasStanding(id) && add(exchangeRow(markets.find((m) => `mkt:${m.id}` === id), { now }), via)
    const ind = byId.get(id)
    if (!ind || NOT_DRAWN.has(ind.source) || !hasStanding(id)) return
    add(seriesRow(ind, { now, asOf: trends?.asOf }), via)
  }

  // What the story is about, as the entity stage read it: its exchanges and
  // straits, and the tracked companies among its subjects.
  for (const id of Array.isArray(meta.venues) ? meta.venues : []) addId(id, 'about')
  const facts = storyFacts({ title: article.title ?? meta.title, concepts: meta.concepts, entities: meta.entities, subjects: meta.subjects })
  for (const c of companies) {
    if (isAboutCompany(facts, companyMatcher(c))) add(companyRow(c, now), 'about')
  }
  // And a listed company outside the twenty, where the scan judged it the
  // story's subject. A tracked one is offered above or, its quote stale, not.
  const tracked = new Set(companies.flatMap((c) => c.tickers || []))
  for (const raw of Array.isArray(meta.subjects) ? meta.subjects : []) {
    const id = canonicalIndicatorId(String(raw))
    if (!tracked.has(id.slice('stocks:'.length))) add(shareRow(byId.get(id), now), 'about')
  }
  // The AI labs its headline names: their line is a story's only when it is
  // about a model, which is the desk's to judge.
  for (const lab of aiModels?.labs || []) {
    if (matchesAnyTag(labNames(lab), String(article.title ?? meta.title ?? '').toLowerCase())) add(labRow(lab, aiModels.frontier), 'about')
  }

  // What it names.
  for (const e of Array.isArray(meta.entities) ? meta.entities : []) {
    addId(e?.indicatorId, 'named')
    const beside = BESIDE.get(e?.indicatorId)
    if (beside) addId(beside, 'named')
  }

  // The contracts found for it: read as the deck reads one where the snapshot
  // already holds it, and from the search's own price where it does not yet.
  for (const f of storyContracts?.[article.slug ?? ''] || []) {
    if (!f?.id || out.some((c) => c.id === f.id)) continue
    const ind = byId.get(f.id)
    const row = ind?.source === 'polymarket' ? oddsRow(ind, { now }) : null
    const closes = typeof f.endDate === 'string' ? `, closes ${f.endDate.slice(0, 10)}` : ''
    if (row && row !== 'stale') out.push({ id: row.id, kind: 'odds', label: row.question, reading: `${reading(row)}${closes}`, via: 'contract' })
    else if (!ind) out.push({ id: f.id, kind: 'odds', label: String(f.question), reading: `${f.price}% chance of Yes${closes}`, via: 'contract' })
  }

  // The counts kept of what it reports, before the country join: a record was
  // matched on the story's own words.
  for (const r of storyRecords?.[article.slug ?? ''] || []) {
    if (r?.id && !out.some((c) => c.id === r.id)) out.push({ id: r.id, kind: 'record', label: r.label, reading: r.fact, via: 'record' })
  }

  // The money of the countries it links.
  if (meta.category === 'economy') {
    for (const cc of countriesOf(article.body).slice(0, MAX_COUNTRIES)) {
      for (const ind of indicators) {
        if (!(ind.countryTags || []).includes(cc)) continue
        if (COUNTRY_SOURCES.has(ind.source) || COUNTRY_IDS.has(ind.id)) addId(ind.id, 'country')
      }
    }
  }

  return out.slice(0, MAX_CANDIDATES)
}

/**
 * The day's contracts, offered to every story: a short list (twenty at most),
 * and whether a question is a story's own next step is exactly what words
 * could not match. One in its last days is no forecast of what comes next
 * (`closingSoon`).
 *
 * @param {DeskSources} sources
 * @returns {Candidate[]}
 */
export function contractRows({ trends, dispatch = {}, now = Date.now() } = {}) {
  /** @type {Candidate[]} */
  const out = []
  for (const ind of trends?.indicators || []) {
    if (ind?.source !== 'polymarket' || !dispatch?.[ind.id]?.standing || closingSoon(ind, now)) continue
    const row = oddsRow(ind, { now })
    if (!row || row === 'stale') continue
    const closes = typeof ind.endDate === 'string' ? `, closes ${ind.endDate.slice(0, 10)}` : ''
    out.push({ id: row.id, kind: 'odds', label: row.question, reading: `${reading(row)}${closes}`, via: 'contract' })
  }
  return out
}

const countryName = (cc) => CC_TO_TOPOJSON_NAME[cc] || cc

/**
 * @param {{ slug: string, title?: string, body: string, meta: any }[]} articles the batch, as written
 * @param {Map<string, Candidate[]>} candidates per slug (`candidatesFor`)
 * @param {Candidate[]} contracts `contractRows`
 * @param {Record<string, number>} [recent] how many stories of the last day carry each id
 * @param {Set<string>} [rested] the records a story drew within `RECORD_REST_HOURS`
 */
export function chartDeskPrompt(articles, candidates, contracts, recent = {}, rested = new Set()) {
  const ran = (id) => (rested.has(id) ? ' — drawn in the last three days' : recent[id] > 0 ? ` — already under ${recent[id]} ${recent[id] === 1 ? 'story' : 'stories'} today` : '')
  const line = (c) => `    ${c.id} — ${c.label}: ${c.reading}${ran(c.id)}`
  const blocks = articles
    .map((a) => {
      const rows = candidates.get(a.slug) || []
      const places = countriesOf(a.body).map(countryName).join(', ')
      return `---
slug: ${a.slug}
category: ${a.meta?.category || ''}
title: ${a.title || a.meta?.title || ''}${places ? `\nplaces: ${places}` : ''}
body:
"""
${visibleText(a.body).slice(0, 1500).replace(/"""/g, "'''")}
"""
series:
${rows.length ? rows.map(line).join('\n') : '    (none)'}`
    })
    .join('\n')

  return `You are the data desk of a news site. Under each story the app can draw ONE small line chart: a price, a rate, ships through a strait, a company's shares, an AI lab's best model score, a prediction market's odds, or a RECORD: an official count or measurement of the thing itself, such as deaths in a war by month, people displaced, cases in an outbreak, inflation, or the rain at the town that flooded. For each story below, say which line belongs under it, or that none does. Many stories get none: a court ruling, an appointment, a summit, a study, one person's death. A chart that is not the story's own is worse than no chart. Before you give a line, say to yourself what a reader learns from it that the story does not already say: how large this is, whether it is rising, how unusual it is, what is expected next. If the answer is only that the two are related, give none. If the line does answer one of those, give it: a reader with a figure to hold on to is served better than one without, and a story whose own quantity is on its list should not be left bare.

A line belongs under a story in exactly four cases. Name the case as "role".

"subject": the line IS the story. The story reports this price, rate, index, currency or traffic itself, or it is news for this company's shares: its results, a deal, a ruling or ban against it, a product that failed, a contract it won.
  - A story of ships attacked, seized, stopped or let through a strait is about that strait's traffic.
  - An AI lab's model score is the subject only of a story about how capable the lab's own models are: a new model it released, a benchmark result, the lab claiming, reaching or losing the frontier. Not a model's price, speed, size or licence, not another company using or copying the lab's model (that story is the other company's), and not the lab's money, lawsuits, staff, safety research or a government's rules for it; where the lab is listed, those are its shares' or nothing.
  - A company that is only the place something happened, a supplier, a customer or a comparison is not the subject. Nor is one whose product is the setting of a political story (a government blocking a service, a regulator's review of a whole industry): the news has to be the company's own.

"cause": the story says, in its own words, that a fresh move in this line is why the thing happened. Oil jumping this week is why an airline cut flights; a currency sliding is why a central bank acted.
  - A condition that has held for weeks is the backdrop of every story in its region and the cause of none. A strait shut since last month is not the chart under each fuel shortage, budget, power cut or diplomatic visit that mentions it.
  - When a story is about a price that moved BECAUSE of something, the price is the subject and is the chart, not the thing that moved it.

"decides": the line is what is about to be decided.
  - A central bank's rate under a story about its decision, or the next one.
  - A CONTRACT (the list at the end; any story may take one) when the story leaves a question open and the contract asks that question: who wins the election the story is about, whether the truce it reports holds, whether the strike, deal or rate move it describes happens by the date. The test: if the contract settled tomorrow, would that be this story's next headline? When it would, take it, even if the story is politics and has no other line on its list.
  - A story's own "series" list may hold contracts too (ids starting "poly-"), found by searching for that story's question. The same test decides them, and finding one is no reason to take it.
  - A contract that shares only a person, a country or a topic with the story fails that test. A leader's "next prime minister?" is not the chart for each act of his government; an election contract is not the chart for that country's diplomacy, courts or protests. Never for a story about something already settled.

"measures" (ids starting "rec:" only): the story reports a new instance of exactly what the record counts, in the place it counts it, and the reader's next question is how that compares.
  - Fighting, a bombing or a strike that killed people IN that country, under that country's deaths in conflict. An attack in Yemen by Saudi aircraft is Yemen's count. Not a road crash, a crush, an ordinary murder, a police case, an arrest, a threat, a missile test or a diplomat's words.
  - A flood, landslide, heatwave or cold spell, under the rain or temperature at that town.
  - An outbreak's spread under its case count; people fleeing or living displaced under the count of the displaced; wages, subsidies, a budget or household costs under inflation, when prices are what the story turns on.
  - Farmland seized, homes burned or herders driven off by settlers under settler attacks in the West Bank.
  - A yearly record (coal, oil, wheat, cobalt, military spending, births, factory robots, vaccination, hunger, prisons, remittances, debt, growth) when the story turns on that quantity in that country and its long run is what the reader lacks: a plan to revive coal under coal's share of power, a warning of an ageing nation under births per woman, a law on imported grain under the harvest, buyers turning to electric vans under the electric share of new cars, a village school without power under the share of people with electricity. Read the year it ends in: a line that stops two years ago cannot show this week's halt, shortage or record, and goes only under a story about the long trend. A quantity that merely has to do with the story is not its chart: total oil output is not the chart for a port reopening, a volume of arms delivered not for licences granted, factory robots not for delivery robots, a whole economy's growth not for one industry's.
  - General inflation only where prices across the shops are the story, never as the stand-in for one price: a fare, a tariff, a rent, a fuel.
  - Freedom of expression under a story of a journalist jailed, an outlet shut, a law on speech. Not under a platform's product or a company's dispute.
  - Crypto stolen under a theft of crypto; data breaches under one that exposed many people's records; flaws used in attacks under a flaw in software that attackers are using, not under a scam, a fake download or a stolen password.
  - A country's count of the dead goes under fighting that is part of that country's own war. Where another country's war spills over a border, the war's own country has the count.
  - When the story reports the very number the record holds (a toll or a case count passing a mark, the inflation figure itself), the role is "subject".
  - Prefer the record closest to the event: the rain at the town before anything about the country. One "drawn in the last three days" may run again only as "subject".
  - Where the story has a contract that decides its question, or its own price, choose whichever answers what the reader would ask first.

What is never a chart:
  - A line that only shares a country, a company or a sector with the story. A country's currency is not the chart for its court cases; a company's shares are not the chart for an industry survey that names it.
  - A line the story mentions in passing, or as one of several pressures.
  - A general mood. "Markets", "energy" or "the economy" being in the story is not a reason.

Where a case does hold, set the chart: the reader's next question after "the central bank raised rates to defend the currency" is where the currency stands, and after "the company lost the contract" what its shares did. A story about a central bank, a currency, a commodity's price, an index or a listed company's own news usually has its line on the list. Hesitate over the stories that are not about money or a market at all.

Choose only from that story's own "series" list and the CONTRACTS list. Use the id exactly as written.

You are reading the whole batch at once, as an editor planning a page. A reader swipes from one story to the next, and the same chart under three of them reads as one chart with three captions. Give a line to the story whose subject it is. Where two stories of the batch would carry the same line and it is the subject of only one, the other takes its second-best line or none. A line marked "already under N stories today" needs to be the subject to run again.

Return ONLY a JSON object keyed by slug, one entry for every story. Each is {"chart": "<id>", "role": "subject" | "cause" | "decides" | "measures"} or {"chart": null}.

Example output (copy the shape, never the ids):
{
  "2026-01-05-tolls-on-the-kiel-canal-double": {"chart": "cp:kiel", "role": "subject"},
  "2026-01-05-acme-recalls-every-battery-it-sold": {"chart": "co:acme", "role": "subject"},
  "2026-01-05-ruritania-votes-on-sunday": {"chart": "poly-who-wins-ruritania-2026", "role": "decides"},
  "2026-01-05-shelling-kills-12-in-ruritania": {"chart": "rec:deaths-zz", "role": "measures"},
  "2026-01-05-court-jails-former-minister": {"chart": null}
}

Stories:
${blocks}
---

CONTRACTS (prices from a prediction market; a question, the price of Yes, its move):
${contracts.length ? contracts.map(line).join('\n') : '    (none today)'}

Return ONLY the JSON object. No commentary, no markdown fences.`
}

/**
 * A story's answer: the series and why it is the story's, or `chart: null`
 * for a story read and given none.
 *
 * @typedef {{ chart: string | null, role?: typeof ROLES[number] }} Pick
 */

/**
 * What is kept of the answer: per slug it answered for, the id it chose when
 * that id was on the story's own list or among the contracts and the role is
 * one of the three, and no chart otherwise.
 *
 * A slug it did not answer for is not in the map: "read, and nothing belongs"
 * is a different answer from "never read", and only the first takes a chart
 * off an article.
 *
 * @param {unknown} obj  the parsed JSON object
 * @param {Map<string, Candidate[]>} candidates
 * @param {Candidate[]} contracts
 * @returns {Map<string, Pick>}
 */
export function parseChartDesk(obj, candidates, contracts) {
  /** @type {Map<string, Pick>} */
  const out = new Map()
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out
  const open = new Set(contracts.map((c) => c.id))
  for (const [slug, own] of candidates) {
    const value = /** @type {any} */ (obj)[slug]
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue
    const id = typeof value.chart === 'string' ? canonicalIndicatorId(value.chart.trim()) : null
    const listed = id != null && (own.some((c) => c.id === id) || open.has(id))
    // A record measures or is the subject; nothing else measures.
    const fits = ROLES.includes(value.role) && (isRecordId(id) ? value.role === 'measures' || value.role === 'subject' : value.role !== 'measures')
    out.set(slug, listed && fits ? { chart: /** @type {string} */ (id), role: value.role } : { chart: null })
  }
  return out
}

/**
 * How many stories of the last day carry each chart.
 *
 * @param {{ chart?: unknown, at: number }[]} published every recent article outside the batch: its `chart:` and when it was published
 * @param {number} now
 * @returns {Record<string, number>}
 */
export function recentCharts(published, now) {
  /** @type {Record<string, number>} */
  const out = {}
  for (const a of published) {
    if (typeof a.chart !== 'string' || !(now - a.at < REPEAT_HOURS * 3_600_000) || a.at > now) continue
    const id = canonicalIndicatorId(a.chart.trim())
    out[id] = (out[id] || 0) + 1
  }
  return out
}

/**
 * The limit on repeats, which is not the model's to keep: told to spread a
 * chart, a model spreads it within the page it can see, and the last ten days
 * ran one strait's line under five stories in a day across five cycles.
 *
 * In batch order, a pick stands while its series is under fewer than
 * `OTHER_DAY_CAP` stories of the last day, or under fewer than
 * `SUBJECT_DAY_CAP` when the story's subject is that series.
 *
 * @param {string[]} order the batch's slugs, in the order they were written
 * @param {Map<string, Pick>} picks
 * @param {Record<string, number>} recent `recentCharts`
 * @param {Set<string>} [rested] the records a story drew within `RECORD_REST_HOURS`, which run again only as a story's subject
 * @returns {{ kept: Map<string, Pick>, capped: { slug: string, id: string, role: string, under: number }[] }}
 */
export function applyCaps(order, picks, recent, rested = new Set()) {
  const counts = { ...recent }
  /** @type {Map<string, Pick>} */
  const kept = new Map()
  const capped = []
  // Subjects first: the story a line is about must not lose it to a story
  // that only cites it and happened to be written earlier.
  const isSubject = (/** @type {string} */ slug) => {
    const pick = picks.get(slug)
    return pick != null && pick.chart != null && pick.role === 'subject'
  }
  const ranked = [...order].sort((a, b) => Number(isSubject(b)) - Number(isSubject(a)))
  for (const slug of ranked) {
    const pick = picks.get(slug)
    if (!pick) continue
    if (pick.chart == null) {
      kept.set(slug, pick)
      continue
    }
    const under = counts[pick.chart] || 0
    if ((pick.role !== 'subject' && rested.has(pick.chart)) || under >= (pick.role === 'subject' ? SUBJECT_DAY_CAP : OTHER_DAY_CAP)) {
      capped.push({ slug, id: pick.chart, role: pick.role, under })
      kept.set(slug, { chart: null })
      continue
    }
    counts[pick.chart] = under + 1
    kept.set(slug, pick)
  }
  return { kept, capped }
}

/**
 * The records drawn under a story within `RECORD_REST_HOURS`.
 *
 * @param {{ chart?: unknown, at: number }[]} published
 * @param {number} now
 * @returns {Set<string>}
 */
export const restingRecords = (published, now) =>
  new Set(published.filter((a) => isRecordId(a.chart) && a.at <= now && now - a.at < RECORD_REST_HOURS * 3_600_000).map((a) => String(a.chart)))
