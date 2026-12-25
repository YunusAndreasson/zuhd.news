// Polymarket (Gamma API) fetcher.
// Docs: https://docs.polymarket.com/developers/gamma-markets-api/overview
// No auth, no cost. We fetch the top *events* by 24h volume, drop the ones
// whose tags say they are sport or a price ladder, then pull a price history
// for each surviving market.
//
// It read `/markets` until 2026-08-29, and filtered on `m.category` against an
// eight-entry allow-list. **That field is `undefined` on every row the endpoint
// returns** — probed live: 60 markets, 0 with a category — so the allow-list had
// never matched anything and the entire filter was the keyword regex below,
// applied to a pool that is roughly four-fifths football, baseball and esports.
// Measured: 60 fetched, 3 distinct events kept, which is why the app's outlook
// column was two cards deep.
//
// `/events` is the same data one level up and it carries the taxonomy
// `category` was supposed to be — `sports`, `esports`, `games`, `politics`,
// `geopolitics`, `economic-policy` — with the markets nested inside, their
// `clobTokenIds` intact. So the filter became a short list of tags we drop
// rather than a long list of words we hope to see, and the event-level dedupe
// below stopped being an inference. Same probe after: 60 events, 18 kept,
// including the Strait of Hormuz and Bab el-Mandeb markets — questions about
// the exact waterways the shipping column already charts, which the keyword
// list had been dropping because "hormuz" was not one of its words.
//
// This fetcher returns dynamic IndicatorDef-compatible objects (one per top
// market) so the orchestrator can treat them the same as static FRED/OER
// indicators.
//
// Selection is sticky (2026-09-04). It re-rolled the whole deck by 24h volume
// on every cycle, five times a day, while the desk narrates at 04:00 and
// `--new-only` in between: cycle N's newcomers were narrated after cycle N's
// build and gone by cycle N+1's. Measured on the live payload: 12 of 76
// `analysis.json` paragraphs keyed to markets no longer shipped, the Strait of
// Hormuz market narrated but absent — so the app's strait-odds join matched
// nothing — and a market that entered with no `standing` dropped by the app.
// `orderCandidates` keeps yesterday's markets while they remain eligible and
// fills vacancies by volume; see it for the tiers and the cap. `pickOutcome`
// keeps the same outcome standing for an event, which is where the stickiness
// has to start: an incumbent is a market, and the pick is made per event.

import { randomUUID } from 'node:crypto'
import { runWithConcurrency } from '../concurrency.js'
import { CC_TO_TOPOJSON_NAME } from '../../../shared/countries/iso.ts'
import { claudeArgs, claudeFailure, parseClaudeText, spawnClaude } from '../claude-envelope.js'
import { sha1Hex } from '../hash.js'
import { fetchJson } from '../http.js'
import { modelFor } from '../models.js'
import { dayLabel, isoDay } from '../period.js'

const GAMMA_BASE = 'https://gamma-api.polymarket.com'
// The CLOB's own price history was retired in December 2026: every call to
// clob.polymarket.com/prices-history answers 410 and names this one instead.
const HISTORY_URL = 'https://data-api.polymarket.com/v2/prices-history'

const TOP_N = 20

/**
 * How many of the `TOP_N` slots incumbents may hold. Below `TOP_N`, so a
 * full deck of still-eligible markets can never freeze out a newcomer: the
 * lowest-volume incumbents beyond the cap are ranked last and fall to the
 * cut. The live deck runs 15/20 after the decided/expiry filters, so this
 * rarely bites; it is the guarantee, not the common path.
 */
const INCUMBENT_CAP = TOP_N - 3

/**
 * Subjects the shipping and outlook columns join on. `straitOdds` in the app
 * matches a strait's name inside the question and prints the market's odds
 * on the strait's card, and the writer's indicator attach reads the same
 * rows — so a market about a waterway or the oil price is worth a slot ahead
 * of a plain-volume newcomer. Never ahead of an incumbent: pinning is for
 * getting in, not for staying. Waterway and oil terms only; a `fed` term
 * would put every Fed variant ahead of every other newcomer.
 */
export const PIN_TITLE_RE =
  /\b(strait|hormuz|bab el-mandeb|suez|panama canal|opec|brent|crude oil)\b/i

/**
 * Order the eligible markets for the `TOP_N` cut. Pure, so it has a test.
 *
 * Three tiers — incumbents still present and still eligible, then pinned
 * subjects, then the rest — each by 24h volume, ties in input order. Incumbents
 * beyond `incumbentCap` drop to the very end. The caller slices to `TOP_N`, so
 * a demoted incumbent still fills a slot nothing newer wanted.
 *
 * Zero extra API calls: incumbency is decided from the previous snapshot the
 * orchestrator already has and the top-60 response this cycle already made.
 * An incumbent that has fallen out of the top 60 is simply gone — the log line
 * in `fetchPolymarketTop` says how many, which is the number to watch.
 *
 * **A contract drawn under a story comes before all of them** (`chartedSlugs`)
 * and is never demoted by the cap: when its row leaves the deck the app draws
 * nothing under that story, and of the 62 contracts held over ten days 26
 * were held for one.
 *
 * @param {Array<{ slug?: string, question?: string, title?: string, volume24hr?: unknown }>} candidates
 * @param {Set<string>} incumbentSlugs
 * @param {RegExp} [pinRe]
 * @param {number} [incumbentCap]
 * @param {Set<string>} [chartedSlugs] incumbents an article's `chart:` names
 */
export function orderCandidates(
  candidates,
  incumbentSlugs,
  pinRe = PIN_TITLE_RE,
  incumbentCap = INCUMBENT_CAP,
  chartedSlugs = new Set(),
) {
  const tier = (m) =>
    chartedSlugs.has(m.slug) ? -1 : incumbentSlugs.has(m.slug) ? 0 : pinRe.test(m.question || m.title || '') ? 1 : 2
  const ranked = candidates
    .map((m, i) => ({ m, t: tier(m), v: Number(m.volume24hr) || 0, i }))
    .sort((a, b) => a.t - b.t || b.v - a.v || a.i - b.i)
  const head = []
  const overflow = []
  // A charted contract holds one of the incumbents' slots: it is one.
  let kept = 0
  for (const x of ranked) {
    if (x.t === 0 && kept >= incumbentCap) overflow.push(x)
    else {
      if (x.t <= 0) kept++
      head.push(x)
    }
  }
  return [...head, ...overflow].map((x) => x.m)
}

/**
 * The deck: the ordered candidates taken in turn until `limit` of them have a
 * row. `rowFor` is the only thing here that reaches the network, so this has
 * a test.
 *
 * The cut to `TOP_N` was made first and the rows asked for after it. A market
 * with too short a history, or a line already decided, left its slot empty
 * while eligible candidates stood behind the cut: 22 eligible, 20 cut and 19
 * rows on 2026-10-09. The cut is on rows now, and a candidate past it is
 * asked for a history only when one before it had none to give.
 *
 * @template M, R
 * @param {M[]} ordered
 * @param {number} limit
 * @param {(m: M) => Promise<R | null>} rowFor
 * @returns {Promise<{ rows: R[], tried: number }>}
 */
export async function takeRows(ordered, limit, rowFor) {
  const rows = []
  let tried = 0
  for (const m of ordered) {
    if (rows.length >= limit) break
    tried++
    const row = await rowFor(m)
    if (row) rows.push(row)
  }
  return { rows, tried }
}

// Minimum daily points to chart usefully — a 2-point line is just a slope.
const MIN_HISTORY_POINTS = 5

// "Decided" filter: a market whose tail sits within ±DECIDED_BAND of an
// extreme is informationally dead — the chart is a flat line. We check the
// last DECIDED_TAIL_FRACTION of points.
const DECIDED_BAND = 3   // percentage points
const DECIDED_TAIL_FRACTION = 1 / 3
/** The same band on a last-trade price, which runs 0 to 1: one number, where
 *  `0.03` and `0.97` were spelled beside it. */
const UNDECIDED_FROM = DECIDED_BAND / 100
const UNDECIDED_TO = (100 - DECIDED_BAND) / 100

/**
 * The tags that disqualify an event, each for its own reason. Editorial, and
 * kept short on purpose — this is a drop list, so anything not named here is
 * admitted, and the cost of a missing entry is one odd card rather than a
 * whole subject going dark. That asymmetry is the entire argument for
 * inverting the old allow-list.
 *
 *   sports/esports/games  — four-fifths of the volume-ranked pool, and none of
 *                           it is news. This is the one doing the real work.
 *   pop-culture           — the "how many times will X tweet" ladders.
 *   hit-price/multi-strikes — a price-target ladder on bitcoin, ether or WTI.
 *                           We publish those three as actual price series; a
 *                           market on where one lands by Friday is a worse
 *                           reading of a thing we already chart properly.
 */
const DROP_TAGS = new Set([
  'sports',
  'esports',
  'games',
  'pop-culture',
  'hit-price',
  'multi-strikes',
])

/** A second net under the tags, for a market whose event was tagged loosely.
 *  Kept from the pre-`/events` filter, where it was the only thing working. */
const DROP_TITLE_RE = /\b(nfl|nba|mlb|nhl|ncaa|super bowl|world cup|uefa|oscars|grammy|emmy|dogecoin|shiba|pepe|bitcoin price|ethereum price|eth price)\b/i

/**
 * The one outcome that stands for an event, or null when none is live. Pure,
 * so it has a test.
 *
 * An event is a question and its markets are that question's outcomes:
 * "Presidential Election Winner 2028" carries several hundred of them, one
 * per candidate. Flattening them all produced 627 markets from 12 events, and
 * the `slice(TOP_N)` in `fetchPolymarketTop` then cut *inside* the first two
 * events, so widening the filter made the output smaller rather than larger.
 * One per event, chosen before the history calls, costs no call per outcome.
 *
 * **The outcome the deck already carries, while it is live.** The pick was
 * the highest 24h volume alone, made before `orderCandidates` could see who
 * the incumbents were, so the selection was sticky by event and re-rolled
 * inside each one. Of the 292 times an event was in the day's last snapshot
 * on two consecutive days (2026-09-09 to 10-09), 116 changed outcome, and 114
 * of the outcomes replaced were still undecided and inside their date:
 * Brazil's election alternated between Lula and Flávio Bolsonaro almost
 * daily. Each change is a new id, label and line, and the paragraph written
 * for the old one orphaned, which is what the sticky selection exists to
 * stop. 124 ids for 82 events in that month, and 121 of the dispatch's 140
 * contract paragraphs keyed to markets the payload no longer shipped.
 *
 * Otherwise the highest 24h volume. `lastTradePrice` comes free on this
 * payload, so skipping a 2% long-shot to reach the outcome people are
 * actually trading costs nothing, and volume alone would hand a 500-candidate
 * election its noisiest row.
 *
 * **Live is three tests, and `active` and `closed` are not the one for
 * expiry: the API says so.** A market whose deadline has passed keeps
 * `active: true, closed: false` until UMA resolves it, which can take months.
 * Probed live: *"Will Adanech Abiebie be the next Prime Minister of
 * Ethiopia?"* carried `endDate: 2026-06-01`, two months gone, alongside both
 * flags saying it was live, and on the rail *"US x Iran Effective Ceasefire by
 * July 31"* sat at 62% four days after July 31. A probability on a question
 * whose date has passed is not a forecast; it is the last price before
 * everyone stopped caring. The source's own `endDate` is the test, the
 * event's where the market omits one (a nested market does not always carry
 * it), and a market with neither is kept: an open-ended market is a real
 * thing, and dropping one for a missing field would be reading absence as
 * expiry.
 *
 * All three are asked of every outcome here, where they were asked of the
 * pick alone: an event whose most-traded outcome had closed or run past its
 * date was dropped whole, and now falls to its next live one. It is also what
 * lets an incumbent be preferred: one that has expired is not held over a
 * live sibling.
 *
 * @param {{ markets?: any[], endDate?: string | null }} ev
 * @param {Set<string>} [incumbentSlugs] the previous snapshot's market slugs
 * @param {number} [now]
 * @returns {any | null}
 */
export function pickOutcome(ev, incumbentSlugs = new Set(), now = Date.now()) {
  const live = (ev.markets || [])
    .filter((m) => {
      const ltp = Number(m.lastTradePrice)
      return !Number.isFinite(ltp) || (ltp > UNDECIDED_FROM && ltp < UNDECIDED_TO)
    })
    .filter((m) => m.active && !m.closed)
    .filter((m) => {
      const end = Date.parse((m.endDate || ev.endDate) ?? m.endDateIso ?? '')
      return !Number.isFinite(end) || end >= now
    })
    .sort((a, b) => (Number(b.volume24hr) || 0) - (Number(a.volume24hr) || 0))
  return live.find((m) => incumbentSlugs.has(m.slug)) ?? live[0] ?? null
}

/**
 * The response's events as the markets that stand for them: tag-filtered, one
 * outcome each (`pickOutcome`). Pure, so it has a test.
 *
 * Each market is handed back with its parent event stitched into `events[0]`,
 * because that is where the rest of this file looks for the event slug it
 * builds the card URL from.
 *
 * `seen` is every market slug the response held, chosen or not. An incumbent
 * missing from it has left the top of the volume table; one that is in it and
 * not in `markets` was decided, closed, dated out or tagged away, and the log
 * line in `fetchPolymarketTop` tells the two apart.
 *
 * @param {any[]} events
 * @param {Set<string>} [incumbentSlugs]
 * @param {number} [now]
 * @returns {{ markets: any[], seen: Set<string>, droppedByTag: number, droppedNoneLive: number }}
 */
export function marketsFromEvents(events, incumbentSlugs = new Set(), now = Date.now()) {
  let droppedByTag = 0
  let droppedNoneLive = 0
  const markets = []
  /** @type {Set<string>} */
  const seen = new Set()
  for (const ev of events) {
    for (const m of ev.markets || []) if (m?.slug) seen.add(m.slug)

    const tags = (ev.tags || []).map((t) => String(t.slug || t.label || '').toLowerCase())
    if (tags.some((t) => DROP_TAGS.has(t))) {
      droppedByTag++
      continue
    }

    const pick = pickOutcome(ev, incumbentSlugs, now)
    if (!pick) {
      droppedNoneLive++
      continue
    }
    markets.push({
      ...pick,
      // The event's own date where the market omits one, as `pickOutcome` read it.
      endDate: pick.endDate || ev.endDate,
      events: [{ slug: ev.slug, title: ev.title }],
      _eventTags: ev.tags || [],
    })
  }
  return { markets, seen, droppedByTag, droppedNoneLive }
}

/**
 * Top events by 24h volume, as `marketsFromEvents` reads them.
 *
 * Gamma sorts on `order=volume24hr` (camelCase). The public docs spell it
 * `volume_24hr` and that form returns essentially-random results — confirmed
 * against the live API 2026-04. We over-fetch to leave headroom after the tag
 * and decided pruning.
 *
 * @param {number} limit
 * @param {Set<string>} incumbentSlugs
 */
async function fetchTopMarkets(limit, incumbentSlugs) {
  const url = new URL(`${GAMMA_BASE}/events`)
  url.searchParams.set('order', 'volume24hr')
  url.searchParams.set('ascending', 'false')
  url.searchParams.set('limit', String(limit * 3))
  url.searchParams.set('active', 'true')
  url.searchParams.set('closed', 'false')

  const data = await fetchJson(url, { timeoutMs: 10_000 })
  const events = Array.isArray(data) ? data : data.data || data.events || []

  const { markets, seen, droppedByTag, droppedNoneLive } = marketsFromEvents(events, incumbentSlugs)
  console.log(
    `  · polymarket: ${events.length} events — ${droppedByTag} dropped by tag, ` +
      `${droppedNoneLive} with no live outcome, ${markets.length} questions kept`,
  )
  return { markets, seen }
}

/** How many charted contracts are looked up by name in one run. Each is a request. */
const CHARTED_LOOKUPS = 6

/**
 * The contracts drawn under a story that the volume table no longer holds,
 * each asked for by its own slug and kept while it is still a live question
 * (`pickOutcome`'s test, on the one outcome).
 *
 * The deck is cut from the day's sixty busiest events, so a question a story
 * was written around leaves it the day trading moves elsewhere, with the
 * election it prices still three weeks off. `GET /markets?slug=` answers with
 * the market and its parent event; probed 2026-10-10.
 *
 * A lookup that fails costs that contract its fresh reading and nothing else:
 * the row last read stands for the story (`settledRows`, `lib/trends-carry.js`).
 *
 * @param {string[]} slugs
 * @param {number} [now]
 * @param {number} [cap] how many are asked for
 * @returns {Promise<any[]>} markets in `marketsFromEvents`' shape, the ones no
 *   longer a live question marked `_settled`
 */
async function lookUpMarkets(slugs, now = Date.now(), cap = CHARTED_LOOKUPS) {
  const markets = []
  for (const slug of slugs.slice(0, cap)) {
    try {
      const url = new URL(`${GAMMA_BASE}/markets`)
      url.searchParams.set('slug', slug)
      const data = await fetchJson(url, { timeoutMs: 10_000 })
      const m = (Array.isArray(data) ? data : []).find((x) => x?.slug === slug)
      const ev = m?.events?.[0]
      if (!m) continue
      const live = pickOutcome({ markets: [m], endDate: ev?.endDate }, new Set([slug]), now)
      markets.push({ ...m, _settled: !live, endDate: m.endDate || ev?.endDate, events: [{ slug: ev?.slug, title: ev?.title }], _eventTags: ev?.tags || [] })
    } catch (err) {
      console.error(`  ✗ polymarket charted ${slug}: ${err.message}`)
    }
  }
  return markets
}

/**
 * A month of daily prices for one outcome, oldest first, as `{ t, p }` (unix
 * seconds, probability 0–1): the shape the CLOB's retired endpoint gave.
 * `bucket_seconds` is the day; the last point is the price now. Younger
 * markets return fewer points; the caller filters those out.
 *
 * @param {string} clobTokenId
 * @returns {Promise<{ t: number, p: number }[]>}
 */
async function fetchPriceHistory(clobTokenId) {
  const url = new URL(HISTORY_URL)
  url.searchParams.set('token_id', clobTokenId)
  url.searchParams.set('interval', '1m')
  url.searchParams.set('bucket_seconds', '86400')

  const data = await fetchJson(url, { timeoutMs: 10_000 })
  return historyPoints(data)
}

/**
 * The data API's answer as the points the callers read.
 *
 * @param {unknown} data
 * @returns {{ t: number, p: number }[]}
 */
export function historyPoints(data) {
  const rows = /** @type {{ data?: unknown }} */ (data)?.data
  if (!Array.isArray(rows)) return []
  // One point a day, the day's last: the price now shares its day with that
  // day's bucket, and a chart's periods are days.
  /** @type {Map<string, { t: number, p: number }>} */
  const byDay = new Map()
  for (const r of rows) {
    if (!Number.isFinite(r?.timestamp) || !Number.isFinite(r?.price)) continue
    byDay.set(isoDay(r.timestamp * 1000), { t: r.timestamp, p: r.price })
  }
  return [...byDay.values()].sort((a, b) => a.t - b.t)
}

function sanitizeSlug(s) {
  return (s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48)
}

/**
 * The id each row of the deck ships under. Pure, so it has a test.
 *
 * `poly-` and the market's slug cut to 48 characters, which is every id on
 * disk. The cut is also where two markets become one. The Fed's "no change"
 * question has a slug per meeting and the month falls after the cut, so the
 * October and December meetings both shipped as
 * `poly-will-there-be-no-change-in-fed-interest-rates-af` in 9 of 41 cycles
 * (2026-10-01 to 10-09), at 83% and 21% on 10-02. Everything downstream keys
 * on the id: one dispatch paragraph for both, one `/api/entity/{id}.json`
 * written twice, and an article's `chart:` free to draw the other meeting.
 *
 * An incumbent keeps the id its row had in the previous snapshot, so no id
 * that is live changes and no paragraph is orphaned. A newcomer takes the cut
 * slug unless a row of this deck holds it, and then a 41-character head and
 * six hex characters of its whole slug's sha1: the same length, and its own
 * from the next cycle on, when it is an incumbent. The incumbents' ids are
 * set aside first, so a newcomer ranked above one cannot take its id. Two
 * incumbents on one id (a snapshot written before this) part the same way,
 * the first in deck order keeping it.
 *
 * @param {{ slug: string, incumbentId?: string | null }[]} deck in deck order
 * @returns {string[]} one id a row, in that order
 */
export function deckIds(deck) {
  const held = (d) => (typeof d.incumbentId === 'string' && d.incumbentId.startsWith('poly-') ? d.incumbentId : null)
  /** @type {Map<string, number>} id → the first row that held it */
  const holder = new Map()
  deck.forEach((d, i) => {
    const id = held(d)
    if (id && !holder.has(id)) holder.set(id, i)
  })
  const taken = new Set(holder.keys())
  return deck.map((d, i) => {
    const kept = held(d)
    if (kept && holder.get(kept) === i) return kept
    const slug = sanitizeSlug(d.slug)
    let id = `poly-${slug}`
    if (taken.has(id)) id = `poly-${slug.slice(0, 41).replace(/-$/, '')}-${sha1Hex(d.slug, 6)}`
    taken.add(id)
    return id
  })
}

/**
 * The header a title is asked to fit, in characters. The model is told this
 * number, and a title already inside it keeps its own words. The regex
 * fallback below cuts at its own, longer `TARGET`, and says why.
 */
const HEADER_CHARS = 42

/** Regex fallback — used only if Haiku fails. Strip "Will" prefix,
 *  collapse "U.S." → "US", ellipsis-truncate. Loses nuance on edge cases,
 *  which is why Haiku is the primary path. */
function shortenTitleRegex(raw) {
  if (!raw || typeof raw !== 'string') return 'Untitled market'
  // 52, not the original 42. The app gives each contract a whole card with a
  // two-line title, and the extra ten characters are what stop a question
  // being cut off mid-clause there. The web's odds rail trims further on its
  // own (`oddsShort` in `_map/markets.ts`), so the narrow surface is unaffected.
  const TARGET = 52
  const s = raw.trim()
    // The article is required, and that is the whole fix. Stripping a bare
    // "Will " turned "Will there be no change in Fed interest rates?" into
    // "there be no change in Fed interest rates" — which is not English, and
    // was shipping as a card title. "Will the US invade Iran?" → "US invade
    // Iran?" still reads as a headline, so that case keeps its shortening.
    .replace(/^Will\s+the\s+/i, '')
    .replace(/^the\s+U\.?S\.?\s+/i, 'US ')
    .replace(/\bU\.S\./g, 'US')
    .replace(/\s+/g, ' ')
  if (s.length <= TARGET) return s
  const cut = s.slice(0, TARGET - 1)
  const lastSpace = cut.lastIndexOf(' ')
  const head = lastSpace > TARGET - 15 ? cut.slice(0, lastSpace) : cut
  return `${head.replace(/[?.!,;:]+$/, '')}…`
}

/**
 * Is the model's shortened title still a title?
 *
 * The app gives every contract a whole card and prints this label as the
 * headline, so a label that is not English is a broken screen. Two of the
 * three live markets were shipping one:
 *
 *   "Will there be no change in Fed interest rates…?"
 *      → "there be no change in Fed interest rates…"
 *   "Will Alexandria Ocasio-Cortez win the 2028 US presidential election?"
 *      → "Alexandria Ocasio-Cortez win the 2028 US…"
 *
 * Both are the same mistake: the model dropped the fronted auxiliary and left
 * a subject with a bare infinitive. `shortenTitleRegex` already knows the rule
 * — a leading "Will" survives unless it is followed by "the", because "Will
 * the US invade Iran?" → "US invade Iran?" still reads as a headline and
 * "Will there be…" → "there be…" does not. This applies the same rule to the
 * model's answer, and falls back to the regex shortener when it fails.
 *
 * Cheap and worth it: the model is not asked again, the fallback is the code
 * path that already existed for a failed Haiku call, and the failure mode this
 * replaces was silent.
 */
export function isUsableShortTitle(raw, short) {
  if (typeof short !== 'string' || short.trim().length === 0) return false
  const s = short.trim()
  // A headline does not start in lower case. This alone catches the class;
  // the copy test below catches the rest of it.
  if (/^[a-z]/.test(s)) return false
  // The failure is the model *copying* the question with "Will" cut off, which
  // leaves the bare infinitive: "Alexandria Ocasio-Cortez win the 2028 US…".
  // So reject when the answer opens with the question's own first three words
  // after "Will". The first version of this rule rejected every answer that
  // did not start with "Will" — including the prompt's own examples ("Kevin
  // Warsh confirmed as Fed Chair?", "Sánchez Palomino wins Peru 2026?") — so
  // nearly every "Will <name> win …" market fell back to the regex and shipped
  // cut mid-phrase ("Will Gavin Newsom win the 2028 Democratic…").
  // Four words, not three: three is the whole of "Marine Le Pen", so a correct
  // "Marine Le Pen wins 2027 French election?" matched and was rejected, and the
  // market shipped the regex cut on every cycle it stayed in the deck. The
  // fourth word is the verb, which is the part a copy leaves bare.
  const words = (t) => t.toLowerCase().replace(/[?…]/g, '').split(/\s+/).filter(Boolean)
  const after = /^Will\s+(?!the\s)(.*)$/i.exec(raw.trim())
  if (after && !/^Will\b/i.test(s)) {
    const q = words(after[1])
    const n = Math.min(4, q.length)
    if (n >= 3 && words(s).slice(0, n).join(' ') === q.slice(0, n).join(' ')) return false
  }
  return true
}

/**
 * The shape every path out of the shortener returns, so a caller never has to
 * ask which one it got. The regex fallback cannot infer a country, and an empty
 * list is the truthful answer rather than a missing one.
 */
function fallbackLabels(titles) {
  return titles.map((t) => ({ label: shortenTitleRegex(t), countryTags: [] }))
}

/**
 * ISO-2 codes from an event's own tag slugs.
 *
 * Gamma tags an event with its subjects — `iran`, `france`, `brazil`,
 * `united-states` sit alongside `politics` and `oil` — so the countries a
 * question is about are in the payload before any model sees it. 23 of the 34
 * slugs observed on a live pull resolve straight off `CC_TO_TOPOJSON_NAME`, and
 * every non-country slug resolves to nothing, which is the failure mode we
 * want: an unresolvable tag matches no country rather than inventing one.
 *
 * This exists because the model call it backstops is slow and was being killed
 * on its timeout every run, taking every question's country tags with it. Tags
 * cannot see that a Fed market is about the US — its slugs are `fomc`,
 * `fed-rates`, `jerome-powell` — so the two are unioned rather than swapped:
 * this is the floor that survives a timeout, not a replacement.
 */
const TAG_SLUG_TO_CC = (() => {
  const slug = (x) => x.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const m = new Map()
  for (const [cc, name] of Object.entries(CC_TO_TOPOJSON_NAME)) m.set(slug(name), cc)
  // Genuine divergences between Polymarket's slug and Natural Earth's name
  // only — no identity entries, for the reason the trends payload's own
  // country-tag record gives: an alias that restates the name is dead weight
  // that reads as coverage.
  m.set('united-states', 'US')
  m.set('usa', 'US')
  m.set('uk', 'GB')
  m.set('britain', 'GB')
  m.set('uae', 'AE')
  m.set('south-korea', 'KR')
  m.set('north-korea', 'KP')
  return m
})()

function countriesFromEventTags(tags) {
  const out = []
  for (const raw of tags || []) {
    const cc = TAG_SLUG_TO_CC.get(String(raw.slug || raw.label || '').toLowerCase())
    if (cc && !out.includes(cc)) out.push(cc)
  }
  return out
}

/**
 * Keep only codes the map can actually resolve.
 *
 * A model asked for ISO-2 will occasionally answer `UK`, `EU`, `PS-GZ` or a
 * country's name in full, and an unresolvable tag is worse than no tag: it
 * looks like coverage and silently matches nothing. `CC_TO_TOPOJSON_NAME` is
 * the same table the map draws its countries from, so a code that survives this
 * is a code something on the page can key on.
 */
function validCodes(list) {
  if (!Array.isArray(list)) return []
  const out = []
  for (const raw of list) {
    if (typeof raw !== 'string') continue
    const cc = raw.trim().toUpperCase()
    if (CC_TO_TOPOJSON_NAME[cc] && !out.includes(cc)) out.push(cc)
  }
  return out
}

/** How many titles one call is asked for. Measured on Haiku: a chunk of 4
 *  landed in 25-35s and the whole 10-title batch took 98s, so the call scales
 *  worse than linearly in batch size. On Sonnet a chunk is 10-15s (62 chunks
 *  over the 41 cycles of 2026-10-01 to 10-09). */
const HAIKU_CHUNK = 4

/** How many of those run at once: four, so that a deck's newcomers (rarely
 *  more than sixteen now that selection is sticky) are one wave and cost one
 *  chunk's wall-clock. See the ceiling below for why a second wave matters. */
const HAIKU_CONCURRENCY = 4

// One chunk's ceiling. Measured, and it has been wrong twice: 40s held while a
// batch was 3 titles and died the moment the tag filter widened the deck; 60s
// held after chunking and then began SIGTERMing on 38% of cycles (Aug 22-30),
// costing every question its country tags to the regex fallback each time.
//
// Measured again 2026-08-30 with the ceiling lifted so nothing was killed:
// chunks of 4 titles took 22s, 33s and 33s, total 34.2s, 10/10 tagged. So the
// typical run is nowhere near 60s and the failures are a latency *tail*, not
// the norm — which is why raising the ceiling costs nothing on a normal cycle
// and only buys back the tail.
//
// 100s is sized against the stage, not picked round. `runWithConcurrency` runs
// HAIKU_CONCURRENCY chunks at a time, so wall time is (waves x ceiling), and
// the concurrency above is 4 so that sixteen new questions are a SINGLE wave.
// Worst case is then one ceiling, not two: the rest of the stage runs 40 to
// 75s (measured over 41 cycles) and 100s on top of it is inside the stage's
// `timeout 180`. Two waves at this ceiling would not be, which is the thing
// to re-check if HAIKU_CHUNK, HAIKU_CONCURRENCY or `TOP_N` moves: a deck with
// no incumbents at all is twenty new questions, five chunks, two waves.
//
// Overrun is not a publish risk: the stage's exit is logged and never acted
// on, so a blown stage costs that cycle's trends data and nothing else.
// Override with PM_HAIKU_TIMEOUT_MS.
const HAIKU_TIMEOUT_MS = Number(process.env.PM_HAIKU_TIMEOUT_MS) || 100_000

// Sonnet since 2026-09-29, though the names here still say Haiku. Measured on
// the same live deck of 12: Sonnet at low effort took 13-15s per chunk against
// Haiku's 26-47s, which is the latency tail the ceiling above keeps being
// resized for, and its labels read more naturally ("Flávio Bolsonaro wins
// Brazil 2026?" against "…wins 2026 Brazil?"). The 27% rejection rate that
// prompted the switch was mostly `isUsableShortTitle`, not the model; see there.
// An empty PM_TITLE_EFFORT drops the flag, which running this on Haiku 4.5 needs.
const TITLE_MODEL = modelFor('polymarketTitles')
const TITLE_EFFORT = process.env.PM_TITLE_EFFORT ?? 'low'

/**
 * Shorten and country-tag every title, in parallel chunks.
 *
 * One call for the whole batch was right when the deck was three questions.
 * Widening the tag filter took it to ten and the single call went from
 * comfortably inside its timeout to 98s — over the budget of the entire stage,
 * and killed at 40s every run, which silently cost every question its country
 * tags. Chunking trades one long call for three short concurrent ones and puts
 * the wall-clock back where it was.
 *
 * A chunk that fails degrades on its own: `shortenBatchViaHaiku` already falls
 * back to the regex form for the titles it was given, so one bad chunk costs
 * four labels rather than the deck's.
 */
export async function shortenTitlesViaHaiku(titles, spawn = spawnClaude) {
  if (titles.length <= HAIKU_CHUNK) return shortenBatchViaHaiku(titles, spawn)
  const chunks = []
  for (let i = 0; i < titles.length; i += HAIKU_CHUNK) chunks.push({ at: i, titles: titles.slice(i, i + HAIKU_CHUNK) })
  // `runWithConcurrency` resolves to nothing — it is a rate limiter, not a
  // `map` — so each chunk writes into its own slot. Order is the contract
  // here: the caller zips the result against `deduped` by index.
  const out = new Array(chunks.length)
  await runWithConcurrency(chunks, HAIKU_CONCURRENCY, async (chunk) => {
    out[chunk.at / HAIKU_CHUNK] = await shortenBatchViaHaiku(chunk.titles, spawn)
  })
  return out.flat()
}

/** The one prompt: shorten each title, and say which countries it is about. */
function titlePrompt(titles) {
  const items = titles.map((t, i) => `${i + 1}. ${t}`).join('\n')
  return `You are shortening prediction-market question titles so they fit as chart headers on a mobile phone.

Constraints per title:
- ≤${HEADER_CHARS} characters
- Preserve the question mark if the original is a yes/no
- Preserve the date horizon ("by 2027", "in 2026") if present — it is the market's whole point
- Drop only filler ("Will the ...", "U.S." → "US", passive voice)
- Keep proper names and countries intact
- Output must be natural, not abbreviated to gibberish

Examples:
  "Will the U.S. invade Iran before 2027?"              → "US invade Iran by 2027?"
  "Will Kevin Warsh be confirmed as Fed Chair?"         → "Kevin Warsh confirmed as Fed Chair?"
  "Will Roberto Sánchez Palomino win the 2026 Peruvian presidential election?" → "Sánchez Palomino wins Peru 2026?"

Titles to shorten:
${items}

Also identify which countries each question is *about* — the states whose
conduct or territory the market turns on, not every place mentioned in passing.
Use ISO 3166-1 alpha-2 codes. A question about the Fed is about US; a question
about an Israel-Iran ceasefire is about IL and IR; a question about Bitcoin is
about no country at all. Return an empty array when none applies — that is the
common case and guessing is worse than leaving it empty.

Return ONLY a JSON array, same order and same length as the input, of objects:
  [{"title": "US invade Iran by 2027?", "countries": ["US","IR"]}, ...]
No commentary, no markdown fences.`
}

/**
 * The model's answer as one label and its country tags a title. Throws when
 * the answer is not the array it was asked for.
 *
 * @param {string} text the envelope's result
 * @param {string[]} titles what was asked, in order
 */
function labelsFromAnswer(text, titles) {
  // Strip possible markdown fence + locate the JSON array
  const cleaned = String(text).replace(/^```(?:json)?\s*|\s*```$/g, '').trim()
  const start = cleaned.indexOf('[')
  const end = cleaned.lastIndexOf(']')
  if (start === -1 || end === -1) throw new Error('no JSON array in output')
  const arr = JSON.parse(cleaned.slice(start, end + 1))
  if (!Array.isArray(arr) || arr.length !== titles.length) {
    throw new Error(`expected ${titles.length} titles, got ${arr?.length}`)
  }
  return arr.map((row, i) => {
    // Tolerant of the older bare-string shape, because the model occasionally
    // answers the question it was asked last week rather than this one.
    const label = typeof row === 'string' ? row : row?.title
    return {
      label: typeof label === 'string' && label.length > 0 ? label : shortenTitleRegex(titles[i]),
      countryTags: validCodes(row?.countries),
    }
  })
}

/**
 * One call for one chunk of titles, through the shared argv and child
 * (`claudeArgs`, `spawnClaude`).
 *
 * `spawnClaude` and not a synchronous call: this runs inside
 * `runWithConcurrency`, which overlaps only work that yields. It was
 * `spawnSync` once, three "concurrent" chunks ran one after another, and
 * chunking made the stage slower than the single call it replaced (two
 * chunks, 80.6s, one of them killed).
 *
 * It spelled its own argv until 2026-10-09 and had drifted from the shared
 * one twice, in the ways that cost without failing: no isolation flags (105
 * MCP tools on every call, see `ISOLATION_FLAGS`), and no
 * `--exclude-dynamic-system-prompt-sections`, so the system prompt did not
 * cache from one chunk to the next.
 *
 * @param {string[]} titles
 * @param {typeof spawnClaude} spawn
 */
async function shortenBatchViaHaiku(titles, spawn) {
  if (titles.length === 0) return []
  // Timed, because this ceiling has now been wrong twice — 40s when the deck
  // widened, then 60s once chunking landed — and both times the evidence was a
  // silent regex fallback rather than a number anyone could read. "Timeouts are
  // measured, not guessed" needs the measurement to be in the log.
  const chunkStarted = Date.now()
  const elapsed = () => Math.round((Date.now() - chunkStarted) / 1000)
  const tmpId = randomUUID().slice(0, 8)

  const res = await spawn(claudeArgs(titlePrompt(titles), { model: TITLE_MODEL, effort: TITLE_EFFORT || null }), {
    timeout: HAIKU_TIMEOUT_MS,
    maxBuffer: 256 * 1024,
  })
  if (res.status !== 0) {
    console.error(
      `  ✗ polymarket-haiku ${tmpId}: ${claudeFailure(res, HAIKU_TIMEOUT_MS)} after ${elapsed()}s ` +
        `(${titles.length} titles) — falling back to regex`,
    )
    return fallbackLabels(titles)
  }
  console.error(`  · polymarket-haiku ${tmpId}: ${titles.length} titles in ${elapsed()}s`)

  try {
    return labelsFromAnswer(parseClaudeText(res.stdout).text, titles)
  } catch (err) {
    console.error(`  ✗ polymarket-haiku ${tmpId}: ${err.message} — falling back to regex`)
    return fallbackLabels(titles)
  }
}

function parseOutcomeTokens(market) {
  // Gamma returns outcomes as array + clobTokenIds as stringified array. Take
  // the YES token (index 0 by convention for binary markets).
  try {
    const tokens = typeof market.clobTokenIds === 'string' ? JSON.parse(market.clobTokenIds) : market.clobTokenIds
    const outcomes = typeof market.outcomes === 'string' ? JSON.parse(market.outcomes) : market.outcomes
    if (!Array.isArray(tokens) || tokens.length === 0) return null
    const yesIdx = outcomes?.findIndex((o) => /^yes$/i.test(o))
    return { tokenId: tokens[yesIdx >= 0 ? yesIdx : 0], label: outcomes?.[yesIdx >= 0 ? yesIdx : 0] || 'Yes' }
  } catch {
    return null
  }
}

/**
 * The deck: up to `TOP_N` markets, one an event, each a snapshot row with its
 * daily price history, or null when the events could not be fetched.
 *
 * A row is what a registry row is (`id`, `label`, `unit`, `source`,
 * `seriesId`, `cadence`, `topicTags`, `countryTags`, `defaultHighlight`,
 * `sourceLabel`, `values`, `periods`, `asOf`) and four keys of its own:
 * `marketUrl`, `outcomeLabel`, `endDate` and `change24h`.
 *
 * @param {{ incumbents?: Array<{ id?: string, seriesId?: string, label?: string, countryTags?: string[], storyContract?: boolean }>, charted?: Set<string> }} [options]
 *        `incumbents`: the previous snapshot's Polymarket rows. `seriesId` is
 *        the market slug, which is how a row is recognised in this cycle's
 *        response; `label` and `countryTags` are reused so an incumbent never
 *        pays the Haiku call twice, and `id` so that what was narrated under it
 *        stays joined (`deckIds`).
 *        `charted`: the indicator ids articles still published draw as their
 *        chart. Those among the incumbents are kept ahead of everything, and
 *        looked up by name once the table drops them.
 */
export async function fetchPolymarketTop({ incumbents: prior = [], charted = new Set() } = {}) {
  // A story's contract (`storyContract`) is held apart from the deck, as is one
  // that has settled: it takes none of its places, and is kept for as long as
  // a story draws it.
  const apart = (/** @type {any} */ i) => Boolean(i?.storyContract || i?.settled)
  const incumbents = prior.filter((i) => !apart(i))
  const chartedRows = prior.filter((i) => i?.id && charted.has(i.id) && typeof i.seriesId === 'string')
  const storyHeld = chartedRows.filter(apart)
  // Before the fetch: which outcome stands for an event depends on who the
  // incumbents are (`pickOutcome`).
  const incumbentBySlug = new Map(
    incumbents.filter((i) => typeof i?.seriesId === 'string' && i.seriesId).map((i) => [i.seriesId, i]),
  )
  // A story's contract that the volume table brings into the deck keeps its id
  // and label there, so the story's chart still names it.
  const priorBySlug = new Map(incumbentBySlug)
  for (const i of storyHeld) if (!priorBySlug.has(/** @type {string} */ (i.seriesId))) priorBySlug.set(/** @type {string} */ (i.seriesId), i)
  const incumbentSlugs = new Set(incumbentBySlug.keys())
  const chartedSlugs = new Set([...incumbentBySlug].filter(([, i]) => i.id && charted.has(i.id)).map(([slug]) => slug))

  let markets
  let seen
  try {
    ;({ markets, seen } = await fetchTopMarkets(TOP_N, incumbentSlugs))
  } catch (err) {
    console.error(`  ✗ polymarket markets: ${err.message}`)
    return null
  }
  const lost = [...chartedSlugs].filter((slug) => !seen.has(slug))
  /** @type {any[]} */
  const ended = []
  if (lost.length) {
    const looked = await lookUpMarkets(lost)
    const found = looked.filter((m) => !m._settled)
    ended.push(...looked.filter((m) => m._settled))
    for (const m of found) {
      markets.push(m)
      seen.add(m.slug)
    }
    console.log(`  · polymarket: ${lost.length} charted contract(s) outside the top ${TOP_N * 3}, ${found.length} still open and kept`)
  }

  // Whether an outcome is live (undecided, open, inside its date) and the
  // subject filter on the event's tags are both settled in `marketsFromEvents`.
  // What is left here is the second net: a market whose event was tagged
  // loosely. The keyword allow-list this replaced is gone rather than kept as a
  // fallback — it was dropping the Strait of Hormuz for not being on it, and
  // a list that silently decides what the app may cover is worse than no
  // list once something better exists.
  const eligible = markets.filter((m) => !DROP_TITLE_RE.test(m.question || m.title || ''))

  // Incumbents first, then pinned subjects, then volume — see `orderCandidates`.
  const ordered = orderCandidates(eligible, incumbentSlugs, PIN_TITLE_RE, INCUMBENT_CAP, chartedSlugs)

  /** One market's row, or null when it has no line worth drawing. */
  const rowFor = async (m) => {
    const row = await marketRow(m)
    // Internal — the previous snapshot's row for this market, so its label
    // and country tags can be reused below instead of re-bought from Haiku,
    // and its id kept.
    if (row) row._incumbent = priorBySlug.get(m.slug) ?? null
    return row
  }

  // In order, until `TOP_N` of them have a row (`takeRows`). One row an event
  // already: `pickOutcome` chose the outcome before any history was fetched,
  // so there is no dedupe by event here any more.
  const { rows: results, tried } = await takeRows(ordered, TOP_N, rowFor)

  {
    const keptIncumbents = results.filter((r) => r._incumbent).length
    const pinned = results.filter((r) => !r._incumbent && PIN_TITLE_RE.test(r.rawTitle)).length
    // Against every outcome the response held, not the ones chosen: an
    // incumbent that lost its event's pick was counted as gone from the top.
    const goneAbsent = [...incumbentSlugs].filter((s) => !seen.has(s)).length
    const goneFiltered = incumbentSlugs.size - keptIncumbents - goneAbsent
    console.log(
      `  · polymarket: ${markets.length} considered, ${eligible.length} eligible, ${results.length} kept of ${tried} tried — ` +
        `${keptIncumbents}/${incumbentSlugs.size} incumbents kept, ${pinned} pinned, ` +
        `${results.length - keptIncumbents - pinned} new; ` +
        `${goneAbsent} incumbent(s) gone from the top ${TOP_N * 3}, ${goneFiltered} filtered out`,
    )
  }

  // The ids of the stories' own contracts are set aside first: a newcomer whose
  // slug is alike for 48 characters would take a story's chart over.
  const aside = chartedRows.filter((i) => !results.some((r) => r._slug === i.seriesId)).map((i) => ({ slug: i.seriesId, incumbentId: i.id }))
  const ids = deckIds([...aside, ...results.map((r) => ({ slug: r._slug, incumbentId: r._incumbent?.id }))]).slice(aside.length)
  for (let i = 0; i < results.length; i++) results[i].id = ids[i]
  const parted = ids.filter((id, i) => id !== `poly-${sanitizeSlug(results[i]._slug)}`)
  if (parted.length > 0) {
    console.log(`  · polymarket: ${parted.length} id(s) parted from a twin alike for 48 characters: ${parted.join(', ')}`)
  }

  // Titles go to the model once the deck is settled, so none is paid for that
  // the deck will not carry.
  // **Every new row, not only the long ones.** The call also returns the
  // countries each question is about, and that is worth having for a title
  // that already fits `HEADER_CHARS` — skipping those left the shortest, most
  // quotable markets as the only untagged ones. Such a title keeps its own
  // words (below); only its countries are taken.
  // **Only newcomers go to the model.** The call has no cache, so before
  // selection was sticky every row paid for it on every cycle — ~4 chunks of
  // 22-33s each. An incumbent keeps the label and country tags it was given
  // when it entered; a steady cycle now runs zero chunks.
  // An incumbent whose label is a regex truncation ("…") is relabelled rather
  // than kept: the sticky label made one failed shortening permanent for as
  // long as the market stayed in the deck.
  const truncated = (r) => typeof r._incumbent?.label === 'string' && r._incumbent.label.endsWith('…')
  const held = results.filter((r) => r._incumbent && !truncated(r))
  const fresh = results.filter((r) => !r._incumbent || truncated(r))
  for (const r of held) {
    if (typeof r._incumbent.label === 'string' && r._incumbent.label) r.label = r._incumbent.label
    r.countryTags = [
      ...new Set([...(r.countryTags || []), ...(r._incumbent.countryTags || [])]),
    ]
  }
  if (held.length > 0) {
    console.log(`  · polymarket: ${held.length} label(s) reused from the previous snapshot`)
  }
  await labelNew(fresh)
  const stories = await keepStoryRows(chartedRows, results, [...markets, ...ended])
  for (const r of [...results, ...stories]) {
    delete r.rawTitle
    delete r._incumbent
    delete r._slug
  }

  return [...results, ...stories]
}

/** How many story contracts are kept a run. Each one outside the day's table
 *  is a lookup and a history request, and an item in the daily dispatch. */
const STORY_KEEP = 30

/**
 * The contracts a published story draws that this run's deck does not carry,
 * each read again by its own slug and kept under the id and label it was
 * admitted with. A question still open is a live row, listed with the deck.
 * One that has closed or been decided is `settled`: its line runs on to the
 * answer, for the story and for nothing else.
 *
 * @param {any[]} held  the previous snapshot's rows that an article charts
 * @param {any[]} deck  this run's deck
 * @param {any[]} markets  this run's markets, by which one already fetched is reused
 */
async function keepStoryRows(held, deck, markets, now = Date.now()) {
  const inDeck = new Set(deck.map((r) => r.seriesId))
  const wanted = held.filter((i) => !inDeck.has(i.seriesId)).slice(0, STORY_KEEP)
  if (wanted.length === 0) return []
  const bySlug = new Map(markets.map((m) => [m.slug, m]))
  const missing = wanted.map((i) => i.seriesId).filter((slug) => !bySlug.has(slug))
  for (const m of await lookUpMarkets(missing, now, STORY_KEEP)) bySlug.set(m.slug, m)
  const rows = []
  for (const i of wanted) {
    const m = bySlug.get(i.seriesId)
    const row = m ? await marketRow(m, { decided: true }) : null
    if (!row) continue
    const settled = m._settled || isDecidedSeries(row.values)
    rows.push({
      ...row,
      id: i.id,
      label: typeof i.label === 'string' && i.label ? i.label : row.label,
      countryTags: [...new Set([...(row.countryTags || []), ...(i.countryTags || [])])],
      ...(settled ? { settled: true } : { storyContract: true }),
    })
  }
  const settled = rows.filter((r) => 'settled' in r).length
  console.log(`  · polymarket: ${rows.length} of ${wanted.length} story contract(s) kept${settled ? `, ${settled} of them settled` : ''}`)
  return rows
}

/**
 * The id a story's contract is published under: what `deckIds` would give it
 * beside every contract the snapshot holds, or the one it already has there.
 *
 * @param {string} slug  the market's slug
 * @param {{ id?: string, seriesId?: string }[]} existing  the snapshot's contract rows
 */
export function storyContractId(slug, existing) {
  const held = existing.find((r) => r.seriesId === slug)
  if (held?.id) return held.id
  const deck = existing.filter((r) => r.id && r.seriesId).map((r) => ({ slug: String(r.seriesId), incumbentId: r.id }))
  return deckIds([...deck, { slug }]).at(-1)
}

/**
 * Rows for contracts the chart desk set under a story this cycle, to be added
 * to the snapshot beside the deck: each looked up by its slug, its history
 * fetched and its title shortened as a deck row's is, and flagged
 * `storyContract`. A market that has closed, been decided or has too short a
 * history gives no row.
 *
 * @param {string[]} slugs  market slugs
 * @param {any[]} existing  the snapshot's contract rows, which keep their ids
 * @param {number} [now]
 */
export async function storyContractRows(slugs, existing, now = Date.now()) {
  const rows = []
  for (const m of await lookUpMarkets(slugs, now, slugs.length)) {
    const row = m._settled ? null : await marketRow(m)
    if (row) rows.push(row)
  }
  for (const r of rows) r.id = storyContractId(r._slug, [...existing, ...rows.filter((o) => o.id)])
  await labelNew(rows)
  for (const r of rows) {
    delete r.rawTitle
    delete r._slug
    r.storyContract = true
  }
  return rows
}

/**
 * One market's row, or null when it has no line worth drawing: the deck's and
 * a story's contracts alike. `id` is left empty, for `deckIds` to give.
 *
 * @param {any} m  a market in `marketsFromEvents`' shape
 * @param {{ decided?: boolean }} [opts] `decided`: keep a line already at 0 or 100
 */
async function marketRow(m, { decided = false } = {}) {
  // A market decided by its last price never gets here: `pickOutcome` passes
  // over it before any history is paid for. `isDecidedSeries` below is for
  // the one whose line has sat at an extreme while its last trade has not.
  const tokens = parseOutcomeTokens(m)
  if (!tokens) return null

  let history = []
  try {
    history = await fetchPriceHistory(tokens.tokenId)
  } catch (err) {
    console.error(`  ✗ polymarket history ${m.slug}: ${err.message}`)
    return null
  }
  if (history.length < MIN_HISTORY_POINTS) return null

  const values = history.map((h) => Math.round((h.p || 0) * 100))
  if (!decided && isDecidedSeries(values)) return null

  const periods = history.map((h) => dayLabel(h.t * 1000))
  const asOf = isoDay((history[history.length - 1].t || 0) * 1000)
  const rawTitle = m.question || m.title || 'Untitled market'
  const eventSlug = m.events?.[0]?.slug || null
  const eventUrl = eventSlug ? `https://polymarket.com/event/${eventSlug}` : ''

  // Shortened label is filled in by a batched Haiku call after the loop so
  // we spend one Claude call on all kept markets rather than one each.
  return {
    // Given once the deck is settled (`deckIds`): an id depends on the rows
    // beside it.
    id: '',
    label: rawTitle,
    rawTitle,
    unit: '%',
    source: 'polymarket',
    seriesId: m.slug || tokens.tokenId,
    cadence: 'daily',
    topicTags: ['prediction', 'polymarket', 'odds', ...extractTopicTags(rawTitle)],
    defaultHighlight: 'last',
    sourceLabel: 'Polymarket',
    values,
    periods,
    asOf,
    marketUrl: eventUrl,
    outcomeLabel: tokens.label,
    // The question's own deadline, so a consumer can tell a forecast from a
    // question about to close: the writer's offer skips a contract in its
    // last days (lib/indicator-offer.js). Null for an open-ended market.
    endDate: m.endDate ?? m.endDateIso ?? null,
    // 24h movement in percentage points, straight from the list response
    // (zero extra calls) — lets consumers rank "biggest movers".
    change24h: Number.isFinite(Number(m.oneDayPriceChange)) ? Math.round(Number(m.oneDayPriceChange) * 100) : null,
    // The countries the source itself says this question is about. Set here
    // rather than after the model call, so a killed call costs a long header
    // and never a country tag.
    countryTags: countriesFromEventTags(m._eventTags),
    // Internal — what the id is cut from.
    _slug: m.slug || rawTitle,
  }
}

/**
 * A short label and the countries for each row new to the snapshot, in place:
 * one batched model call for all of them (`shortenTitlesViaHaiku`).
 *
 * @param {any[]} fresh rows with their `rawTitle`
 */
async function labelNew(fresh) {
  if (fresh.length === 0) return
  const enriched = await shortenTitlesViaHaiku(fresh.map((r) => r.rawTitle))
  let tagged = 0
  let rejected = 0
  for (let i = 0; i < fresh.length; i++) {
    // A title already inside the header budget keeps its own words: the model
    // is here for the countries, and re-writing a label that did not need it
    // is a change nobody asked for and nobody can review.
    if (fresh[i].rawTitle.length > HEADER_CHARS) {
      const proposed = enriched[i].label
      if (isUsableShortTitle(fresh[i].rawTitle, proposed)) {
        fresh[i].label = proposed
      } else {
        rejected++
        console.log(`  · polymarket: rejected short title ${JSON.stringify(proposed)} for ${JSON.stringify(fresh[i].rawTitle)}`)
        fresh[i].label = shortenTitleRegex(fresh[i].rawTitle)
      }
    }
    // Union, not replacement. The tags are the floor and the model is the
    // bonus: tag slugs cannot tell that a market on the FOMC is about the US,
    // and the model cannot be relied on to answer inside its timeout.
    fresh[i].countryTags = [
      ...new Set([...(fresh[i].countryTags || []), ...enriched[i].countryTags]),
    ]
    if (fresh[i].countryTags.length) tagged++
  }
  console.log(`  · polymarket: ${tagged}/${fresh.length} new questions tagged with a country`)
  if (rejected > 0) {
    console.log(`  · polymarket: ${rejected} shortened title(s) rejected, kept the regex form`)
  }
}

/** A series is "decided" if its tail (last DECIDED_TAIL_FRACTION of points)
 *  sits within DECIDED_BAND of 0 or 100 — the chart would be a flat line. */
function isDecidedSeries(values) {
  if (values.length < MIN_HISTORY_POINTS) return false
  const tailLen = Math.max(2, Math.ceil(values.length * DECIDED_TAIL_FRACTION))
  const tail = values.slice(-tailLen)
  const allLow = tail.every((v) => v <= DECIDED_BAND)
  const allHigh = tail.every((v) => v >= 100 - DECIDED_BAND)
  return allLow || allHigh
}

function extractTopicTags(title) {
  const t = title.toLowerCase()
  const tags = []
  const map = {
    iran: ['iran'],
    gaza: ['gaza', 'hamas'],
    israel: ['israel'],
    lebanon: ['lebanon', 'hezbollah'],
    ukraine: ['ukraine', 'russia', 'putin'],
    trump: ['trump'],
    fed: ['fed', 'powell', 'rate'],
    ceasefire: ['ceasefire', 'truce'],
    nuclear: ['nuclear'],
    election: ['election'],
    hormuz: ['hormuz'],
    saudi: ['saudi'],
    yemen: ['yemen', 'houthi'],
  }
  for (const [tag, needles] of Object.entries(map)) {
    if (needles.some((n) => t.includes(n))) tags.push(tag)
  }
  return tags
}
