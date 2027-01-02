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
// on business and technology that others ran too.
//
// The same holds for every outlet that prints little and prints it itself, and
// five more groups are asked for since the owner raised the cycle to 30 tokens:
// science, the trade press, investigations and analysis, the Muslim world, and
// Africa and South-East Asia. Each group is made of outlets that together print
// about a hundred articles between two cycles, which is what one token gives.
// A second search for events, of business and science alone, was tried the same
// day for five tokens: of its fifty, most were share tips, offers and New
// Year's wishes. An outlet `fetch-news.js` reads for nothing is in no group.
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

/** Journals' news pages and science magazines. Nature is in the curated query: here its papers would be half the answer. */
const SCIENCE_OUTLETS = [
  'science.org', 'newscientist.com', 'scientificamerican.com', 'sciencenews.org', 'statnews.com', 'knowablemagazine.org',
  'undark.org', 'spacenews.com', 'space.com', 'livescience.com', 'medicalxpress.com', 'theconversation.com',
]

/** The press of the trades the general outlets follow late: power, mining, shipping, chips, security, and business in the Gulf. */
const TRADE_OUTLETS = [
  'utilitydive.com', 'canarymedia.com', 'heatmap.news', 'climatechangenews.com', 'world-nuclear-news.org', 'pv-magazine.com', 'rigzone.com', 'mining.com', 'splash247.com',
  'eetimes.com', 'semiengineering.com', 'datacenterdynamics.com', 'bleepingcomputer.com', 'cyberscoop.com', 'krebsonsecurity.com', 'securityweek.com', 'darkreading.com', 'techpolicy.press', 'breakingdefense.com',
  'agbi.com', 'gulfbusiness.com', 'arabianbusiness.com', 'meed.com', 'wamda.com', 'finextra.com',
]

/** Investigations, rights groups and analysis. In the queries by outlet these stand behind agencies that print by the minute. The FT is in two of those, and what else it had here on a Saturday was its weekend magazine. */
const REPORT_OUTLETS = [
  'economist.com', 'foreignpolicy.com', 'foreignaffairs.com', 'semafor.com', 'asiatimes.com', 'propublica.org', 'icij.org', 'occrp.org', 'theintercept.com',
  'hrw.org', 'amnesty.org', 'crisisgroup.org', 'thenewhumanitarian.org', 'justsecurity.org', 'lawfaremedia.org', 'warontherocks.com', 'eurasianet.org', 'balkaninsight.com', 'sixthtone.com',
]

/** The Muslim world, from the inside. */
const MUSLIM_WORLD_OUTLETS = [
  'arabnews.com', 'english.ahram.org.eg', 'jordantimes.com', 'today.lorientlejour.com', 'english.wafa.ps', 'libyaherald.com', 'hurriyetdailynews.com', 'iranintl.com', 'khaama.com', 'tolonews.com', 'astanatimes.com',
]

/** Africa and South-East Asia. The query by country it took the place of gave eight stories a cycle, and none of use. */
const SOUTH_OUTLETS = [
  'nation.africa', 'theeastafrican.co.ke', 'theafricareport.com', 'addisstandard.com', 'sudantribune.com', 'businessday.ng', 'mg.co.za', 'thejakartapost.com', 'theedgemalaysia.com', 'batimes.com.ar',
]

/**
 * The groups asked for by name, a token each, in the order their stories take slots. Blogs are asked for where the
 * provider files an outlet as one (Bleeping Computer, ProPublica).
 *
 * @type {Record<string, { sourceUri: string[], dataType?: string[] }>}
 */
export const OUTLET_GROUPS = {
  science: { sourceUri: SCIENCE_OUTLETS },
  trade: { sourceUri: TRADE_OUTLETS, dataType: ['news', 'blog'] },
  reports: { sourceUri: REPORT_OUTLETS, dataType: ['news', 'blog'] },
  'muslim-world': { sourceUri: MUSLIM_WORLD_OUTLETS },
  south: { sourceUri: SOUTH_OUTLETS },
}

/**
 * The desk a story from one of the searches is filed under, or null to leave it to the feed's own mapping.
 *
 * @param {string} search
 * @param {{ uri?: string }[]} [categories]
 */
export const filedBy = (search, categories) => {
  if (search === 'tech' || search === 'economy' || search === 'science') return deskOf(categories, search)
  return search === 'wide' || search === 'trade' ? deskOf(categories) : null
}

/** Stories each of these queries may add to the pool, beyond those in the events. */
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
  /\bjust \$\d|\bis an? \$\d|\b(program|programs entry) information\b/i,
  // What a science page prints every day.
  /\b(photo|word|quote) of the day\b|^on this day\b|\bon this day in\b|\bwhen to see\b|\bmath puzzle\b|\bmailbag\b|^podcast\b|^press release$|\bprophec(y|ies)\b/i,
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
 * @param {'tech' | 'economy' | 'science'} [asked] the desk whose outlets it came from
 * @returns {'tech' | 'economy' | 'science' | null}
 */
export const deskOf = (categories, asked) => {
  const has = (/** @type {string} */ uri) => (categories || []).some((c) => c.uri === uri)
  if (has('news/Politics') || has('iptc/conflict,_war_and_peace')) return null
  return asked ?? (has('news/Technology') ? 'tech' : 'economy')
}

/** An article a desk may offer: a report, with text enough to write from. @param {any} article */
export const isDeskReport = (article) => !isFiller(article?.title) && (article?.body || '').length >= THIN_BODY
