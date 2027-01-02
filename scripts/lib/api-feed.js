// What the NewsAPI fetcher decides, apart from the fetching.
//
// `scripts/fetch-news-api.js` runs on import and spends tokens when it does,
// so nothing in it could be tried without a cycle. What is here is a function
// of an answer the API gave.

import { MAX_FEED_AGE_MS, MAX_WIDENED_AGE_MS, isFreshFeedItem } from './feed-age.js'
import { outletName } from './outlet-names.js'
import { slugify, zuhdCategory } from './utils.js'

/** @param {unknown} v */
const isObject = (v) => Boolean(v) && typeof v === 'object'

// Event Registry names a country in English; the feed carries its code.
/** @type {Record<string, string>} */
const COUNTRY_LOOKUP = {
  'Iran': 'IR', 'China': 'CN', 'Russia': 'RU', 'United States': 'US',
  'United Kingdom': 'GB', 'India': 'IN', 'Pakistan': 'PK', 'Turkey': 'TR',
  'France': 'FR', 'Germany': 'DE', 'Japan': 'JP', 'South Korea': 'KR',
  'Brazil': 'BR', 'Nigeria': 'NG', 'Kenya': 'KE', 'Sudan': 'SD',
  'Egypt': 'EG', 'South Africa': 'ZA', 'Australia': 'AU', 'Canada': 'CA',
  'Indonesia': 'ID', 'Malaysia': 'MY', 'Kazakhstan': 'KZ', 'Israel': 'IL',
  'Qatar': 'QA', 'Saudi Arabia': 'SA', 'United Arab Emirates': 'AE',
  'Mexico': 'MX', 'Argentina': 'AR', 'Colombia': 'CO', 'Italy': 'IT',
  'Spain': 'ES', 'Netherlands': 'NL', 'Sweden': 'SE', 'Norway': 'NO',
  'Denmark': 'DK', 'Finland': 'FI', 'Poland': 'PL', 'Ukraine': 'UA',
  'Romania': 'RO', 'Greece': 'GR', 'Ireland': 'IE', 'Bangladesh': 'BD',
  'Sri Lanka': 'LK', 'Vietnam': 'VN', 'Thailand': 'TH', 'Philippines': 'PH',
  'Singapore': 'SG', 'Myanmar': 'MM', 'Afghanistan': 'AF', 'Iraq': 'IQ',
  'Syria': 'SY', 'Lebanon': 'LB', 'Jordan': 'JO', 'Palestine': 'PS',
  'New Zealand': 'NZ', 'Belgium': 'BE', 'Switzerland': 'CH', 'Austria': 'AT',
  'Portugal': 'PT', 'Czech Republic': 'CZ', 'Hungary': 'HU', 'Bulgaria': 'BG',
  'Serbia': 'RS', 'Croatia': 'HR', 'Hong Kong': 'HK', 'Taiwan': 'TW',
  'Ethiopia': 'ET', 'Ghana': 'GH', 'Tanzania': 'TZ', 'Uganda': 'UG',
  'Algeria': 'DZ', 'Morocco': 'MA', 'Tunisia': 'TN', 'Senegal': 'SN',
  'Georgia': 'GE', 'Armenia': 'AM', 'Azerbaijan': 'AZ', 'Uzbekistan': 'UZ',
  'Belarus': 'BY', 'Cuba': 'CU', 'Peru': 'PE', 'Chile': 'CL', 'Venezuela': 'VE',
}

/**
 * The country code of a location as Event Registry gives one: the location
 * itself when it is a country, else the country it is in. Null for a country
 * the table does not hold, and for no location.
 *
 * The fetcher had this twice, once taking the location (`getCountryFromLoc`)
 * and once taking a source and reading its location (`getCountryCode`).
 *
 * @param {{ type?: string, label?: { eng?: string }, country?: { label?: { eng?: string } } } | null | undefined} location
 * @returns {string | null}
 */
export function countryOf(location) {
  if (!location) return null
  const name = location.type === 'country' ? location.label?.eng : location.country?.label?.eng
  return typeof name === 'string' && Object.hasOwn(COUNTRY_LOOKUP, name) ? COUNTRY_LOOKUP[name] : null
}

/**
 * What an answer holds where something else was expected, for the log: its
 * keys, and its `error` when it carries one (Event Registry answers some
 * failures with a 200 and `{ error }`).
 *
 * @param {unknown} data
 */
export function answerHolds(data) {
  if (!isObject(data)) return `a ${data === null ? 'null' : typeof data}`
  const answer = /** @type {Record<string, unknown>} */ (data)
  const keys = Object.keys(answer)
  const error = typeof answer.error === 'string' ? ` (error: ${JSON.stringify(answer.error.slice(0, 200))})` : ''
  return `${keys.length > 0 ? keys.slice(0, 8).join(', ') : 'no keys'}${error}`
}

/**
 * The list an answer carries at `path`, and what it held when it carries none.
 *
 * An answer with no list read as an answer with an empty one: `data.events?.results
 * || []` was "0 events", and the cycle went on RSS-only with nothing in the
 * log to say the API had answered something else (cycle.md: an empty result
 * after a non-empty response must log what it saw). A list that is there and
 * empty is a quiet query, and has no `saw`.
 *
 * @param {unknown} data the parsed answer
 * @param {string[]} path `['events', 'results']`
 * @returns {{ results: any[], saw?: string }} `results` holds only objects
 */
export function resultsAt(data, path) {
  let node = data
  for (const [i, key] of path.entries()) {
    const next = isObject(node) ? /** @type {Record<string, unknown>} */ (node)[key] : undefined
    if (next === undefined || next === null) return { results: [], saw: `no ${path.slice(0, i + 1).join('.')}; it holds ${answerHolds(node)}` }
    node = next
  }
  if (!Array.isArray(node)) return { results: [], saw: `${path.join('.')} is not a list; it is ${answerHolds(node)}` }
  return { results: node.filter(isObject) }
}

/**
 * `text` with the key taken out. An API's error can quote the request back.
 *
 * @param {string} text
 * @param {string | undefined} secret
 */
export const redact = (text, secret) => (secret ? text.replaceAll(secret, '[key]') : text)

/**
 * Whether an article can be a story of its own: it has a headline. One
 * without threw in the fetcher's `main` (`a.title.toLowerCase()`), after every
 * token was spent and before the feed was written.
 *
 * @param {{ title?: unknown } | null | undefined} article
 */
export const hasHeadline = (article) => typeof article?.title === 'string' && article.title.trim() !== ''

// ── A story, from the articles the API returned ──────────────────────

const MAX_BODY = 10000  // 1M context window allows full article text

/** An article's or an event's categories, as one of the four desks. */
export const mapCategory = (categories) => zuhdCategory(categories || [])

// NewsAPI titles every nature.com article "Nature", so ten *Scientific Reports*
// manuscripts ran in one week under the flagship's name. The article-number
// prefix in the URL names the journal.
/** @type {Record<string, string>} */
const NATURE_JOURNALS = {
  s41586: 'Nature',
  s41467: 'Nature Communications',
  s41598: 'Scientific Reports',
  s41591: 'Nature Medicine',
  s41558: 'Nature Climate Change',
  s41561: 'Nature Geoscience',
  s41559: 'Nature Ecology & Evolution',
  s41562: 'Nature Human Behaviour',
  s41560: 'Nature Energy',
  s41893: 'Nature Sustainability',
  s41587: 'Nature Biotechnology',
}
export function sourceName(a) {
  const m = /nature\.com\/articles\/(s\d{5})-/.exec(a?.url || '')
  return (m && NATURE_JOURNALS[m[1]]) || outletName(a?.source?.title || '')
}

export function extractConcepts(articles) {
  const map = new Map()
  for (const a of articles) {
    for (const c of (a.concepts || [])) {
      const label = c.label?.eng
      if (!label) continue
      if (!map.has(label) || (c.score || 0) > (map.get(label).score || 0)) {
        map.set(label, c)
      }
    }
  }
  return [...map.values()]
    .sort((a, b) => (b.score || 0) - (a.score || 0))
    .slice(0, 8)
    .map(c => c.uri ? { label: c.label?.eng, uri: c.uri } : c.label?.eng)
    .filter(Boolean)
}

function avg(nums) {
  return nums.length ? +(nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2) : null
}

// Article social signal: ER returns either a numeric socialScore or a per-network
// `shares` map depending on API vintage — normalize to one number, null if absent.
export function articleSocialScore(a) {
  if (a.socialScore != null) return a.socialScore
  if (a.shares && typeof a.shares === 'object') {
    const total = Object.values(a.shares).filter(n => typeof n === 'number').reduce((x, y) => x + y, 0)
    return total || null
  }
  return null
}

// Sentiment spread: max - min across sources. >0.5 = divergent framing.
export function sentimentSpread(articles) {
  const sentiments = articles.map(a => a.sentiment).filter(s => s != null)
  if (sentiments.length < 2) return null
  return +(Math.max(...sentiments) - Math.min(...sentiments)).toFixed(2)
}

/**
 * One source of a feed story, from the article the API returned.
 *
 * The fetcher spelled this object four times, and the copies had parted. The
 * one for a story of a single article left `sentiment` out, so the commonest
 * kind of pick reached the article with no tone on its source. The one for an
 * event's own article named the outlet by `source.title`, past `sourceName`:
 * the rule that keeps a *Scientific Reports* paper from being called Nature
 * did not reach it.
 *
 * @param {any} a an article
 * @returns {import('./schema.js').FeedSource}
 */
export function toSource(a) {
  return {
    name: sourceName(a),
    url: a.url || '',
    country: countryOf(a.source?.location),
    body: (a.body || '').slice(0, MAX_BODY),
    importanceRank: a.source?.ranking?.importanceRank || null,
    sentiment: typeof a.sentiment === 'number' ? +a.sentiment.toFixed(2) : null,
    image: a.image || null,
  }
}

/**
 * A feed story led by an article: `primary` gives it its link, its time and
 * its outlet, and `panel` (which holds `primary`) its sources.
 *
 * Three stories are built this way and the fetcher wrote each out in full: an
 * event with the articles matched to it, a story about a charted series, and
 * an article standing alone. `extra` is where one departs from the others,
 * key by key; a key it gives takes the place the story already has for it.
 *
 * An event's story is the one with an `eventDate`, and carries that and its
 * score straight after `pubDate`, where the feed file has always had them.
 *
 * @param {any} primary
 * @param {any[]} panel
 * @param {Record<string, unknown>} [extra]
 */
export function storyFrom(primary, panel, extra = {}) {
  const { eventDate, ...over } = extra
  const title = typeof over.title === 'string' ? over.title : primary.title
  const when = primary.dateTimePub || primary.dateTime
  const story = {
    title,
    description: (primary.body || '').slice(0, 300),
    link: primary.url || '',
    pubDate: when,
    category: mapCategory(primary.categories || []),
    source: sourceName(primary),
    suggestedSlug: slugify(title, when),
    eventUri: primary.eventUri || null,
    eventCoverage: null,
    socialScore: articleSocialScore(primary),
    sources: panel.map(toSource),
    concepts: extractConcepts(panel),
    location: primary.location?.label?.eng || null,
    sentiment: avg(panel.map(a => a.sentiment).filter(s => s != null)),
    sentimentDivergence: sentimentSpread(panel),
    origin: 'api',
    ...over,
  }
  if (eventDate === undefined) return story
  const { title: headline, description, link, pubDate, ...rest } = story
  return { title: headline, description, link, pubDate, eventDate, socialScore: story.socialScore, ...rest }
}

// ── Whose reports stand beside each other ────────────────────────────

const WESTERN = new Set(['US', 'GB', 'CA', 'AU', 'NZ', 'FR', 'DE', 'IT', 'ES', 'NL', 'BE', 'AT', 'CH', 'SE', 'NO', 'DK', 'FI', 'IE', 'PT'])
const WIRE_NAMES = new Set(['Associated Press', 'Reuters', 'Agence France-Presse', 'AFP'])

const REGIONS = {
  ME: ['IR', 'IQ', 'SY', 'LB', 'JO', 'IL', 'PS', 'SA', 'AE', 'QA', 'BH', 'KW', 'OM', 'YE', 'EG', 'TR', 'DZ', 'MA', 'TN', 'LY'],
  SA: ['AF', 'PK', 'BD', 'LK', 'NP', 'IN', 'MV'],
  EA: ['CN', 'JP', 'KR', 'KP', 'TW', 'MN', 'HK'],
  SEA: ['VN', 'TH', 'MY', 'ID', 'PH', 'SG', 'MM', 'KH', 'LA', 'BN'],
  EU: ['GB', 'FR', 'DE', 'IT', 'ES', 'NL', 'BE', 'PL', 'UA', 'RO', 'SE', 'NO', 'FI', 'DK', 'CZ', 'HU', 'GR', 'BG', 'HR', 'RS', 'SK', 'SI', 'LT', 'LV', 'EE', 'IE', 'PT', 'AT', 'CH'],
  CAsia: ['KZ', 'UZ', 'TM', 'KG', 'TJ', 'GE', 'AM', 'AZ'],
  AF: ['NG', 'KE', 'ZA', 'ET', 'GH', 'TZ', 'SD', 'SN', 'CI', 'CM', 'UG', 'RW', 'MZ', 'AO', 'CD', 'SS'],
  AM: ['US', 'CA', 'MX', 'BR', 'AR', 'CO', 'CL', 'PE', 'VE', 'EC', 'CU', 'BO', 'PY', 'UY'],
  RU: ['RU', 'BY'],
}

function sameRegion(a, b) {
  if (!a || !b) return false
  return Object.values(REGIONS).some(r => r.includes(a) && r.includes(b))
}

/**
 * Up to five articles about one event, one an outlet: from the country it
 * happened in, from its region, from a wire, then from elsewhere.
 *
 * @param {any[]} articles each with `_sourceCountry`
 * @param {any} eventLocation as Event Registry gives one, or null
 * @returns {any[]}
 */
export function assembleSourcePanel(articles, eventLocation) {
  // Dedupe by source name — no two articles from the same outlet
  const seenNames = new Set()
  const unique = []
  for (const a of articles) {
    const name = a.source?.title || ''
    if (!seenNames.has(name)) {
      seenNames.add(name)
      unique.push(a)
    }
  }

  if (unique.length <= 3) return unique

  const affectedCountry = countryOf(eventLocation)

  const affected = [], regional = [], wire = [], alternative = []
  for (const a of unique) {
    const cc = a._sourceCountry
    const srcName = a.source?.title || ''
    if (cc && cc === affectedCountry) {
      affected.push(a)
    } else if (WIRE_NAMES.has(srcName)) {
      wire.push(a)
    } else if (WESTERN.has(cc) && (a.source?.ranking?.importanceRank || 999999) < 3000) {
      wire.push(a)
    } else if (affectedCountry && sameRegion(cc, affectedCountry)) {
      regional.push(a)
    } else if (!WESTERN.has(cc)) {
      alternative.push(a)
    } else {
      wire.push(a)
    }
  }

  const byRank = arr => arr.sort((a, b) => (a.source?.ranking?.importanceRank || 999999) - (b.source?.ranking?.importanceRank || 999999))
  const panel = []
  const usedCountries = new Set()

  function pickFrom(arr) {
    byRank(arr)
    for (const a of arr) {
      if (!usedCountries.has(a._sourceCountry) || !a._sourceCountry) {
        panel.push(a)
        if (a._sourceCountry) usedCountries.add(a._sourceCountry)
        return
      }
    }
    if (arr.length > 0 && panel.length < 5) panel.push(arr[0])
  }

  pickFrom(affected)
  pickFrom(regional)
  pickFrom(wire)
  byRank(alternative)
  for (const a of alternative) {
    if (panel.length >= 5) break
    if (!usedCountries.has(a._sourceCountry) || !a._sourceCountry) {
      panel.push(a)
      if (a._sourceCountry) usedCountries.add(a._sourceCountry)
    }
  }

  // Fill to 3
  if (panel.length < 3) {
    for (const a of unique.filter(a => !panel.includes(a))) {
      if (panel.length >= 3) break
      panel.push(a)
    }
  }

  // Cap: max 2 Western-bloc sources
  let westernCount = panel.filter(a => WESTERN.has(a._sourceCountry)).length
  while (westernCount > 2 && panel.length > 2) {
    const idx = [...panel].reverse().findIndex(a => WESTERN.has(a._sourceCountry))
    if (idx === -1) break
    const realIdx = panel.length - 1 - idx
    const replacement = unique.find(a => !panel.includes(a) && !WESTERN.has(a._sourceCountry))
    if (replacement) { panel[realIdx] = replacement; westernCount-- }
    else break
  }

  return panel.slice(0, 5)
}

/**
 * The question "what has been written about this event?" (1 token): fifteen
 * articles in English, the strongest outlets first.
 *
 * @param {string} eventUri
 */
export const eventArticles = (eventUri) => ({
  eventUri,
  resultType: 'articles',
  articlesCount: 15,
  articlesLang: 'eng',
  articlesSortBy: 'sourceImportance',
  articleBodyLen: -1,
  // Top-half sources only — same bound Q5 uses. Without it the 15-article
  // budget fills with bottom-tier reprints of the same wire copy.
  startSourceRankPercentile: 0,
  endSourceRankPercentile: 50,
  includeSourceLocation: true,
  includeSourceRanking: true,
  includeArticleSentiment: true,
  includeArticleConcepts: true,
  includeArticleLocation: true,
})

/**
 * The question "who else has this story?" (1 token): the thirty articles of
 * today and yesterday nearest a title, by its words, from the stronger half of outlets.
 *
 * @param {string} title
 * @param {number} [now]
 */
export const titleArticles = (title, now = Date.now()) => ({
  resultType: 'articles',
  keyword: title,
  keywordSearchMode: 'simple',
  articlesSortBy: 'rel',
  articlesCount: 30,
  lang: 'eng',
  dataType: ['news'],
  isDuplicateFilter: 'skipDuplicates',
  dateStart: new Date(now - 86_400_000).toISOString().slice(0, 10),
  articleBodyLen: -1,
  startSourceRankPercentile: 0,
  endSourceRankPercentile: 50,
  includeSourceLocation: true,
  includeSourceRanking: true,
  includeArticleSentiment: true,
  includeArticleImage: true,
})

// ── What an event's articles make of it ──────────────────────────────

/** When an article ran, as the feed dates it. */
const ranAt = (a) => a?.dateTimePub || a?.dateTime

/**
 * The article an event's title and summary came from. Event Registry gives one
 * per language (`infoArticle: { eng: { url, dateTimePub, source, … } }`), like
 * the event's `title`, and without a body.
 *
 * The fetcher read `infoArticle.url`, which is never there: over the 74 cycles
 * from 2026-12-07 to 12-21, 23 of each cycle's 50 events had no link, no
 * outlet and no source, and merge-feeds.js dropped them as headline-only.
 *
 * @param {{ infoArticle?: any } | null | undefined} event
 * @returns {any | null}
 */
export function infoArticleOf(event) {
  const info = event?.infoArticle
  if (!isObject(info)) return null
  const article = isObject(info.eng) ? info.eng : info
  return typeof article.url === 'string' && article.url !== '' ? article : null
}

/**
 * An event's source panel, led by an article young enough for the pool.
 *
 * A story carries its lead article's time, and the merge drops it past the age
 * cap. The lead was the best-ranked outlet near the event whatever its hour,
 * so an event still being reported went out dated by yesterday's first report:
 * 6.9 of the 15.6 multi-source event panels a cycle were dropped that way
 * (2026-12-07 to 12-21), most of them bought with a token each.
 *
 * The panel is assembled from the fresh articles, and older ones only fill it
 * up to three. `fresh` is how many lead it, for the title: a headline from
 * yesterday must not stand over today's date. With nothing fresh the panel is
 * what `assemble` makes of everything, and the merge judges it as before.
 *
 * @param {any[]} articles
 * @param {(articles: any[]) => any[]} assemble the outlet-diversity rule
 * @param {{ now?: number, maxAgeMs?: number }} [opts]
 * @returns {{ panel: any[], fresh: number }}
 */
export function livePanel(articles, assemble, { now = Date.now(), maxAgeMs = MAX_FEED_AGE_MS } = {}) {
  const young = articles.filter((a) => isFreshFeedItem(ranAt(a), now, maxAgeMs))
  if (young.length === 0 || young.length === articles.length) {
    const panel = assemble(articles)
    return { panel, fresh: young.length === 0 ? 0 : panel.length }
  }
  const panel = [...assemble(young)]
  const fresh = panel.length
  const outlets = new Set(panel.map((a) => a.source?.title || ''))
  for (const a of assemble(articles.filter((x) => !young.includes(x)))) {
    if (panel.length >= 3) break
    if (outlets.has(a.source?.title || '')) continue
    outlets.add(a.source?.title || '')
    panel.push(a)
  }
  return { panel, fresh }
}

/**
 * The articles that become stories of their own: at most `slots`, at most
 * `perOutlet` from one outlet, each with the other articles fetched about its
 * event.
 *
 * Three things took slots and gave the selector nothing. An article past the
 * widest age the pool ever reaches is dropped at the merge whatever happens
 * (1.2 a cycle), and one past the usual cap (3.6 more) is only of use on a
 * thin cycle, so it goes last. An article about an event that already has a
 * story is that story again. And an article whose event was not among the
 * fifty stood alone while its siblings sat in the same answer.
 *
 * @param {any[]} candidates
 * @param {object} opts
 * @param {Map<string, any[]>} opts.byEvent every fetched article, by its event
 * @param {Set<string>} opts.usedEventUris events that already have a story
 * @param {Set<string>} opts.fingerprints headlines already in the feed; added to
 * @param {(title: string) => string} opts.fingerprintOf
 * @param {(a: any) => boolean} opts.isNiche outlets that go first
 * @param {number} [opts.now]
 * @param {number} [opts.slots]
 * @param {number} [opts.perOutlet]
 * @returns {{ groups: any[][], untitled: number }} each group led by its candidate
 */
export function pickStandalone(candidates, { byEvent, usedEventUris, fingerprints, fingerprintOf, isNiche, now = Date.now(), slots = 22, perOutlet = 3 }) {
  const rank = (a) => a.source?.ranking?.importanceRank || 999999
  const late = (a) => (isFreshFeedItem(ranAt(a), now) ? 0 : 1)
  const ordered = candidates
    .filter((a) => isFreshFeedItem(ranAt(a), now, MAX_WIDENED_AGE_MS))
    .sort((a, b) => late(a) - late(b) || Number(isNiche(b)) - Number(isNiche(a)) || rank(a) - rank(b))
  const taken = new Set(usedEventUris)
  /** @type {Record<string, number>} */
  const perOutletCount = {}
  /** @type {any[][]} */
  const groups = []
  let untitled = 0
  for (const a of ordered) {
    if (groups.length >= slots) break
    // A story of its own needs a headline.
    if (!hasHeadline(a)) { untitled++; continue }
    if (a.eventUri && taken.has(a.eventUri)) continue
    const fp = fingerprintOf(a.title)
    if (fingerprints.has(fp)) continue
    const outlet = a.source?.title || '?'
    if ((perOutletCount[outlet] || 0) >= perOutlet) continue
    perOutletCount[outlet] = (perOutletCount[outlet] || 0) + 1
    fingerprints.add(fp)
    if (a.eventUri) taken.add(a.eventUri)
    const siblings = a.eventUri ? (byEvent.get(a.eventUri) || []).filter((b) => b !== a && hasHeadline(b)) : []
    groups.push([a, ...siblings])
  }
  return { groups, untitled }
}

/**
 * Which events get one of the cycle's paid per-event calls, at most `budget`.
 *
 * The calls went to the biggest events not known to be covered. Over the 40
 * cycles from 2026-12-13 to 12-21, 139 of the 320 bought a panel for a story
 * the pipeline then dropped: 115 over a day old and 24 that the prefilter
 * matched to a published article by address or headline. So an event `repeats`
 * recognises is passed over, and one something fresh is known about (an article
 * already fetched, or the one its title came from) goes before one with none.
 * Size still orders each half, and the second half only fills what is left, so
 * the calls are never more than they were.
 *
 * @param {any[]} events by size, as the API gives them
 * @param {object} opts
 * @param {number} opts.budget
 * @param {(uri: string) => any[]} opts.articlesOf what is already fetched for an event
 * @param {(event: any, articles: any[]) => string | null} opts.repeats what the event would be dropped for, or null
 * @param {number} [opts.now]
 * @returns {{ targets: { uri: string, cov: number, preCount: number }[], skipped: { uri: string, cov: number, preCount: number, skipped: string }[] }}
 */
export function eventsToBuy(events, { budget, articlesOf, repeats, now = Date.now() }) {
  /** @type {{ uri: string, cov: number, preCount: number }[]} */
  const fresh = []
  /** @type {{ uri: string, cov: number, preCount: number }[]} */
  const rest = []
  /** @type {{ uri: string, cov: number, preCount: number, skipped: string }[]} */
  const skipped = []
  for (const event of events) {
    if (fresh.length >= budget) break
    const articles = articlesOf(event.uri)
    const row = { uri: event.uri, cov: event.totalArticleCount || 0, preCount: articles.length }
    const why = repeats(event, articles) ?? (articles.length >= 3 ? 'already>=3' : null)
    if (why) skipped.push({ ...row, skipped: why })
    else if ([...articles, infoArticleOf(event)].some((a) => a && isFreshFeedItem(ranAt(a), now))) fresh.push(row)
    else rest.push(row)
  }
  return { targets: [...fresh, ...rest].slice(0, budget), skipped }
}
