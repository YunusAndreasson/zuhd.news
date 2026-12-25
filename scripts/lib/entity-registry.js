// Static entity → indicator-id resolver.
//
// Maps known rich nouns (commodities, currencies, chokepoints, crypto,
// indices) to ids in the trends-registry catalog. Deterministic lookup,
// zero token cost — the moment a resolver match is unambiguous, we use it.
// Ambiguous mentions (rupee → PKR or INR? peso → MXN or ARS?) fall through
// to a Haiku disambiguation pass that uses article context.
//
import { MARKET_CATALOG } from './market-metadata.js'

// Adding new entries: drop a row below. Match is case-insensitive, whole-
// word, applied to article body text. `mention` strings with spaces match
// literal space-separated sequences ("Strait of Hormuz" matches verbatim).
// Shorter aliases listed before their longer forms is fine — extractor
// dedupes by resolved id per article.

/** @typedef {Object} EntityCandidate
 *  @property {string} id            An indicator id in the trends-registry catalog.
 *  @property {string} label         How Haiku is asked to tell them apart.
 */

/** @typedef {Object} EntityRule
 *  @property {string} mention       What to match in the article body.
 *  @property {string} indicatorId   Matching id in the trends-registry catalog.
 *  @property {string} kind          Semantic class for the mobile EntitySheet.
 *  @property {boolean} [ambiguous]  If true, only emit when disambiguation agrees.
 *  @property {boolean} [caseSensitive]
 *        Match the mention's own capitalisation. For a proper noun that is also
 *        an ordinary word or fragment: `Fed` is the central bank and "fed up"
 *        is not, `ECB` is a bank and no lowercase text is.
 *  @property {RegExp} [except]
 *        Phrases the word stands in for something else, taken out of the text
 *        before it is looked for. A chip under a story is a claim that the
 *        story is about the thing.
 *  @property {EntityCandidate[]} [candidates]
 *        The ordered options an ambiguous mention resolves between; the first
 *        is the fallback when Haiku errors out. Present on every `ambiguous`
 *        rule and read by scripts/extract-entities.js — and missing from this
 *        typedef until 2026-08-01, which is what made the rules below fail to
 *        typecheck against their own declared shape.
 */

/**
 * Index names that are something else first, so they never become a rule.
 * `IPC` is the famine classification this site maps; `SMI` and `AEX` are
 * acronyms before they are indices; `B3` is a vitamin. The S&P 500 is already
 * `sp500`, the series the rest of the site charts.
 */
const EXCHANGE_SKIP = new Set(['IPC', 'SMI', 'AEX', 'B3', 'S&P 500'])

/** The spellings prose actually uses, where they differ from the catalog's. */
const EXCHANGE_ALIASES = {
  tse: ['Nikkei'],
  bse: ['Sensex'],
  krx: ['Kospi'],
  bist: ['Borsa Istanbul'],
  tadawul: ['Tadawul'],
}

/** @type {EntityRule[]} */
export const ENTITY_RULES = [
  // ── Commodities ────────────────────────────────────────────────────────────
  { mention: 'gold',           indicatorId: 'paxg',       kind: 'commodity', except: /\bgold[- ](?:farm\w*|medal\w*|standards?|visas?|cards?|rush)\b|\bfarm\w* gold\b/gi },
  { mention: 'bullion',        indicatorId: 'paxg',       kind: 'commodity' },
  { mention: 'Brent crude',    indicatorId: 'brent',      kind: 'commodity' },
  { mention: 'Brent',          indicatorId: 'brent',      kind: 'commodity' },
  { mention: 'WTI crude',      indicatorId: 'wti',        kind: 'commodity' },
  { mention: 'WTI',            indicatorId: 'wti',        kind: 'commodity' },
  // Bare "oil" and "crude" default to Brent — our beat is overwhelmingly
  // petroleum; occasional non-oil uses ("olive oil") will over-match, which
  // is acceptable noise for v1. Haiku-disambiguation can refine later.
  { mention: 'crude oil',      indicatorId: 'brent',      kind: 'commodity' },
  { mention: 'oil',            indicatorId: 'brent',      kind: 'commodity' },
  { mention: 'crude',          indicatorId: 'brent',      kind: 'commodity' },
  { mention: 'natural gas',    indicatorId: 'natgas-hh',  kind: 'commodity' },
  { mention: 'Henry Hub',      indicatorId: 'natgas-hh',  kind: 'commodity' },
  { mention: 'TTF',            indicatorId: 'natgas-ttf', kind: 'commodity' },
  { mention: 'wheat',          indicatorId: 'wheat',      kind: 'commodity' },
  { mention: 'rice',           indicatorId: 'rice',       kind: 'commodity' },
  { mention: 'copper',         indicatorId: 'copper',     kind: 'commodity' },
  // Not bare "silver": that is a medal, a lining and a screen more often than
  // it is a metal.
  { mention: 'silver price',   indicatorId: 'xag',        kind: 'commodity' },
  { mention: 'silver futures', indicatorId: 'xag',        kind: 'commodity' },
  // The US retail price, so the mention names the US: bare "gasoline" and
  // "pump prices" hung it off Italian and Pakistani fuel caps in a replay.
  { mention: 'US gasoline',    indicatorId: 'us-gas-retail', kind: 'commodity' },
  { mention: 'US gas prices',  indicatorId: 'us-gas-retail', kind: 'commodity' },
  { mention: 'American gas prices', indicatorId: 'us-gas-retail', kind: 'commodity' },

  // ── Indices / macro ────────────────────────────────────────────────────────
  { mention: 'S&P 500',        indicatorId: 'sp500',      kind: 'index' },
  { mention: 'Nasdaq',         indicatorId: 'nasdaq100',  kind: 'index' },
  { mention: 'NASDAQ',         indicatorId: 'nasdaq100',  kind: 'index' },
  { mention: 'VIX',            indicatorId: 'vix',        kind: 'index' },
  { mention: '10-year yield',  indicatorId: 'us-10y',     kind: 'index' },
  { mention: '10-year Treasury', indicatorId: 'us-10y',   kind: 'index' },
  // How a headline names it: "Treasury yields highest since 2002" carries no
  // "10-year", and the benchmark is what an unqualified one means.
  { mention: 'Treasury yield', indicatorId: 'us-10y',     kind: 'index' },
  { mention: 'Federal Reserve', indicatorId: 'fed-funds', kind: 'index' },
  { mention: 'Fed',            indicatorId: 'fed-funds',  kind: 'index', caseSensitive: true },
  { mention: 'FOMC',           indicatorId: 'fed-funds',  kind: 'index' },
  { mention: 'European Central Bank', indicatorId: 'ecb-rate', kind: 'index' },
  { mention: 'ECB',            indicatorId: 'ecb-rate',   kind: 'index', caseSensitive: true },
  // US-only series, so every mention names the US: bare "inflation" or
  // "unemployment" would hang an American print off a story about Turkey.
  { mention: 'US inflation',   indicatorId: 'us-cpi',     kind: 'index' },
  { mention: 'U.S. inflation', indicatorId: 'us-cpi',     kind: 'index' },
  { mention: 'US consumer prices', indicatorId: 'us-cpi', kind: 'index' },
  { mention: 'US unemployment', indicatorId: 'us-unemployment', kind: 'index' },
  { mention: 'US jobless',     indicatorId: 'us-unemployment', kind: 'index' },
  { mention: 'nonfarm payrolls', indicatorId: 'us-unemployment', kind: 'index' },
  { mention: 'payrolls',       indicatorId: 'us-unemployment', kind: 'index' },
  // The rates added 2026-10-03. A central bank is named for itself, never
  // for its country: "Turkey" is not a mention of Turkey's policy rate.
  { mention: 'Bank of England', indicatorId: 'boe-rate',  kind: 'index' },
  { mention: 'Bank of Japan',  indicatorId: 'boj-rate',   kind: 'index' },
  { mention: 'BOJ',            indicatorId: 'boj-rate',   kind: 'index', caseSensitive: true },
  { mention: 'Turkish central bank', indicatorId: 'tcmb-rate', kind: 'index' },
  { mention: "People's Bank of China", indicatorId: 'pboc-rate', kind: 'index' },
  { mention: 'PBOC',           indicatorId: 'pboc-rate',  kind: 'index', caseSensitive: true },
  { mention: 'loan prime rate', indicatorId: 'pboc-rate', kind: 'index' },
  { mention: 'Bank of Russia', indicatorId: 'cbr-rate',   kind: 'index' },
  { mention: 'Russian central bank', indicatorId: 'cbr-rate', kind: 'index' },
  { mention: 'Selic',          indicatorId: 'bcb-rate',   kind: 'index' },
  { mention: 'Bank Indonesia', indicatorId: 'bi-rate',    kind: 'index' },
  { mention: '2-year yield',   indicatorId: 'us-2y',      kind: 'index' },
  { mention: 'two-year yield', indicatorId: 'us-2y',      kind: 'index' },
  { mention: '2-year Treasury', indicatorId: 'us-2y',     kind: 'index' },
  { mention: 'US mortgage rates', indicatorId: 'us-mortgage', kind: 'index' },
  { mention: '30-year mortgage', indicatorId: 'us-mortgage', kind: 'index' },
  { mention: 'eurozone inflation', indicatorId: 'ez-cpi', kind: 'index' },
  { mention: 'euro zone inflation', indicatorId: 'ez-cpi', kind: 'index' },
  { mention: 'euro area inflation', indicatorId: 'ez-cpi', kind: 'index' },

  // ── Currencies — unambiguous by name ───────────────────────────────────────
  { mention: 'yen',            indicatorId: 'fx-jpy',     kind: 'currency' },
  { mention: 'lira',           indicatorId: 'fx-try',     kind: 'currency' },
  { mention: 'rupiah',         indicatorId: 'fx-idr',     kind: 'currency' },
  { mention: 'naira',          indicatorId: 'fx-ngn',     kind: 'currency' },
  { mention: 'taka',           indicatorId: 'fx-bdt',     kind: 'currency' },
  { mention: 'yuan',           indicatorId: 'fx-cny',     kind: 'currency' },
  { mention: 'renminbi',       indicatorId: 'fx-cny',     kind: 'currency' },
  { mention: 'ruble',          indicatorId: 'fx-rub',     kind: 'currency' },
  { mention: 'rand',           indicatorId: 'fx-zar',     kind: 'currency' },
  { mention: 'euro',           indicatorId: 'fx-eur',     kind: 'currency' },
  { mention: 'Brazilian real', indicatorId: 'fx-brl',     kind: 'currency' },
  // Ambiguous — require a Haiku disambiguation pass. The extractor batches
  // each ambiguous match into one Haiku call per cycle, resolves by article
  // context, and writes the winner. Structure: `candidates` is the ordered
  // list of possible indicator ids; first entry is the default fallback if
  // Haiku errors out. `peso` intentionally isn't listed here — MXN is the
  // only peso in the catalog, so bare `peso` resolves deterministically.
  {
    mention: 'rupee',
    indicatorId: 'fx-inr',
    kind: 'currency',
    ambiguous: true,
    candidates: [
      { id: 'fx-inr', label: 'Indian rupee (INR)' },
      { id: 'fx-pkr', label: 'Pakistani rupee (PKR)' },
    ],
  },
  { mention: 'peso', indicatorId: 'fx-mxn', kind: 'currency' }, // MXN is the only peso in catalog
  {
    mention: 'pound',
    indicatorId: 'fx-egp',
    kind: 'currency',
    // A weight: "a 780-pound pump".
    except: /\d-pounds?\b/gi,
    ambiguous: true,
    candidates: [
      { id: 'fx-egp', label: 'Egyptian pound (EGP)' },
      { id: 'fx-lbp', label: 'Lebanese pound (LBP)' },
    ],
  },

  // ── Crypto ─────────────────────────────────────────────────────────────────
  { mention: 'Bitcoin',        indicatorId: 'btc',        kind: 'crypto' },
  { mention: 'BTC',            indicatorId: 'btc',        kind: 'crypto' },
  { mention: 'Ethereum',       indicatorId: 'eth',        kind: 'crypto' },
  { mention: 'ETH',            indicatorId: 'eth',        kind: 'crypto' },
  { mention: 'Monero',         indicatorId: 'xmr',        kind: 'crypto' },
  { mention: 'XMR',            indicatorId: 'xmr',        kind: 'crypto' },
  // Names and tickers only. Not "Ripple" (the company, not the coin), not
  // bare "Tron" (a film) and not "SOL", "LINK" or "HYPE", which are words.
  { mention: 'BNB',            indicatorId: 'bnb',        kind: 'crypto', caseSensitive: true },
  { mention: 'XRP',            indicatorId: 'xrp',        kind: 'crypto', caseSensitive: true },
  { mention: 'Solana',         indicatorId: 'sol',        kind: 'crypto' },
  { mention: 'TRX',            indicatorId: 'trx',        kind: 'crypto', caseSensitive: true },
  { mention: 'Zcash',          indicatorId: 'zec',        kind: 'crypto' },
  { mention: 'Hyperliquid',    indicatorId: 'hype',       kind: 'crypto' },
  { mention: 'Dogecoin',       indicatorId: 'doge',       kind: 'crypto' },
  { mention: 'Chainlink',      indicatorId: 'link',       kind: 'crypto' },

  // ── Chokepoints ────────────────────────────────────────────────────────────
  //
  // **These resolve to `cp:<id>`, matching `content/.chokepoints.json`, and used
  // to resolve to `portwatch-*` ids that do not exist** (corrected 2026-08-08).
  //
  // The registry was written against `trends-registry.js`, which declares eight
  // portwatch indicators — but that source landed no row in the trends payload
  // from 2026-04-28 to 2026-09-04: PortWatch re-published its `date` field as a
  // string and the fetcher's numeric compare dropped every row, silently (fixed
  // 2026-09-04; see the pipeline design record). The aliases stay regardless:
  // `cp:*` is what the chokepoint sheet opens, and the `portwatch-*` rows are a
  // different series — tankers at Hormuz, not all ships.
  // So every one of these pointed at an id the payload never carried, and
  // `indicatorMap` in `build.js` — which exists precisely so a chip cannot open
  // an empty sheet — silently dropped all of them. Measured at the time of the
  // fix: **305 articles carried a `portwatch-*` id and not one rendered a
  // chip.** The failure was invisible from either end; the frontmatter looked
  // populated and the page looked like an article that simply had no entities.
  //
  // `ENTITY_ID_ALIASES` below remaps the published frontmatter rather than
  // rewriting 305 files, so the corpus stays untouched and the fix is one
  // reversible table.
  { mention: 'Strait of Hormuz',indicatorId: 'cp:hormuz',            kind: 'chokepoint' },
  { mention: 'Hormuz',         indicatorId: 'cp:hormuz',             kind: 'chokepoint' },
  { mention: 'Bab-el-Mandeb',  indicatorId: 'cp:bab-el-mandeb',      kind: 'chokepoint' },
  { mention: 'Bab el-Mandeb',  indicatorId: 'cp:bab-el-mandeb',      kind: 'chokepoint' },
  { mention: 'Suez Canal',     indicatorId: 'cp:suez',               kind: 'chokepoint' },
  { mention: 'Suez',           indicatorId: 'cp:suez',               kind: 'chokepoint' },
  { mention: 'Panama Canal',   indicatorId: 'cp:panama',             kind: 'chokepoint' },
  { mention: 'Strait of Malacca', indicatorId: 'cp:malacca',         kind: 'chokepoint' },
  { mention: 'Malacca Strait', indicatorId: 'cp:malacca',            kind: 'chokepoint' },
  { mention: 'Taiwan Strait',  indicatorId: 'cp:taiwan',             kind: 'chokepoint' },
  { mention: 'Dover Strait',   indicatorId: 'cp:dover',              kind: 'chokepoint' },
  { mention: 'English Channel',indicatorId: 'cp:dover',              kind: 'chokepoint' },
  { mention: 'Strait of Gibraltar', indicatorId: 'cp:gibraltar',     kind: 'chokepoint' },
  { mention: 'Gibraltar Strait', indicatorId: 'cp:gibraltar',        kind: 'chokepoint' },
  { mention: 'Bosporus',       indicatorId: 'cp:bosporus',           kind: 'chokepoint' },
  { mention: 'Bosphorus',      indicatorId: 'cp:bosporus',           kind: 'chokepoint' },
  { mention: 'Kerch Strait',   indicatorId: 'cp:kerch',              kind: 'chokepoint' },
  { mention: 'Cape of Good Hope', indicatorId: 'cp:cape-of-good-hope', kind: 'chokepoint' },

  // ── Exchanges ──────────────────────────────────────────────────────────────
  // `kind: 'index'` because `EntityKind` is a published union; the app reads
  // an exchange through the same sheet as any other index.
  ...exchangeRules(),
]

/**
 * One rule per drawn exchange, from `MARKET_CATALOG` rather than a second list
 * of the same thirty names. Case-sensitive, because an index name is a proper
 * noun and its lowercase twin ("set index", "dax") is not.
 *
 * Until these existed no article carried an `mkt:*` id at all, and the market
 * signal join's first arm (`entityIds.includes('mkt:…')`) matched nothing.
 */
function exchangeRules() {
  const rules = []
  for (const m of MARKET_CATALOG) {
    if (!m.available) continue
    const mentions = new Set([m.name, m.indexName, ...(EXCHANGE_ALIASES[m.id] || [])])
    for (const mention of mentions) {
      if (!mention || EXCHANGE_SKIP.has(mention)) continue
      rules.push({ mention, indicatorId: `mkt:${m.id}`, kind: 'index', caseSensitive: true })
    }
  }
  return rules
}

/**
 * Published frontmatter ids that have been renamed, old → new.
 *
 * Read wherever an article's `entities[]` is resolved against a catalog. The
 * corpus is append-only in practice — 7,847 files, each one a published record
 * with its own git history — so a rename is a lookup, not a migration. Drop an
 * entry only once no article on disk carries the old id.
 */
const ENTITY_ID_ALIASES = {
  'portwatch-hormuz-tanker': 'cp:hormuz',
  'portwatch-bab-container': 'cp:bab-el-mandeb',
  'portwatch-suez-total': 'cp:suez',
  'portwatch-panama-total': 'cp:panama',
  'portwatch-malacca-total': 'cp:malacca',
  'portwatch-taiwan-total': 'cp:taiwan',
  'portwatch-dover-total': 'cp:dover',
  'portwatch-gibraltar-total': 'cp:gibraltar',
}

/**
 * A company's second listing → its home listing: one company, one `stocks:` id.
 *
 * The entity stage's scan names a company by whichever listing the model
 * reaches for that day (its prompt asks for "the main ADR when one exists"),
 * and every ticker it names becomes its own chart and its own card. Deutsche
 * Bank went in as `stocks:DBK.DE` for five stories and as `stocks:DB`, the New
 * York line, for two; on 2026-11-20 the dispatch gave the two cards one leak's
 * news in nearly one sentence (`corpus.test.js`, "no two instruments ship the
 * same explanation"). The home listing wins, as `symbol` does in
 * `company-metadata.js`: the week's move is the share's, not the share's plus
 * the exchange rate's.
 *
 * Unlike a rename, an entry here is never dropped: the scan is mapped through
 * it (`parseStockMentions`), and so are the trends rows the dispatch narrates
 * and the stock rows a snapshot carries. Editorial: an entry is a company
 * known to be one issuer, never a name match (`WOW.AX` and `WHL.JO` are two
 * Woolworths).
 */
const LISTING_ALIASES = {
  'stocks:DB': 'stocks:DBK.DE',
}

/** Resolve a possibly-renamed indicator id, or a second listing, to its current form. */
export const canonicalIndicatorId = (id) => ENTITY_ID_ALIASES[id] ?? LISTING_ALIASES[id] ?? id

/** The rules, longest mention first, which is the order `extractEntities` tries
 *  them in. An indicator keeps the first rule of its own that matched, so the
 *  mention recorded for `cp:hormuz` is "Strait of Hormuz" and not the "Hormuz"
 *  inside it.
 *
 *  That is all the order does. Nothing reads where in the text a match stands,
 *  so a longer rule does not hide a shorter one that names another series:
 *  "2-year Treasury yield" resolves to `us-2y` and, through "Treasury yield",
 *  to `us-10y` as well. */
const ENTITY_RULES_SORTED = [...ENTITY_RULES].sort(
  (a, b) => b.mention.length - a.mention.length,
)

/** Regex-safe pattern for one mention — whole-word where possible. "Bitcoin"
 *  shouldn't match "Bitcoins" (plural). Handle punctuation and ampersands. */
function mentionToRegex(mention, { caseSensitive = false } = {}) {
  const escaped = mention.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // Word-boundary both sides; allow optional 's' for plural nouns at the end
  // so "rupees" / "tankers" still match — but block "Hormuzian" (letters).
  return new RegExp(`\\b${escaped}(?:s)?\\b`, caseSensitive ? 'g' : 'gi')
}

/**
 * Whole-tag matcher for a `topicTags` entry.
 *
 * **Not a bare `includes`, and the reason is on the record.** `build.js` matched
 * exchange `topicTags` by substring until `smi` — the Swiss index — matched
 * "transmission" and hung eight unrelated technology stories off Zurich. Short
 * tickers are exactly what a market catalog is full of. The boundary is on the
 * whole tag rather than on each word, so multi-word tags like `red sea` still
 * match as a phrase.
 *
 * Lives here for the callers that ask this question of a story: `matchesAnyTag`
 * below, which is how the narrators join an instrument to the stories that
 * name it, and the indicator offer (`lib/indicator-offer.js`). The bug above is
 * what a second copy costs.
 */
export const tagMatcher = (tag) => {
  const escaped = String(tag).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`)
}

/** True when any of `tags` appears as a whole tag in `haystack`.
 *  `haystack` must already be lowercased — callers build it once per article
 *  and test it against many tag sets. */
export const matchesAnyTag = (tags, haystack) =>
  (tags || []).some((t) => tagMatcher(String(t).toLowerCase()).test(haystack))

/**
 * Scan one article for entity mentions. Returns:
 *   - resolved: entities with concrete indicatorIds ready for frontmatter
 *   - pending:  ambiguous matches awaiting a Haiku disambiguation pass
 *
 * `pending` entries carry `candidates` so the Haiku call has the full choice
 * space per mention. The caller resolves them in one batched call across the
 * whole cycle, then merges back into `resolved`.
 *
 * **`concepts` is scanned alongside the body**, and it is the cleaner of the
 * two signals: the selector emits Wikipedia-backed concept labels, so a story
 * whose subject is the Strait of Hormuz carries it as a concept whether or not
 * the 450-character body ever names it. Body-only matching was leaving
 * article→indicator coverage at 16% of the corpus.
 *
 * Lives in the registry rather than in `extract-entities.js` because
 * `attach-indicators.js` resolves the *same* question one stage earlier, over a
 * selection entry rather than a written article, and two copies of a matcher
 * are two answers to "is this story about oil".
 *
 * @param {string} body                Article body, or any prose to scan.
 * @param {Array<string|{label?: string}>} [concepts]  Concept labels.
 */
export function extractEntities(body, concepts = []) {
  const conceptText = (Array.isArray(concepts) ? concepts : [])
    .map((c) => (c && typeof c === 'object' ? c.label : c))
    .filter((s) => typeof s === 'string')
    .join('\n')
  const haystack = [typeof body === 'string' ? body : '', conceptText].join('\n')
  if (!haystack.trim()) return { resolved: [], pending: [] }

  const resolved = new Map() // key: indicatorId
  const pending = []

  for (const rule of ENTITY_RULES_SORTED) {
    const re = mentionToRegex(rule.mention, rule)
    const match = re.exec(rule.except ? haystack.replace(rule.except, ' ') : haystack)
    if (!match) continue
    if (rule.ambiguous) {
      // Defer — Haiku resolves with article context in the batch pass.
      pending.push({
        mention: match[0],
        candidates: rule.candidates || [{ id: rule.indicatorId, label: rule.indicatorId }],
        kind: rule.kind,
      })
      continue
    }
    if (!resolved.has(rule.indicatorId)) {
      resolved.set(rule.indicatorId, {
        mention: match[0],
        indicatorId: rule.indicatorId,
        kind: rule.kind,
      })
    }
  }
  // "Natural gas" is a price for each side of the ocean. A story that links
  // countries and not the United States is not about the American one: that
  // chip stood under a Nigerian pipeline and Iranian power cuts (2026-12).
  const american = resolved.get('natgas-hh')
  const linked = [...haystack.matchAll(/\]\(country:([A-Z]{2})\)/g)].map((m) => m[1])
  if (american && linked.length > 0 && !linked.includes('US') && !/\bHenry Hub\b/i.test(haystack)) {
    resolved.delete('natgas-hh')
    if (!resolved.has('natgas-ttf')) resolved.set('natgas-ttf', { ...american, indicatorId: 'natgas-ttf' })
  }
  return { resolved: [...resolved.values()], pending }
}
