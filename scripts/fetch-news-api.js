#!/usr/bin/env node
// Fetches news from NewsAPI.ai (Event Registry).
// Strategy: events endpoint for story discovery + article queries for source diversity.
// Output: /tmp/zuhd-feed-api.json
import { mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs'
import { assembleSourcePanel, countryOf, eventArticles, eventsToBuy, extractConcepts, infoArticleOf, livePanel, mapCategory, pickStandalone, redact, resultsAt, sourceName, storyFrom, toSource } from './lib/api-feed.js'
import { DESK_SLOTS, ECONOMY_OUTLETS, OUTLET_GROUPS, TECH_OUTLETS, filedBy, isDeskReport } from './lib/desk-feed.js'
import { PREFILTER_WINDOW_MS, eventCoveredRecently, loadDedupContext, wouldDedup } from './lib/dedup.js'
import { MAX_FEED_AGE_MS, MAX_WIDENED_AGE_MS, isFreshFeedItem } from './lib/feed-age.js'
import { fetchSourcePage } from './lib/fetch-source-text.js'
import { readUnexplainedMovers } from './lib/company-gaps.js'
import { readDataGaps } from './lib/data-gaps.js'
import { pathOf } from './lib/datasets.js'
import { SEARCHES, allowance, cyclesLeft, leavesGap, planOf } from './lib/token-plan.js'
import { namedSeries, namedStorms, pickTracked, TRACKED_KEYWORDS } from './lib/tracked-stories.js'
import { fingerprint, slugify } from './lib/utils.js'
import { writeJson } from './lib/json-file.js'
import { runWithConcurrency } from './lib/concurrency.js'

const API_KEY = process.env.NEWSAPI_KEY
const OUTPUT = '/tmp/zuhd-feed-api.json'
if (!API_KEY) {
  console.error('NEWSAPI_KEY not set')
  // Write empty feed so merge-feeds.js doesn't use stale data
  writeJson(OUTPUT, { fetchedAt: new Date().toISOString(), events: 0, stories: [] }, { pretty: false })
  process.exit(1)
}

const API_BASE = 'https://eventregistry.org/api/v1'

// ── Category filter ─────────────────────────────────────────────────

const INCLUDE_CATEGORIES = ['news/Politics', 'news/Business', 'news/Science', 'news/Technology', 'news/Environment', 'news/Health']
const EXCLUDE_CATEGORIES = ['news/Sports', 'news/Arts_and_Entertainment']

// ── API Calls ───────────────────────────────────────────────────────

// Token accounting — NewsAPI.ai charges ~5 tokens per event search, ~1 per article search.
// Tracks every apiPost so cycles can log actual cost vs budgeted cost.
const API_TIMEOUT_MS = 90_000
// `otherCalls` is always 0: every call says which of the three kinds it is
// (it counted a call that named none, and none ever did: `other=0` in each of
// 41 cycle logs). The key stays because the feed file and the snapshot under
// `content/` have always carried it, and the token line prints it.
const tokenStats = { eventCalls: 0, articleCalls: 0, perEventCalls: 0, otherCalls: 0, estTokens: 0 }
const CALLS_OF = /** @type {const} */ ({ events: 'eventCalls', articles: 'articleCalls', perEvent: 'perEventCalls' })

/** @param {keyof typeof CALLS_OF} tag which kind of call, for the count */
async function apiPost(endpoint, params, tag) {
  // Cost model: event/getEvents = 5 tokens, article queries = 1, event/getEvent = 1
  const cost = endpoint === 'event/getEvents' ? 5 : 1
  tokenStats.estTokens += cost
  tokenStats[CALLS_OF[tag]]++

  const res = await fetch(`${API_BASE}/${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ apiKey: API_KEY, ...params }),
    // `run-cycle.sh` runs this stage with no outer `timeout`, so without a
    // deadline here one hung connection stalled the whole cycle before the
    // selector ever ran. Covers the body too.
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  })
  if (!res.ok) {
    // Surface a sliver of the body so 401/429/5xx are diagnosable from logs.
    // Without the key, should the body quote the request back.
    let detail = ''
    try { detail = redact((await res.text()).slice(0, 200), API_KEY) } catch {}
    throw new Error(`NewsAPI.ai ${endpoint} ${res.status} ${res.statusText}${detail ? ` — ${detail}` : ''}`)
  }
  return res.json()
}

/**
 * The list an answer carries at `path`. One that carries none is said, on a
 * line the run record keeps as a warning: it read as "0 events" or "0
 * articles", which is also what a quiet query gives.
 */
function listOf(data, path, endpoint) {
  const { results, saw } = resultsAt(data, path)
  if (saw) console.error(`⚠ NewsAPI ${endpoint} answered with ${redact(saw, API_KEY)}`)
  return results
}

// ── Shared article query defaults ────────────────────────────────────
// Look back 1 day for articles — catches late-indexed content from previous cycle windows
const YESTERDAY = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
const TODAY = new Date().toISOString().slice(0, 10)
const ARTICLE_DEFAULTS = {
  resultType: 'articles',
  articlesCount: 100,
  lang: 'eng',
  dataType: ['news'],
  isDuplicateFilter: 'skipDuplicates',
  dateStart: YESTERDAY,
  articleBodyLen: -1,
  includeArticleConcepts: true,
  includeArticleCategories: true,
  includeArticleLocation: true,
  includeArticleSentiment: true, // per-source tone for divergence detection
  includeArticleImage: true,    // captured as image: <url> per source for evaluation
  includeArticleAuthors: false, // never used
  includeSourceLocation: true,
  includeSourceRanking: true,
  includeArticleSocialScore: true, // free public-attention signal for the selector
}

// ── Source lists (used by merged Q2+Q3 query) ───────────────────────
const CURATED_SOURCES = [
  // Wire + Western
  'bbc.com', 'reuters.com', 'france24.com', 'dw.com',
  // Muslim world + Middle East
  'aljazeera.com', 'middleeasteye.net', 'al-monitor.com', 'en.mehrnews.com',
  'trtworld.com', 'newarab.com', 'middleeastmonitor.com', 'thenationalnews.com',
  // Israel (critical domestic voice)
  'haaretz.com',
  // South + East Asia
  'dawn.com', 'scmp.com', 'antaranews.com', 'caixinglobal.com',
  'rappler.com', 'asia.nikkei.com', 'irrawaddy.com',
  // Russia
  'tass.com',
  // Africa + Latin America
  'dailymaverick.co.za', 'premiumtimesng.com', 'dabangasudan.org', 'techcabal.com',
  // Science + Tech
  'restofworld.org', 'statnews.com', 'newscientist.com', 'nature.com',
  'arstechnica.com', 'technologyreview.com', 'coindesk.com',
  'carbonbrief.org', 'quantamagazine.org',
  // Niche regional + moved from RSS (indexed in API)
  'eurasianet.org', 'insightcrime.org', 'sixthtone.com',
  'occrp.org', 'wamda.com',
  // Balkans (Bosnia, Albania — Muslim communities)
  'balkaninsight.com', 'sarajevotimes.com', 'albaniandailynews.com',
  // Human rights + investigative (critical of occupation, evidence-based)
  'theintercept.com', 'hrw.org', 'amnesty.org', 'mondoweiss.net',
  // Economy
  'bloomberg.com', 'ft.com', 'economist.com',
  // Climate + Global South environment
  'news.mongabay.com',
  // Ukraine/Eastern Europe
  'kyivindependent.com',
  // Tech + Global South startups + AI + hacker culture
  'techcrunch.com', 'semafor.com', 'disruptafrica.com', 'the-decoder.com',
  'theregister.com',
]

// Q1: Event discovery (5 tokens)
async function fetchEvents() {
  const data = await apiPost('event/getEvents', {
    resultType: 'events',
    eventsCount: 50,
    eventsSortBy: 'size',
    lang: 'eng',
    categoryUri: INCLUDE_CATEGORIES,
    ignoreCategoryUri: EXCLUDE_CATEGORIES,
    // Window, not an open-ended floor. `dateStart` alone means "dated today OR
    // LATER", so the size sort filled up with *scheduled* events — product
    // launches, withdrawal deadlines, elections weeks out (measured 2026-08-30:
    // 50/50 events dated today→Oct 26, none in the past). Those clusters have no
    // `infoArticle`, so they arrive sourceless and merge-feeds.js drops them:
    // 31-42 of every 72 stories, worst at 04:00 when "today" is 4 hours old and
    // nothing yet clears minArticlesInEvent. The lookback catches events that
    // broke overnight; dateEnd keeps the calendar out. Same call, same 5 tokens.
    dateStart: YESTERDAY,
    dateEnd: TODAY,
    minArticlesInEvent: 10,
    // Return-info flags change payload only, never token cost (ER cost model
    // is per call/page). infoArticle = the article the event title/summary came
    // from, one per language and without a body: `infoArticleOf` reads it, and
    // the page behind it gives the text (`readInfoPages`).
    includeEventInfoArticle: true,
    includeEventSocialScore: true,
  }, 'events')
  return listOf(data, ['events', 'results'], 'event/getEvents')
}

// Q2: Reader-aligned sources — guaranteed slot for niche sources the reader chose us for (1 token)
const READER_ALIGNED = [
  // Hacker/AI culture
  'theregister.com', 'the-decoder.com', 'arstechnica.com', 'technologyreview.com',
  // Macro-economics depth
  'bloomberg.com', 'ft.com', 'economist.com', 'coindesk.com',
  // Muslim world from inside
  'aljazeera.com', 'middleeasteye.net', 'trtworld.com', 'en.mehrnews.com', 'dawn.com', 'wamda.com',
  // Accountability
  'occrp.org', 'theintercept.com', 'hrw.org', 'amnesty.org', 'mondoweiss.net', 'balkaninsight.com',
  // Global South
  'rappler.com', 'irrawaddy.com', 'news.mongabay.com', 'disruptafrica.com', 'caixinglobal.com',
]

/** One `article/getArticles` query over `ARTICLE_DEFAULTS` (1 token). */
async function queryArticles(params) {
  const data = await apiPost('article/getArticles', { ...ARTICLE_DEFAULTS, ...params }, 'articles')
  return listOf(data, ['articles', 'results'], 'article/getArticles')
}

const READER_QUERY = { articlesSortBy: 'date', sourceUri: READER_ALIGNED, ignoreCategoryUri: EXCLUDE_CATEGORIES }

// Q3: Remaining curated sources — wire, regional, science (1 token)
const CURATED_REMAINING = CURATED_SOURCES.filter(s => !READER_ALIGNED.includes(s))

// Without sport: on Saturday 2027-01-02 it was 20 of the hundred newest.
const CURATED_QUERY = { articlesSortBy: 'date', sourceUri: CURATED_REMAINING, ignoreCategoryUri: EXCLUDE_CATEGORIES }

// Q4: Broad global news — top-ranked sources, catches events Q2/Q3 missed (1 token)
function fetchBroadArticles() {
  return queryArticles({
    articlesSortBy: 'date',
    eventFilter: 'skipArticlesWithoutEvent',
    categoryUri: INCLUDE_CATEGORIES,
    ignoreCategoryUri: EXCLUDE_CATEGORIES,
    startSourceRankPercentile: 0,
    endSourceRankPercentile: 20,
  })
}

// Q6: Stories about the series the site charts — a headline that names oil,
// a strait, a currency, the Fed (1 token). The other queries sample the day
// by size and by recency, and a wire's market desk is a few items among
// hundreds: of 149 raw items on 2026-10-01 18:00, four were about any of it,
// while Reuters ran three tankers hit at Hormuz. What is asked for and which
// results get a slot is `lib/tracked-stories.js`.
//
// **Fail-soft, unlike the five above.** They are the feed; this is an
// addition to it, and a rejected keyword list must not cost the cycle its API
// stories.
//
// It also asks, by name, for a company whose share moved sharply this week
// with no story here to say why (`lib/company-gaps.js`): the same token.
const MOVERS = readUnexplainedMovers()
// And, by name, a storm under a live GDACS Orange or Red alert that no story
// here has reported (`lib/data-gaps.js`): on 2026-10-16 two such cyclones,
// Champi near Guam and Simon off Mexico, had not one report in three days of
// feeds. "Typhoon Champi", never the bare name, which is a person's too.
const STORMS = readDataGaps().filter((g) => g.kind === 'hazard' && g.name)

async function fetchTrackedArticles() {
  try {
    return await queryArticles({
      articlesSortBy: 'date',
      keyword: [...TRACKED_KEYWORDS, ...MOVERS.flatMap((m) => m.keyword ?? []), ...STORMS.flatMap((g) => g.keywords)],
      keywordOper: 'or',
      keywordLoc: 'title',
      // "gold" is also a medal and a film; the category filter is what keeps
      // the Asian Games out.
      categoryUri: INCLUDE_CATEGORIES,
      ignoreCategoryUri: EXCLUDE_CATEGORIES,
      sourceUri: CURATED_SOURCES,
    })
  } catch (e) {
    console.error(`Q6 tracked-series query failed, continuing without it: ${e.message}`)
    return []
  }
}

/** A query that may fail without costing the cycle the others. */
const soft = (name, params) => queryArticles(params).catch((e) => {
  console.error(`⚠ NewsAPI ${name} query failed, continuing without it: ${redact(e.message, API_KEY)}`)
  return []
})

// Q7: The economy and technology desks by themselves (3 tokens). Why, and
// which of it gets a slot, is `lib/desk-feed.js`. Fail-soft like Q6, each
// query on its own.
async function fetchDesks() {
  const [tech, economy, wide] = await Promise.all([
    soft('technology', { articlesSortBy: 'date', sourceUri: TECH_OUTLETS }),
    soft('economy', { articlesSortBy: 'date', sourceUri: ECONOMY_OUTLETS, categoryUri: ['news/Business'] }),
    // What the leading outlets ran that belongs to an event, so that others have it too.
    soft('business and technology', {
      articlesSortBy: 'sourceImportance',
      eventFilter: 'skipArticlesWithoutEvent',
      categoryUri: ['news/Business', 'news/Technology'],
      ignoreCategoryUri: [...EXCLUDE_CATEGORIES, 'news/Politics'],
    }),
  ])
  return { tech, economy, wide }
}

/** Q8: The groups of outlets that print little (`OUTLET_GROUPS`, a token each). */
const groupQuery = (name) => ({ articlesSortBy: 'date', ignoreCategoryUri: EXCLUDE_CATEGORIES, ...OUTLET_GROUPS[name] })
async function fetchGroups() {
  const names = Object.keys(OUTLET_GROUPS)
  /** @type {Record<string, any[]>} */
  const got = Object.fromEntries(names.map((name) => [name, []]))
  await runWithConcurrency(names, 3, async (name) => {
    got[name] = await soft(name, groupQuery(name))
  })
  return got
}

/**
 * The next pages of the searches whose newest hundred do not reach back to the
 * cycle before (`leavesGap`), a token each and at most `pages` of them. Added
 * to `answers`; returns how many each search was given.
 *
 * @param {Record<string, any[]>} answers
 * @param {number} pages
 */
async function readOn(answers, pages) {
  const queries = { curated: CURATED_QUERY, reader: READER_QUERY, 'muslim-world': groupQuery('muslim-world') }
  /** @type {Record<string, number>} */
  const read = {}
  let left = pages
  for (let page = 2; left > 0; page++) {
    const open = Object.keys(queries).filter((name) => leavesGap(answers[name].slice((page - 2) * 100), Date.now())).slice(0, left)
    if (open.length === 0) break
    left -= open.length
    await Promise.all(open.map(async (name) => {
      read[name] = (read[name] ?? 0) + 1
      answers[name] = [...answers[name], ...await soft(`${name}, page ${page}`, { ...queries[name], articlesPage: page })]
    }))
  }
  return read
}

/**
 * The text of the articles that events with none of their own were titled
 * from, by event. A plain page fetch each: no token. An event already covered,
 * or whose article is past any age the pool reaches, is not worth the page.
 *
 * @param {any[]} events
 * @param {Parameters<typeof eventCoveredRecently>[1]} dedupCtx
 */
async function readInfoPages(events, dedupCtx) {
  const wanted = events.flatMap((event) => {
    const info = infoArticleOf(event)
    if (!info || eventCoveredRecently(event.uri, dedupCtx)) return []
    return isFreshFeedItem(info.dateTimePub || info.dateTime, Date.now(), MAX_WIDENED_AGE_MS) ? [{ uri: event.uri, url: info.url }] : []
  })
  /** @type {Map<string, { text: string | null, image: string | null }>} */
  const pages = new Map()
  await runWithConcurrency(wanted, 8, async ({ uri, url }) => {
    const page = await fetchSourcePage(url)
    if (page) pages.set(uri, page)
  })
  const linked = events.filter((e) => infoArticleOf(e)).length
  console.error(`Events with no article: ${events.length}, ${linked} with an info article, ${wanted.length} fresh and uncovered, ${[...pages.values()].filter((p) => p.text).length} read`)
  return pages
}

// Pick the most specific/arresting headline from a panel.
// Wire headlines are flat ("EU says deal will apply May 1").
// Non-wire headlines are specific ("Lebanon expels Iran's ambassador").
// Prefer shorter, punchier titles with numbers or named actors.
function bestTitle(articles, fallback) {
  if (!articles.length) return fallback
  const scored = articles.map(a => {
    const t = a.title || ''
    let score = 0
    // Shorter titles tend to be punchier
    if (t.length < 70) score += 2
    if (t.length < 50) score += 2
    // Numbers are specific
    if (/\d/.test(t)) score += 1
    // Quotes suggest a named actor
    if (/['"\u2018\u201C]/.test(t)) score += 1
    // Colon/dash often means explanatory wire headline — penalize
    if (/[:,] /.test(t) && t.length > 60) score -= 1
    // "says", "announces", "declares" suggest wire framing
    if (/\b(says|announces|according)\b/i.test(t)) score -= 1
    return { title: t, score }
  })
  scored.sort((a, b) => b.score - a.score)
  return scored[0].title || fallback
}

/**
 * What the account has used of the month's tokens, by the provider's own
 * count; the sum above is this script's. The question is free.
 *
 * @returns {Promise<{ used: number, of: number } | null>}
 */
async function monthCount() {
  try {
    const res = await fetch(`${API_BASE}/usage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apiKey: API_KEY }),
      signal: AbortSignal.timeout(10_000),
    })
    const { usedTokens, availableTokens } = /** @type {any} */ (await res.json())
    return Number.isFinite(usedTokens) ? { used: usedTokens, of: availableTokens } : null
  } catch (e) {
    console.error(`NewsAPI this month: not said (${redact(e.message, API_KEY)})`)
    return null
  }
}

// ── Main ────────────────────────────────────────────────────────────

async function main() {
  console.error('Fetching from NewsAPI.ai...')

  const month = await monthCount()
  const mayUse = allowance(month, Date.now())
  const plan = planOf(mayUse)
  console.error(`Token plan: at most ${mayUse} this cycle, ${cyclesLeft(Date.now())} cycles left in the month. ${SEARCHES} for the searches, ${plan.pages} for further pages, ${plan.panels} for events, ${plan.looks} for after the selection`)

  // The feed itself (5+1+1+1 = 8 tokens), side by side.
  const [events, reader, curated, broad] = await Promise.all([
    fetchEvents(),
    queryArticles(READER_QUERY),
    queryArticles(CURATED_QUERY),
    fetchBroadArticles(),
  ])
  // Q6 runs after them, never beside them (1 token). Five at once is the
  // API's ceiling: as a sixth parallel request it drew a 429 on the first
  // real run — and on Q4, not on itself, so its own catch could not contain
  // it and the cycle would have gone RSS-only.
  const trackedArticles = await fetchTrackedArticles()
  const desks = await fetchDesks()
  const outletGroups = await fetchGroups()

  /** @type {Record<string, any[]>} */
  const answers = { reader, curated, broad, tracked: trackedArticles, ...desks, ...outletGroups }
  const pages = await readOn(answers, plan.pages)

  console.error(`Searches: ${events.length} events, ${Object.entries(answers).map(([name, l]) => `${l.length} ${name}${pages[name] ? ` (${1 + pages[name]} pages)` : ''}`).join(', ')}`)

  // Annotate all articles with country codes. Tracked articles join the pool,
  // so one about an event already in Q1 lands in that event's panel.
  const trackedUris = new Set(trackedArticles.map(a => a.uri))
  const allArticles = Object.values(answers).flat()
  // What each query gave, and which one had an article first: what its tokens
  // bought that the queries before it had not (`lib/supply.js`).
  /** @type {Record<string, { tokens: number, got: number }>} */
  const asked = { events: { tokens: 5, got: events.length } }
  for (const [name, articles] of Object.entries(answers)) asked[name] = { tokens: 1 + (pages[name] ?? 0), got: articles.length }
  const firstHadBy = new Map(Object.entries(answers).reverse().flatMap(([name, articles]) => articles.map(a => /** @type {const} */ ([a.url, name]))))
  const seen = new Set()
  const dedupedArticles = []
  for (const a of allArticles) {
    if (seen.has(a.uri)) continue
    seen.add(a.uri)
    a._sourceCountry = countryOf(a.source?.location)
    dedupedArticles.push(a)
  }

  console.error(`Deduped articles: ${dedupedArticles.length}`)

  // Index articles by eventUri
  const articlesByEvent = new Map()
  const standaloneArticles = []
  for (const a of dedupedArticles) {
    if (a.eventUri) {
      if (!articlesByEvent.has(a.eventUri)) articlesByEvent.set(a.eventUri, [])
      articlesByEvent.get(a.eventUri).push(a)
    } else {
      standaloneArticles.push(a)
    }
  }

  // Per-event fetch: directly fetch 15 diverse articles for up to 3 events.
  // This guarantees multi-source panels — the Q2-Q5 matching often misses.
  // Cost: 1 token per event, as many as the cycle's plan has (`lib/token-plan.js`).
  //
  // **Only events we have not already covered.** This took the top 8 by
  // coverage, which are mostly running stories already in the ledger; the
  // prefilter then drops them by eventUri (layer 3 of wouldDedup), so the
  // panel never reached the writer — 6 of 8 on 2026-09-25, with the same
  // events re-bought every cycle. The budget now walks down the list past
  // covered events, so the same tokens buy panels for stories we can still
  // run. `eventCoveredRecently` is prefilter's own test, with prefilter's own
  // window (`PREFILTER_WINDOW_MS`).
  //
  // "Covered" lasts as long as the ledger remembers the story, which is six
  // cycles and not that window's seven days (`LEDGER_LIFE_CYCLES`): an event
  // published on 2026-10-06 at 10:01 was skipped here for six cycles and
  // bought again at 18:04 and 22:04 the next day. 327 purchases for 169
  // events over the 41 cycles from 09-30 to 10-09.
  //
  // More are kept for after the selection, where each one goes to a story that
  // will be written (`lib/second-look.js`).
  const PER_EVENT_CONCURRENCY = 4
  // What is already covered decides which panels are worth a token, and only
  // that. If it cannot be read (`loadRecentArticles` now throws where it gave
  // an empty list) no event is skipped as covered, the same eight calls at
  // most are made, and the feed is not lost over an enrichment's bookkeeping.
  /** @type {Parameters<typeof eventCoveredRecently>[1]} */
  let dedupCtx = { ledgerEventUris: new Map(), recentSlugs: [] }
  /** @type {ReturnType<typeof loadDedupContext> | null} */
  let fullCtx = null
  try {
    fullCtx = loadDedupContext(PREFILTER_WINDOW_MS)
    dedupCtx = fullCtx
  } catch (e) {
    console.error(`⚠ per-event fetch: what is already covered could not be read (${e.message}), so no event is skipped as covered`)
  }
  let perEventFetched = 0
  let perEventCalls = 0
  const perEventLog = []
  // Which events to buy is decided before any call — it depends on coverage
  // and Q1–Q5's counts, never on what a per-event call returns — so the calls
  // run together and merge in scan order, which keeps `seen` and the log
  // exactly as the serial loop had them. Four at once: five is the API's
  // ceiling (see Q6 above).
  const bought = eventsToBuy(events, {
    budget: plan.panels,
    articlesOf: uri => articlesByEvent.get(uri) || [],
    // The prefilter's own test, asked before the token and not after it.
    repeats: (event, articles) => {
      const covered = eventCoveredRecently(event.uri, dedupCtx)
      if (covered) return `covered by ${covered}`
      const title = event.title?.eng || ''
      if (!fullCtx || !title) return null
      const hit = wouldDedup({
        title,
        suggestedSlug: slugify(title, event.eventDate || TODAY),
        link: infoArticleOf(event)?.url,
        pubDate: [...articles, infoArticleOf(event)].map(a => a?.dateTimePub || a?.dateTime).filter(Boolean).sort().at(-1),
        sources: articles.map(a => ({ name: sourceName(a), url: a.url })),
        eventUri: event.uri,
      }, fullCtx)
      return hit.deduped ? `covered by ${hit.match} (${hit.reason})` : null
    },
  })
  perEventLog.push(...bought.skipped.map(e => ({ ...e, tokens: 0 })))
  const targets = bought.targets.map(e => {
    /** @type {typeof e & { returned: number, tokens: number, error?: string, saw?: string }} */
    const log = { ...e, returned: 0, tokens: 1 }
    perEventLog.push(log)
    return { uri: e.uri, log, data: null }
  })

  await runWithConcurrency(targets, PER_EVENT_CONCURRENCY, async (t) => {
    // Fetch articles for this event (skip info/redirect check — saves 1 token per event;
    // if the URI was redirected the query returns empty and we move on).
    // Fail-soft: a panel is an enrichment, and one failed call used to throw
    // out of main() and cost the cycle every API story.
    try {
      t.data = await apiPost('event/getEvent', eventArticles(t.uri), 'perEvent')
    } catch (e) {
      t.log.error = e.message
    }
  })
  perEventCalls = targets.length
  asked.panel = { tokens: perEventCalls, got: 0 }

  for (const { uri, log, data } of targets) {
    // A call that failed has its error on the line already. One that answered
    // with no list of articles says what it held: a redirected event "returns
    // empty and we move on", and nothing recorded what empty looked like.
    const { results: fetchedArts, saw } = data ? resultsAt(data, [uri, 'articles', 'results']) : { results: [], saw: undefined }
    if (saw) log.saw = redact(saw, API_KEY)
    log.returned = fetchedArts.length
    asked.panel.got += fetchedArts.length
    if (fetchedArts.length > 0) {
      // Annotate and add to the event's article pool
      for (const a of fetchedArts) {
        if (seen.has(a.uri)) continue
        seen.add(a.uri)
        if (!firstHadBy.has(a.url)) firstHadBy.set(a.url, 'panel')
        a._sourceCountry = countryOf(a.source?.location)
        if (!articlesByEvent.has(uri)) articlesByEvent.set(uri, [])
        articlesByEvent.get(uri).push(a)
      }
      perEventFetched++
    }
  }
  console.error(`Per-event fetch: enriched ${perEventFetched}/${perEventCalls} uncovered events (${perEventLog.filter(e => e.skipped?.startsWith('covered')).length} already-covered skipped)`)
  // Per-event detail log — one line per event so experiments can audit waste/yield
  for (const e of perEventLog) {
    const tail = e.skipped ? `skipped=${e.skipped}` : e.error ? `error=${e.error}` : `returned=${e.returned}${e.saw ? ` saw="${e.saw}"` : ''}`
    console.error(`  per-event ${e.uri} cov=${e.cov||0} preCount=${e.preCount} tokens=${e.tokens} ${tail}`)
  }

  const infoPages = await readInfoPages(events.filter((e) => !articlesByEvent.get(e.uri)?.length), dedupCtx)

  // Build stories: merge events with their matched articles
  const stories = []
  const usedEventUris = new Set()
  let livePanels = 0

  for (const event of events) {
    const uri = event.uri
    const matchedArticles = articlesByEvent.get(uri) || []
    const title = event.title?.eng || ''
    const totalArticles = event.totalArticleCount || 0
    const eventLoc = event.location || null
    const eventConcepts = (event.concepts || [])
      .sort((a, b) => (b.score || 0) - (a.score || 0))
      .slice(0, 8)
      .map(c => c.uri ? { label: c.label?.eng, uri: c.uri } : c.label?.eng)
      .filter(Boolean)
    const eventDate = event.eventDate || new Date().toISOString().slice(0, 10)
    const eventCategories = event.categories || []

    usedEventUris.add(uri)

    if (matchedArticles.length === 0) {
      // Event with no matched articles: the article its title came from, with
      // the text of its page, is a writable single-source story. Without that
      // text it stays a headline, and merge-feeds.js drops it.
      const medoid = infoArticleOf(event)
      const page = infoPages.get(uri)
      const medoidSources = medoid && page?.text ? [toSource({ ...medoid, body: page.text, image: medoid.image || page.image })] : []
      stories.push({
        title,
        description: event.summary?.eng || (page?.text || '').slice(0, 300),
        link: medoid?.url || '',
        pubDate: medoid?.dateTimePub || medoid?.dateTime || `${eventDate}T00:00:00Z`,
        category: mapCategory(eventCategories),
        // By `sourceName`, like every other story: this one named the outlet
        // itself, so a nature.com paper here was "Nature" whatever its journal.
        source: sourceName(medoid),
        suggestedSlug: slugify(title, eventDate),
        eventUri: uri,
        eventDate: eventDate,
        eventCoverage: totalArticles,
        socialScore: event.socialScore ?? null,
        sources: medoidSources,
        concepts: eventConcepts,
        location: eventLoc?.label?.eng || null,
        sentiment: null,
        origin: 'api',
      })
      continue
    }

    // Assemble diverse source panel
    const { panel, fresh } = livePanel(matchedArticles, (list) => assembleSourcePanel(list, eventLoc))
    const primary = panel[0]
    if (fresh > 0) livePanels++
    const concepts = eventConcepts.length > 0 ? eventConcepts : extractConcepts(panel)
    const location = eventLoc?.label?.eng || primary.location?.label?.eng || null

    const storyTitle = panel.length > 1 ? bestTitle(fresh > 0 ? panel.slice(0, fresh) : panel, primary.title || title) : (primary.title || title)
    // Where an event's story departs from an article's own (`storyFrom`): the
    // event dates and files it when the article does not, and counts it.
    stories.push(storyFrom(primary, panel, {
      title: storyTitle,
      pubDate: primary.dateTimePub || primary.dateTime || `${eventDate}T00:00:00Z`,
      eventDate,
      category: mapCategory(primary.categories || eventCategories),
      suggestedSlug: slugify(storyTitle, primary.dateTimePub || eventDate),
      eventUri: uri,
      eventCoverage: totalArticles,
      socialScore: event.socialScore ?? null,
      concepts,
      location,
    }))
  }

  const ofEvents = new Set(stories)

  // Sort: events with matched articles first (by coverage), then headline-only events
  stories.sort((a, b) => {
    const aHas = a.sources.length > 0 ? 1 : 0
    const bHas = b.sources.length > 0 ? 1 : 0
    if (aHas !== bHas) return bHas - aHas
    return (b.eventCoverage || 0) - (a.eventCoverage || 0)
  })

  // Add standalone + unmatched articles — prioritize niche/specialist sources
  // These are the science, tech, and specialist stories that don't cluster into big events
  const NICHE_SOURCES = new Set([
    'statnews.com', 'newscientist.com', 'nature.com', 'arstechnica.com',
    'technologyreview.com', 'coindesk.com', 'carbonbrief.org', 'restofworld.org',
    'dailymaverick.co.za', 'premiumtimesng.com', 'dabangasudan.org',
    'en.mehrnews.com', 'tass.com', 'dawn.com',
  ])

  // Also include articles from Q2/Q3 that matched events but weren't in a panel
  const panelUris = new Set(stories.flatMap(s => s.sources.map(src => src.url)))

  // Stories about a charted series take their slots first: the standalone
  // pass below ranks by outlet, and would spend its 22 before reaching them.
  // One story a headline within this feed, on its first thirty characters.
  const sameHeadline = (title) => fingerprint(title, 30)
  const storyFingerprints = new Set(stories.map(s => sameHeadline(s.title)))
  const trackedGroups = pickTracked(dedupedArticles.filter(a => trackedUris.has(a.uri)), {
    usedEventUris,
    usedUrls: panelUris,
    maxAgeMs: MAX_FEED_AGE_MS,
    named: [...namedSeries(MOVERS), ...namedStorms(STORMS)],
  })
  let tracked = 0
  for (const group of trackedGroups) {
    const panel = group.length > 1 ? assembleSourcePanel(group, null) : group
    const primary = panel[0]
    const storyTitle = panel.length > 1 ? bestTitle(panel, primary.title) : primary.title
    const fp = sameHeadline(storyTitle)
    if (storyFingerprints.has(fp)) continue
    storyFingerprints.add(fp)
    for (const a of group) panelUris.add(a.url)
    stories.push(storyFrom(primary, panel, { title: storyTitle }))
    tracked++
  }
  console.error(`Tracked-series stories: ${tracked} (${trackedGroups.filter(g => g.length > 1).length} multi-source)`)
  if (MOVERS.length > 0) {
    console.error(`Unexplained movers asked for by name: ${MOVERS.map((m) => `${m.keyword ?? `${m.name} (not searched)`} ${m.pct > 0 ? '+' : ''}${m.pct}%`).join(', ')}`)
  }
  if (STORMS.length > 0) console.error(`Unreported storms asked for by name: ${STORMS.map((g) => g.name).join(', ')}`)
  const unmatched = dedupedArticles.filter(a =>
    !panelUris.has(a.url) && !standaloneArticles.includes(a)
  )

  // Niche sources first, then by source importance; what else decides who gets
  // a slot is `pickStandalone`. An event whose story came out with no source
  // is not a story yet, so an article about it may still be one.
  const sourcedEvents = new Set([
    ...stories.filter(s => s.sources.length > 0 && s.eventUri).map(s => s.eventUri),
    ...trackedGroups.flatMap(g => g.map(a => a.eventUri).filter(Boolean)),
  ])
  const picking = { byEvent: articlesByEvent, usedEventUris: sourcedEvents, fingerprints: storyFingerprints, fingerprintOf: sameHeadline }
  const candidates = [...standaloneArticles, ...unmatched]
  const own = ['tech', 'economy', 'wide', ...Object.keys(OUTLET_GROUPS)]
  // Of two searches with the same article, the one that takes its slots first has it.
  const queryOf = new Map(own.toReversed().flatMap(name => answers[name].map(a => [a.uri, name])))
  const { groups, untitled } = pickStandalone(candidates.filter(a => !queryOf.has(a.uri)), {
    ...picking,
    isNiche: a => NICHE_SOURCES.has(a.source?.uri || ''),
  })
  // The desks' and the groups' articles have slots of their own. In the ones above they would
  // stand behind every outlet with a higher rank.
  const ownGroups = []
  /** @type {Map<any, 'tech' | 'economy' | 'science'>} */
  const filedAs = new Map()
  for (const name of own) {
    for (const group of [...groups, ...ownGroups]) for (const a of group) if (a.eventUri) sourcedEvents.add(a.eventUri)
    const picked = pickStandalone(candidates.filter(a => queryOf.get(a.uri) === name && isDeskReport(a)), {
      ...picking,
      // What several outlets have goes first.
      isNiche: a => a.eventUri && (articlesByEvent.get(a.eventUri) || []).length > 1,
      slots: DESK_SLOTS,
    })
    ownGroups.push(...picked.groups)
    for (const g of picked.groups) {
      // Ars Technica and IEEE Spectrum report science too, and are told apart.
      if (name === 'tech' && mapCategory(g[0].categories) === 'science') continue
      const desk = filedBy(name, g[0].categories)
      if (desk) filedAs.set(g, desk)
    }
  }
  for (const group of [...groups, ...ownGroups]) {
    const [a] = group
    const filed = filedAs.has(group) ? { category: filedAs.get(group) } : {}
    if (group.length > 1) {
      const { panel, fresh } = livePanel(group, (list) => assembleSourcePanel(list, null))
      if (panel.length > 1) {
        stories.push(storyFrom(panel[0], panel, { ...filed, title: bestTitle(fresh > 0 ? panel.slice(0, fresh) : panel, a.title) }))
        continue
      }
    }
    // A panel of one. Three keys are as this story has always written them and
    // not as `storyFrom` would: its first five concepts by name and in the
    // API's order, its tone unrounded, and no divergence, which a lone article
    // cannot have. Its source now carries that tone, as a panel's sources do.
    stories.push(storyFrom(a, [a], {
      ...filed,
      concepts: (a.concepts || []).slice(0, 5).map(c => c.label?.eng || '').filter(Boolean),
      sentiment: a.sentiment,
      sentimentDivergence: undefined,
    }))
  }
  console.error(`Event panels led by an article under ${MAX_FEED_AGE_MS / 3_600_000} h: ${livePanels}; standalone stories: ${groups.length} (${groups.filter(g => g.length > 1).length} with sibling articles), ${ownGroups.length} more from the desks and the groups of outlets (${ownGroups.filter(g => g.length > 1).length})`)
  if (untitled > 0) console.error(`Standalone: ${untitled} article(s) with no title left out`)

  // Which queries a story came from: first the one that made it a story, then
  // those its sources came with.
  for (const s of stories) s.via = [...new Set([...(ofEvents.has(s) ? ['events'] : []), ...s.sources.map(src => firstHadBy.get(src.url)).filter(Boolean)])]

  const withSources = stories.filter(s => s.sources.length > 0).length
  const multiSource = stories.filter(s => s.sources.length > 1).length
  const output = {
    fetchedAt: new Date().toISOString(),
    events: events.length,
    tokens: tokenStats,
    asked,
    stories,
  }

  writeJson(OUTPUT, output)
  // Everything that was fetched, story or not. A pick that rests on one outlet
  // is looked for here before a token is spent on it (`enrich-selection.js`).
  writeJson(pathOf('feedArticles'), {
    fetchedAt: output.fetchedAt,
    looks: plan.looks,
    articles: [...new Map([...dedupedArticles, ...[...articlesByEvent.values()].flat()].map(a => [a.uri, a])).values()]
      .filter(a => (a.body || '').length >= 500 && isFreshFeedItem(a.dateTimePub || a.dateTime, Date.now(), MAX_WIDENED_AGE_MS))
      .map(({ title, url, body, dateTime, dateTimePub, source, sentiment, image }) => ({ title, url, body, dateTime, dateTimePub, source, sentiment, image })),
  }, { pretty: false })
  console.error(`Wrote ${stories.length} stories: ${withSources} with articles (${multiSource} multi-source), ${stories.length - withSources} headline-only`)
  console.error(`NewsAPI tokens this cycle: ~${tokenStats.estTokens} (events=${tokenStats.eventCalls}×5 articles=${tokenStats.articleCalls}×1 perEvent=${tokenStats.perEventCalls}×1 other=${tokenStats.otherCalls})`)
  const spent = await monthCount()
  if (spent) console.error(`NewsAPI this month: ${spent.used} of ${spent.of} tokens used`)
  console.log(`${stories.length} stories from ${events.length} events`)

  // Archive slim snapshot for backtest/replay (keeps 30 days).
  // Strip article bodies to keep snapshots small; story-level metadata is enough for filter experiments.
  try {
    const SNAP_DIR = 'content/.feed-snapshots'
    mkdirSync(SNAP_DIR, { recursive: true })
    const slim = {
      fetchedAt: output.fetchedAt,
      events: output.events,
      tokens: output.tokens,
      asked,
      stories: stories.map(s => ({
        title: s.title,
        pubDate: s.pubDate,
        eventDate: s.eventDate,
        socialScore: s.socialScore ?? null,
        category: s.category,
        source: s.source,
        suggestedSlug: s.suggestedSlug,
        eventUri: s.eventUri,
        eventCoverage: s.eventCoverage,
        sources: (s.sources || []).map(src => ({ name: src.name, url: src.url, country: src.country, importanceRank: src.importanceRank, image: src.image || null })),
        location: s.location,
        sentiment: s.sentiment,
        origin: s.origin,
        via: s.via,
      })),
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 16)
    const snapPath = `${SNAP_DIR}/${stamp}.json`
    writeJson(snapPath, slim, { pretty: false })
    // Rotate: keep last 30 days only
    const cutoff = Date.now() - 30 * 86400000
    for (const f of readdirSync(SNAP_DIR)) {
      try {
        const p = `${SNAP_DIR}/${f}`
        if (statSync(p).mtimeMs < cutoff) unlinkSync(p)
      } catch {}
    }
  } catch (e) {
    console.error(`snapshot archive failed: ${e.message}`)
  }
}

main().catch(e => { console.error(e); process.exit(1) })
