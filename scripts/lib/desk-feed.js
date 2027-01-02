// The economy and technology stories the other queries never reach.
//
// From 2026-12-25 to 2027-01-02 the cycle ran short of its three economy or
// three technology stories in 18 of 41 cycles, and the selector's notes name
// the reason: there was nothing left to pick but a stock tip, a safari park or
// a cricket history filed as economy. The news was there. Two things kept it
// out of the pool:
//
// - The event query takes the fifty largest events over every category at once,
//   and on most days those are wars, courts and storms.
// - The queries by outlet take the newest hundred articles of some thirty
//   outlets, and Al Jazeera, Dawn, TASS and Mehr publish more in an hour than
//   The Register does in a day. Over 25 cycles the pool held three stories from
//   The Register, three from The Decoder, one from TechCrunch and none from the
//   FT or The Economist, all of them on the list since the start.
//
// So these two desks are asked for by themselves: one query for the events of
// business and technology, and one for the newest articles of each desk's
// outlets. On 2027-01-02 that found US copper tariffs, BYD's weakest year in
// six, New York's AI safety law and tighter rules on AI chips for China, none
// of which the cycle two hours earlier had been offered.
//
// Pure. The calls are made in `fetch-news-api.js`.

import { THIN_BODY } from './dedup.js'

/**
 * Outlets whose technology reporting comes whole through the API. Left out:
 * outlets that file shopping advice and one-line notes among the news (Wired,
 * The Verge), which would take the slots.
 */
export const TECH_OUTLETS = [
  'theregister.com', 'the-decoder.com', 'arstechnica.com', 'technologyreview.com',
  'techcrunch.com', 'spectrum.ieee.org', 'semafor.com', 'sixthtone.com',
]

/**
 * The same for the economy, asked for business news only. Bloomberg and Nikkei
 * Asia are in the other queries and not here: the API has 300 characters of
 * each of their stories, and a pick with no text is dropped after selection.
 */
export const ECONOMY_OUTLETS = [
  'ft.com', 'economist.com', 'reuters.com', 'cnbc.com', 'caixinglobal.com', 'scmp.com',
  'thenationalnews.com', 'dailysabah.com', 'intellinews.com', 'business-standard.com', 'oilprice.com',
]

/** Stories each desk may add to the pool, beyond those in the events. */
export const DESK_SLOTS = 10
/** Events of the desks' own query that go on to become stories. */
export const DESK_EVENTS = 30
/** Panels bought for them, a token each, beside those for the largest events. */
export const DESK_PANELS = 2

/** What the desks cost a cycle: an event query, two article queries and the panels. */
export const DESK_TOKENS = 5 + 2 + DESK_PANELS
/** What a cycle costs without them: an event query, five article queries and eight panels. */
export const BASE_TOKENS = 5 + 5 + 8
const CYCLES_A_DAY = 5

/**
 * Whether the month's tokens stretch to the desks. The plan is 5,000 a calendar
 * month and a cycle with the desks takes 27 of them, 4,185 over the longest
 * month. Extra runs could use up the rest, and a month that runs out loses
 * every API story. So the desks are what goes first: they are asked for only
 * while every cycle still to come could have its own queries.
 *
 * @param {{ availableTokens?: unknown, usedTokens?: unknown } | null} usage what the API says of the account
 * @param {number} now
 */
export function deskAffordable(usage, now) {
  const left = Number(usage?.availableTokens) - Number(usage?.usedTokens)
  // An account that cannot be read is not one that is empty.
  if (!Number.isFinite(left)) return true
  const day = new Date(now)
  const monthEnds = Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 1)
  const cycles = Math.ceil(((monthEnds - now) / 86_400_000) * CYCLES_A_DAY)
  return left >= cycles * BASE_TOKENS + DESK_TOKENS
}

// What business and technology pages print between the news. The selector would
// pass over it, and it would have taken the place of a report until then.
const FILLER = [
  // Share tips, and law firms looking for clients.
  /\b(stocks?|shares?) (to (buy|sell|watch)|in focus)\b|\bprice (target|prediction)s?\b|\b(buy|sell) (call|rating)\b|\b(stock split|bonus issue|dividend stocks?)\b/i,
  /\bshould (you|i|investors) (buy|sell|own)\b|\bcan \w+ (reach|hit) \$|\b(is|are) \w+( \w+)? (stocks?|shares?) a buy\b/i,
  /\bwhy (is|are) .*\b(stocks?|shares?)\b.*\b(today|falling|rising|rallying|surging|down|up)\b|\b(dividend|distribution) declaration\b|\b(declares|announces) .*\bdividend\b/i,
  /\bclass action\b|\b(shareholder|investor) (alert|deadline|notice)\b|\breminds (investors|shareholders)\b|\blaw firm\b/i,
  // Shopping, and how to do things at home.
  /^(the )?(\d+ )?best\b|\bdeals? (of|on|under|alert)\b|\b(for just|save|only) \$\d|\b\d+% off\b|\bworth (buying|considering)\b/i,
  /^(how to|what to (expect|know|watch)|here'?s how|quiz|watch|review)\b|\breview$|\breview:/i,
  /\b(horoscope|numerology|lottery|sweepstakes|gift guide|trailer)\b/i,
]

/** @param {unknown} title */
export const isFiller = (title) => typeof title !== 'string' || !title.trim() || FILLER.some((re) => re.test(title.trim()))

/**
 * The events of the desks' query that are new to the feed, the largest first as
 * the API gave them.
 *
 * @template {{ uri?: string, title?: { eng?: string } }} T
 * @param {T[]} found
 * @param {{ uri?: string }[]} known the events of the main query
 * @returns {T[]}
 */
export function deskEvents(found, known) {
  const had = new Set(known.map((e) => e.uri))
  return found.filter((e) => e.uri && !had.has(e.uri) && !isFiller(e.title?.eng)).slice(0, DESK_EVENTS)
}

/**
 * The desk an event of this query belongs to. The feed's own mapping takes the
 * first category that fits, and a word such as "society" or "issues" ahead of
 * the business made BYD's sales and South Korea's exports politics.
 *
 * @param {{ uri?: string }[]} [categories]
 * @returns {'tech' | 'economy'}
 */
export const deskOfEvent = (categories) => ((categories || []).some((c) => c.uri === 'news/Technology') ? 'tech' : 'economy')

/** An article a desk may offer: a report, with text enough to write from. @param {any} article */
export const isDeskReport = (article) => !isFiller(article?.title) && (article?.body || '').length >= THIN_BODY
