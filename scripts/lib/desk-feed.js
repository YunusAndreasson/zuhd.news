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
// So these two desks are asked for by themselves, in three article queries: the
// newest of each desk's outlets, and what the leading outlets of the world ran
// on business and technology that others ran too. They cost three tokens, and
// the cycle costs what it did: three of the eight calls that fetched more
// outlets for one large event each are not made (`PANEL_CALLS`,
// `lib/second-look.js`). The selector took 37% of the stories those bought.
//
// Pure. The calls are made in `fetch-news-api.js`.

import { THIN_BODY } from './dedup.js'

/**
 * Outlets whose technology reporting comes whole through the API. Left out:
 * outlets that file shopping advice and one-line notes among the news (Wired,
 * The Verge), and general ones (Semafor, Sixth Tone), whose politics would
 * take the slots.
 */
export const TECH_OUTLETS = [
  'theregister.com', 'the-decoder.com', 'arstechnica.com', 'technologyreview.com',
  'techcrunch.com', 'spectrum.ieee.org',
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

/** Stories each of the three queries may add to the pool, beyond those in the events. */
export const DESK_SLOTS = 10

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
 * The desk a business or technology article belongs to. The feed's own mapping
 * takes the first category that fits, and a word such as "society" or "issues"
 * ahead of the business made BYD's sales and South Korea's exports politics.
 * An air raid that business pages carry is still not economy: for that the
 * answer is null, and the feed's own mapping stands.
 *
 * @param {{ uri?: string }[]} [categories]
 * @param {'tech' | 'economy'} [asked] the desk whose outlets it came from
 * @returns {'tech' | 'economy' | null}
 */
export const deskOf = (categories, asked) => {
  const has = (/** @type {string} */ uri) => (categories || []).some((c) => c.uri === uri)
  if (has('news/Politics') || has('iptc/conflict,_war_and_peace')) return null
  return asked ?? (has('news/Technology') ? 'tech' : 'economy')
}

/** An article a desk may offer: a report, with text enough to write from. @param {any} article */
export const isDeskReport = (article) => !isFiller(article?.title) && (article?.body || '').length >= THIN_BODY
