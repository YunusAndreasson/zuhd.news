import { readFileSync, writeFileSync, mkdirSync, readdirSync, cpSync, existsSync, rmSync, statSync } from 'node:fs'
import { transformSync } from 'esbuild'
import { join, basename } from 'node:path'
import { createHash } from 'node:crypto'
import { parseFrontmatter } from './lib/frontmatter.js'
import { isThermallyRelevant, nearestStories } from './lib/firms.js'
import { countryTotals, ISO3_TO_ISO2, PHASE_NAMES, publishable, windowCoveringDay } from './lib/ipc.js'
import { splitBlocks } from './lib/blocks.js'
import { SV_WINDOW_MS, eventTime as svEventTime, svFeedItem } from './lib/sv-payload.js'
import { CARD_VERSION } from './lib/card-version.js'
import { buildCategoryOgPng, buildOgPng, buildSiteOgPng } from './lib/og-image.js'
import { buildIgJpeg, IG_FEED, IG_STORY, igCardInputs } from './lib/ig-image.js'
import { MAPLIBRE_V, buildIslands } from './build/islands.js'
import { basemapVersion, drawnCountryCodes, writeBasemap } from './build/basemap.js'
import { buildCountryPages } from './build/country-pages.js'
import { buildCountryMetrics } from './build/country-metrics.js'
import { buildEntityPages } from './build/entity-pages.js'
import { placeFinders, storyCountries } from './build/country-at.js'
import { locatorHtml } from './build/locator.js'
import { printedFeed } from './build/printed-feed.js'
import { storyChartHtml, storyChartId } from './build/story-chart.js'
import { pathOf } from './lib/datasets.js'
import { readJson } from './lib/json-file.js'
import { latestTrendsPath } from './lib/trends-snapshot.js'
import { canonicalIndicatorId } from './lib/entity-registry.js'
import { loadShared } from './build/shared-ts.js'
import {
  formatDate,
  parseCorrections,
  renderCorrections,
  renderIsnad,
} from './lib/article-chain.js'
import { escHtml, escXml, smartQuotes } from './lib/html.js'
import { cssToken, pageCss, writePage } from './lib/page-css.js'
import { publishedItems } from './lib/dispatch.js'
import { namedOutlets } from './lib/outlet-names.js'
import { ARCHETYPE_HEADER, siteFooter, WORDMARK } from './lib/site-chrome.js'
import { dayLabel, fullDay } from './lib/period.js'
import { storyDays } from './build/story-days.js'
import { bundleIslands, scratchDir } from './lib/island-bundle.js'
import { publishedTimesSoon } from './lib/published-at.js'
import { pruneOlderThan } from './lib/prune-cache.js'
import { openStampLedger } from './lib/stable-stamp.js'
import { companiesPayload } from './lib/companies.js'
import { onVenueList } from './lib/stock-mentions.js'
import { aiModelsPayload } from './lib/ai-models.js'
import { ROOT } from './lib/paths.js'
import { readPushChoice } from './lib/push-choice.js'
import { buildArchiveIndex } from './build/archive-index.js'
import { buildDayPages } from './build/day-pages.js'
import { buildExplorePage, buildSubjectIndex } from './build/explore-page.js'
import { dayWords } from './lib/story-rows.js'
import { aboutRowHtml, storyThreadHtml, storyThreadJson } from './build/story-thread.js'
import { buildSubjectPages } from './build/subject-pages.js'
import { worldSvg } from './build/world-map.js'
import { editionSwitch } from './lib/cycle-edition.js'

const CONTENT_DIR = join(ROOT, 'content', 'articles')
const DIST_DIR = join(ROOT, 'dist')
const TEMPLATES_DIR = join(ROOT, 'templates')

/** Days of articles that get a page of their own. */
const BUILD_WINDOW_DAYS = 14
// Asked first and read at `addTimes`: git takes 1.5 s over it, on another core.
const addTimesSoon = publishedTimesSoon(ROOT, BUILD_WINDOW_DAYS)

const CATEGORY_ORDER = ['politics', 'economy', 'science', 'tech']

const { CATEGORY_COLOUR, FALLBACK_CATEGORY_COLOUR, metricName } = await import(
  await bundleIslands(scratchDir('page-labels'), [
    { path: 'public/islands/_map/style.ts', names: ['CATEGORY_COLOUR', 'FALLBACK_CATEGORY_COLOUR'] },
    { path: 'public/islands/_map/format.ts', names: ['metricName'] },
  ], 'page-labels.mjs')
)

// Convert structured timeline array to HTML for web rendering
const contextToHtml = (timeline) => {
  if (!Array.isArray(timeline) || timeline.length === 0) return ''
  let html = ''
  for (const entry of timeline) {
    if (entry.heading) {
      html += `<p class="context-heading">${entry.heading}</p><p>${entry.body}</p>`
    } else {
      html += `<p>${entry.body}</p>`
    }
  }
  return html
}
const WINDOW_MS = 24 * 60 * 60 * 1000
const MIN_PER_CATEGORY = 10
const MAX_PER_CATEGORY = 13

// Pipeline-emitted country tags use the `country:XX` href scheme
// (e.g. `[Iran](country:IR)`). On the web these rewrite to the new
// /country/XX pages; mobile keeps the custom scheme via the markdown
// renderer's URL handler.
const rewriteLinkHref = (href) => {
  const m = href.match(/^country:([A-Za-z]{2})$/)
  if (m) return `/country/${m[1].toUpperCase()}`
  return href
}

// The links a body may carry beside a country tag, the last of them our own
// addresses, for the contact and privacy pages. The body is a
// model's reading of feed text, and this HTML reaches `innerHTML` on the map's
// card, so a `javascript:` href stays prose.
const SAFE_HREF = /^(https?:\/\/|\/|mailto:[\w.]+@zuhd\.news$)/

// Quotes are left for `smartQuotes`, which curls them; every other character
// that could open a tag or an entity is text. An entity already written out
// stays one.
const escapeProse = (md) =>
  md.replace(/&(?!#?\w+;)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const markdownToHtml = (md) => {
  const html = smartQuotes(escapeProse(md))
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    .replace(/^# (.+)$/gm, '<h1>$1</h1>')
    .replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, text, href) => {
      const rewritten = rewriteLinkHref(href)
      const isCountry = rewritten.startsWith('/country/')
      if (isCountry) {
        const iso2 = rewritten.replace('/country/', '')
        // A code we publish no page for stays as prose — see
        // `ROUTABLE_COUNTRIES`. Linking it offers the reader a 404 and a
        // preview sheet that can only say it failed.
        if (!ROUTABLE_COUNTRIES.has(iso2)) return text
        // Country tags are popover triggers: the island-loader intercepts
        // primary clicks via `data-island` and opens the country-preview
        // sheet inline. The href stays as a real URL so middle-click /
        // Cmd-click / right-click still navigate to the full profile, and
        // the link works without JS.
        return `<a href="${rewritten}" class="country-link" data-island="country-preview" data-iso="${iso2}">${text}</a>`
      }
      if (!SAFE_HREF.test(rewritten)) return text
      return `<a href="${rewritten.replace(/"/g, '%22')}">${text}</a>`
    })
    .replace(/^---$/gm, '<hr>')

  const result = []
  let inList = false
  for (const line of html.split('\n')) {
    if (line.startsWith('- ')) {
      if (!inList) { result.push('<ul>'); inList = true }
      result.push(`<li>${line.slice(2)}</li>`)
    } else {
      if (inList) { result.push('</ul>'); inList = false }
      if (line.trim() === '') continue
      if (!line.startsWith('<h') && !line.startsWith('<hr') && !line.startsWith('<ul') && !line.startsWith('<li'))
        result.push(`<p>${line}</p>`)
      else
        result.push(line)
    }
  }
  if (inList) result.push('</ul>')
  return result.join('\n')
}

// A leading `Location — ` prefix, matched wherever the body's own dateline
// needs to be found or removed — `buildArticle` below re-styles it into a
// separate span, and the map's lead sentences (`mapLeads`) strip it outright
// because the popup already states the place in its kicker line, and printing
// it a second time as the paragraph's own first word pushed the sentence a
// city name to the right of every other row's margin.
const DATELINE_RE = /^([^\n—]+?)\s+—\s+/

const buildArticle = (filename, dir = CONTENT_DIR) => {
  const raw = readFileSync(join(dir, filename), 'utf-8')
  const { meta, body } = parseFrontmatter(raw)

  const sources = namedOutlets(Array.isArray(meta.sources) ? meta.sources : [])

  const corrections = parseCorrections(meta)
  const sourcemark = renderCorrections(corrections) + renderIsnad(sources, body, FRAMING, meta)

  // `concepts` stays in the parsed article so API consumers (feed.json,
  // mobile) keep getting the list, but we no longer append a concept-chip
  // strip to the reader's HTML body.
  const concepts = Array.isArray(meta.concepts) ? meta.concepts : []

  // Both surfaces use the same prose. The map card gives the place its own
  // line; in the reader it runs into the lede with the original dash.
  const datelineMatch = body.match(DATELINE_RE)
  const strippedBody = datelineMatch ? body.slice(datelineMatch[0].length) : body
  const renderedHtml = markdownToHtml(strippedBody)
  const dateline = datelineMatch ? escHtml(datelineMatch[1].trim()) : ''
  const withDateline = (prefix) => dateline ? renderedHtml.replace(/^<p>/, () => `<p>${prefix}`) : renderedHtml

  const slug = basename(filename, '.md')
  return {
    slug, meta, body, sources, concepts, corrections,
    // When the article last changed, as opposed to when it was published. Null
    // for the overwhelming majority; where it is set it drives `dateModified`
    // in the article's structured data and `<updated>` in the Atom feed, which
    // is what "issued openly" means on a site with no comment section and no
    // newsletter — the correction reaches a subscriber through the channel
    // they already have rather than sitting on a page nobody revisits.
    correctedAt: corrections.length ? corrections[corrections.length - 1].date : null,
    prose: withDateline(`<strong class="article-dateline">${dateline}</strong> — `),
    sourcemark,
    bodyHtmlBare: withDateline(`<span class="article-dateline">${dateline}</span>`),
    title: smartQuotes(meta.title || 'Untitled'),
    dateFormatted: formatDate(meta.date),
    sourceCount: sources.length,
  }
}

// Applies rolling window per category; returns raw article objects grouped by category.
// Shared by homepage and API — each consumer maps to its own shape.
const groupByWindow = (sorted, cutoff) => {
  const grouped = {}
  for (const a of sorted) {
    const cat = a.meta.category || 'uncategorised'
    // biome-ignore lint/suspicious/noAssignInExpressions: the (x ??= []) group-by idiom, in statement position. The rule is here for `if (a = b)`.
    const list = grouped[cat] ??= []
    if (list.length >= MAX_PER_CATEGORY) continue
    if (a.addedAt >= cutoff || list.length < MIN_PER_CATEGORY) list.push(a)
  }
  return grouped
}

// Extract a clean OG/meta description from body: first 1-2 sentences, ≤170 chars.
const buildDescription = (body) => {
  if (!body) return 'Global news, no noise. Concise world news, curated by AI.'
  const firstPara = body.trim().split(/\n{2,}/)[0] || body.trim()
  const plain = smartQuotes(firstPara.replace(/[*_`#>]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')).trim()
  if (plain.length <= 170) return plain
  const cut = plain.slice(0, 167)
  const lastSpace = cut.lastIndexOf(' ')
  return `${lastSpace > 120 ? cut.slice(0, lastSpace) : cut}…`
}

// Background disclosure — matches the homepage reader's plain
// <details class="article-context"> affordance so /a/{slug} and the
// in-pane reader render identically.
const threadBlockHtml = (threadCtx) => {
  if (!threadCtx) return ''
  const bodyHtml = contextToHtml(threadCtx)
  if (!bodyHtml) return ''
  return `<details class="article-context"><summary class="context-label">Background</summary><div class="context-body">${bodyHtml}</div></details>`
}

// Entity strip — the reader-facing affordance for an article's
// frontmatter entities[]. Rendered as <a href="/e/{id}"> so no-JS
// clients and crawlers still follow through to the full page; the
// `entity-strip` island then unfolds the series *under the strip*, in
// place. It used to carry `data-island="entity-sheet"`, which threw a
// 44rem dialog and a scrim over the article being read to show a chart
// and a list of other articles to go and read — the same navigation the
// map's story card was fixed for, wearing a modal's clothes. Only
// entries whose indicatorId actually corresponds to a trends snapshot
// get rendered — anything else (e.g. the old `stocks:MRNA` shape we
// don't ship series for) is silently dropped.
const entityStripHtml = (meta, indicatorMap) => {
  // Less the one the page's own chart draws, which is the way into it.
  const drawn = storyChartId(meta, indicatorMap, canonicalIndicatorId)
  const rendered = followedSeries(meta, indicatorMap)
    .filter((e) => e.indicatorId !== drawn)
    .map((e) => {
      const ind = indicatorMap.get(e.indicatorId)
      return `<a class="article-entity-chip" href="/e/${escHtml(e.indicatorId)}" data-id="${escHtml(e.indicatorId)}"><span class="article-entity-chip-label">${escHtml(ind.label || e.mention || e.indicatorId)}</span></a>`
    })
  if (!rendered.length) return ''
  // The island mounts on the wrapper and appends its panel there, so the chart
  // opens as a sibling *below* the chip row rather than inside a flex line.
  return `<div class="article-entities-block" data-island-auto="entity-strip"><aside class="article-entities" aria-label="Related entities"><span class="label article-entities-label">Follows</span>${rendered.join('')}</aside></div>`
}

/**
 * The series a story follows that this build publishes, for the article's strip
 * and the map card's.
 *
 * Through the alias table first: a published article names the id that was
 * current when it was written, and the chip has to point at the page that
 * exists now. Less the share of the company its chart already draws, which is
 * tagged by its ticker and would stand beside the chart as a second one.
 */
const followedSeries = (meta, indicatorMap) => {
  const drawn = typeof meta.chart === 'string' ? canonicalIndicatorId(meta.chart.trim()) : ''
  return (Array.isArray(meta.entities) ? meta.entities : [])
    .map((e) => (e?.indicatorId ? { ...e, indicatorId: canonicalIndicatorId(e.indicatorId) } : e))
    .filter((e) => e?.indicatorId && indicatorMap?.has(e.indicatorId))
    .filter((e) => !drawn || companyByTicker.get(e.indicatorId) !== drawn)
}

// When the story happened.
//
// `addedAt` is the markdown file's mtime — when zuhd published — which drifts
// from when the thing actually happened and resets whenever a file is
// rewritten. The editor stage rewrites, and the pipeline writes a whole cycle
// in one burst, so mtime collapses to *one value per cycle*: a 49-article feed
// carried 12 distinct `addedAt` values, twelve stories all reading "now", and
// the freshest-looking item on the page was 38 hours old.
//
// This was already the read for the heatmap's decay curve and the map's
// timeline scrubber, which have always meant "when it happened". It is now the
// read for the feed order and for every relative timestamp too — the frontmatter
// date, falling back to mtime only if it is unparseable.
const eventTime = (a) => {
  const parsed = a.meta.date ? Date.parse(a.meta.date) : NaN
  return Number.isFinite(parsed) ? parsed : Math.round(a.addedAt)
}

// The kicker's date. `island-loader.js` turns it into "3h ago", the same as
// mobile/lib/article-utils.formatTimeAgo: a page is built hours before it is
// read, and an age printed here stays "17m ago" until the next cycle.
const formatKickerDate = (addedAt) => {
  // Day first and UTC, as every other date the build prints, and the month
  // from `period.js`'s table: with no locale this was the build machine's
  // (`Sep 26` over a footer that read `26 September`), and en-GB's own short
  // September is `Sept` on this ICU and `Sep` on an older one.
  const [month, day] = dayLabel(addedAt).split(' ')
  return `${day} ${month}`
}

/**
 * The article's end, on a phone: the app, named once, for the reader's own
 * platform. Both stores are in the HTML, so a reader with no script gets both;
 * `share-bar.ts` keeps the one their phone takes (`pickStore`,
 * `_app-prompt.ts`). The stylesheet shows it only to a coarse pointer, so a
 * desktop never sees it.
 */
const appHandoffHtml = () =>
  `<aside class="article-app" aria-label="The app">` +
  `<a class="article-app-store" data-platform="ios" href="${SHARE.APP_IOS}" rel="noopener" target="_blank">Download on the App Store</a>` +
  `<a class="article-app-store" data-platform="android" href="${SHARE.APP_ANDROID}" rel="noopener" target="_blank">Get it on Google Play</a>` +
  `</aside>`

/**
 * @param {object} [extras] what the article carries beyond its text
 * @param {string} [extras.locator] the globe beside the hook (`locatorHtml`)
 * @param {string} [extras.chart] the story's series (`storyChartHtml`)
 * @param {boolean} [extras.onMap] whether `/s/{slug}` can open it on the map
 * @param {string} [extras.thread] what came before it and since (`storyThreadHtml`)
 * @param {string} [extras.about] the subjects it belongs to (`aboutRowHtml`)
 */
const buildArticlePage = (article, prev, next, thread, template, indicatorMap, extras = {}) => {
  const { slug, meta, body, title, dateFormatted, addedAt, correctedAt } = article
  // The standalone reader puts the source label in the ledger gutter.
  const sourceRows = article.sourcemark
    .replace('<p class="article-sources-flat">Sources: ', '<p class="article-sources-flat"><span class="ledger-label">Sources</span>')
  const mapLink = extras.onMap
    ? `<p class="article-map-link"><span class="ledger-label">Map</span><a href="/s/${slug}">${escHtml(displayLocation(meta.location || '') || 'Open map')} →</a></p>`
    : ''
  const isoDate = meta.date || new Date(addedAt).toISOString()
  const category = meta.category || 'politics'
  const description = buildDescription(body)
  const kickerDate = formatKickerDate(eventTime(article))
  const prevLink = prev
    ? `<a class="article-pagination-prev" href="/a/${prev.slug}" rel="prev"><span class="article-pagination-label">Previous</span><span class="article-pagination-title">${escHtml(prev.title)}</span></a>`
    : '<span class="article-pagination-prev"></span>'
  const nextLink = next
    ? `<a class="article-pagination-next" href="/a/${next.slug}" rel="next"><span class="article-pagination-label">Next</span><span class="article-pagination-title">${escHtml(next.title)}</span></a>`
    : '<span class="article-pagination-next"></span>'

  // NewsArticle structured data — gates Top Stories / rich-result eligibility.
  // JSON.stringify handles escaping; the closing `</` is split to avoid an
  // early </script> break inside the inline JSON-LD block.
  const url = `https://zuhd.news/a/${slug}`
  const publisher = {
    '@type': 'Organization',
    name: 'zuhd.news',
    url: 'https://zuhd.news/',
    logo: { '@type': 'ImageObject', url: 'https://zuhd.news/apple-touch-icon.png' },
    // The accounts and store listings that are this same publication. Without
    // it a search engine has no way to connect an article to the masthead's
    // feeds — it sees a domain and, separately, four strangers using the same
    // word. The homepage @graph says the same thing about the same @id; an
    // article page carries no @graph, so it has to say it inline.
    sameAs: SHARE.ORG_SAME_AS,
  }
  const jsonLd = `<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: title,
    description,
    image: [`https://zuhd.news/api/og/${slug}.png`],
    datePublished: isoDate,
    // The one place these two legitimately differ. A corrected article that
    // still claims it has never been modified is making the same kind of quiet
    // false statement the correction exists to undo.
    dateModified: correctedAt || isoDate,
    url,
    mainEntityOfPage: url,
    articleSection: category,
    inLanguage: 'en',
    isAccessibleForFree: true,
    author: publisher,
    publisher,
    // Links the article to the maker's Person entity (defined in full on the
    // homepage @graph); an @id reference keeps the NewsArticle block — which
    // gates Top Stories eligibility — otherwise untouched.
    creator: { '@id': 'https://andreassonphoto.com/#person' },
  }).replace(/<\//g, '<\\/')}</script>`

  return template
    .replace(/{{jsonLd}}/g, () => jsonLd)
    .replace(/{{slug}}/g, () => slug)
    .replace(/{{title}}/g, () => escHtml(title))
    .replace(/{{titleAttr}}/g, () => escHtml(title))
    .replace(/{{description}}/g, () => escHtml(description))
    .replace(/{{category}}/g, () => escHtml(category))
    .replace('{{categoryName}}', () => escHtml(capitalize(category)))
    .replace('{{categoryHue}}', () => CATEGORY_COLOUR[category] ?? FALLBACK_CATEGORY_COLOUR)
    .replace(/{{dateFormatted}}/g, () => dateFormatted)
    .replace(/{{isoDate}}/g, () => isoDate)
    .replace(/{{kickerDate}}/g, () => escHtml(kickerDate))
    .replace(/{{longDate}}/g, () => escHtml(dateFormatted))
    // In the kicker, beside the timestamp, because a correction a reader has to
    // scroll to find is not issued openly — it is filed. The link goes to the
    // block itself, so the mark is both the notice and the way to read it.
    .replace(
      /{{correctionMark}}/g,
      correctedAt
        ? '<a class="article-corrected" href="#corrections">corrected</a>'
        : '',
    )
    .replace('{{bodyHtml}}', () => (extras.locator ?? '') + article.prose)
    .replace('{{storyChart}}', () => extras.chart ?? '')
    .replace('{{sourceRows}}', () => sourceRows + mapLink)
    .replace(/{{entityStrip}}/g, () => entityStripHtml(meta, indicatorMap))
    .replace(/{{threadBlock}}/g, () => threadBlockHtml(thread?.threadContext))
    .replace('{{storyThread}}', () => extras.thread ?? '')
    .replace('{{aboutRow}}', () => extras.about ?? '')
    // The map, not this page. A reader on the article is looking at the
    // canonical surface and sharing the front door — see `shareUrl` in
    // shared/share.ts for why both surfaces send the same link.
    .replace(/{{shareRow}}/g, () => shareRowHtml(SHARE.shareUrl(slug), title))
    .replace(/{{appHandoff}}/g, () => appHandoffHtml())
    // Safari's banner opens the app on this story rather than on its front
    // page: the app claims `/a/*` (`share-surface.md`).
    .replace(
      `content="app-id=${SHARE.APP_STORE_ID}"`,
      () => `content="app-id=${SHARE.APP_STORE_ID}, app-argument=${url}"`,
    )
    .replace(/{{prevLink}}/g, () => prevLink)
    .replace(/{{nextLink}}/g, () => nextLink)
}

// Main build
console.log('Building zuhd.news...')

// A second build.js writing dist/ at the same time is what produced both
// `ENOTEMPTY` on the rmSync below and a mid-loop `ENOENT` writing an article
// page (cycle-2026-08-08_1700, cycle-2026-08-09_1203) — the second process's
// rm/mkdir raced the first's writes. run-cycle.sh already flocks itself
// against overlapping *cycles*; this guards build.js directly against any
// invocation (manual, `npm run dev`, a future caller) racing the current one.
const LOCK_FILE = join(ROOT, '.build.lock')
const acquireBuildLock = () => {
  try {
    writeFileSync(LOCK_FILE, String(process.pid), { flag: 'wx' })
    return true
  } catch (err) {
    if (err.code !== 'EEXIST') throw err
    const heldPid = Number(readFileSync(LOCK_FILE, 'utf-8').trim())
    try {
      process.kill(heldPid, 0)
      return false // still running
    } catch {
      rmSync(LOCK_FILE) // owner process is gone — stale lock
      writeFileSync(LOCK_FILE, String(process.pid), { flag: 'wx' })
      return true
    }
  }
}
if (!acquireBuildLock()) {
  console.error(`Another build is already running (lock: ${LOCK_FILE}) — exiting.`)
  process.exit(1)
}
process.on('exit', () => {
  try { rmSync(LOCK_FILE) } catch {}
})

if (existsSync(DIST_DIR)) rmSync(DIST_DIR, { recursive: true, maxRetries: 3, retryDelay: 200 })
mkdirSync(DIST_DIR, { recursive: true })

if (existsSync(join(ROOT, 'public')))
  cpSync(join(ROOT, 'public'), DIST_DIR, {
    recursive: true,
    // Island source files are TypeScript — esbuild emits the runtime
    // bundles into dist/islands/ separately. Don't ship the sources.
    filter: (src) => !src.endsWith('.ts'),
  })

const audioSrc = join(ROOT, 'content', 'audio')
if (existsSync(audioSrc)) {
  mkdirSync(join(DIST_DIR, 'audio'), { recursive: true })
  for (const f of readdirSync(audioSrc).filter(f => f.endsWith('.mp3') || f === 'briefing-meta.json'))
    cpSync(join(audioSrc, f), join(DIST_DIR, 'audio', f))
}

// Where the site is, where it can be passed on to, and the accounts that are
// the same organisation as this domain. Shared with the islands
// (`@shared/share`) so the row this file renders server-side and the row
// `_share.ts` renders on top of it cannot become two different shares of the
// same story.
const SHARE = await loadShared('share.ts')
const { weekMeanSeries } = await loadShared('chart/smooth.ts')

// Sentiment thresholds and the words for them, shared with the app so a source
// described as "leans critical" in one place is not "neutral" in the other.
// Passed into `renderIsnad` rather than imported by it: `loadShared` is async
// and `article-chain.js` is not, and a second copy of the numbers is the drift
// the shared-modules table exists to prevent.
const FRAMING = await loadShared('source-framing.ts')

// `public/` is copied whole, and no page has linked the source sheet since it was
// inlined: 346 KB, authoring comments and all, served to no one.
rmSync(join(DIST_DIR, 'style.css'), { force: true })

const cssContent = transformSync(readFileSync(join(ROOT, 'public', 'style.css'), 'utf-8'), { loader: 'css', minify: true }).code

// The two standalone pages need only the shared face and tokens, even on a 404.
const standaloneCss = cssContent.match(/(?:@font-face|:root)\{[^{}]*\}/g).join('')
for (const page of ['404.html', 'get.html']) {
  const path = join(DIST_DIR, page)
  const html = readFileSync(path, 'utf-8').replaceAll('{{ogVersion}}', CARD_VERSION.og)
  writeFileSync(path, html.replace('<link rel="stylesheet" href="/style.css">', () => `<style>${standaloneCss}</style>`))
}

/**
 * The head every page shares.
 *
 * Two X accounts sit in here and they are not the same thing.
 * `twitter:creator` credits the person who made the site; `twitter:site` names
 * the *publication* the card belongs to, and is what X renders as the
 * attribution under a shared story and what its "more from this account"
 * surfaces follow. Until now only the first was declared, so every share of a
 * zuhd.news story pointed readers at a personal account rather than the
 * masthead's — the one piece of promotion a share carries for free, spent on
 * the wrong feed.
 *
 * The reasoning stays out here rather than going in as an HTML comment: this
 * block is inlined into roughly a thousand pages, so prose inside it is prose
 * every reader downloads.
 */
/**
 * Cloudflare Web Analytics: page views and load timings, with no cookie and
 * nothing stored in the browser. The token is public by design. It is the one
 * script from another origin, so the CSP names it in `script-src` and its
 * report endpoint in `connect-src` (`public/_headers`, `functions/s/[slug].js`).
 * The hand-written `public/404.html` and `public/get.html` carry the same tag.
 */
// `async`, not `defer`: deferred scripts and modules run in document order, so a
// slow beacon held the islands, and with them the whole map, behind it.
const CF_BEACON = `<script async src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "9b35a0f25a0543849d0e830feb07a183"}'></script>`

/*
 * Speculation rules prerender a same-origin link after a 200ms hover. A link
 * whose click is answered in place is left out (`selector_matches`): the map's
 * story rows and cards open a card, a `data-island` link opens a sheet, a
 * follows chip unfolds its chart. Prerendering those fetched a page per hover
 * that no click would show. The article's previous and next links still
 * prerender.
 */
const headCommon = `<meta charset="utf-8">
  <link rel="describedby" type="text/plain" href="/llms.txt">
  <link rel="sitemap" type="application/xml" href="/sitemap.xml">
  <meta name="google-site-verification" content="wE52hhFpRSdZ0DSAJM4Z57wM4AXTQ68eLrlo-zk_xLw">
  <meta name="author" content="Yunus Andreasson">
  <meta name="twitter:site" content="@${SHARE.X_HANDLE}">
  <meta name="twitter:creator" content="@YunusAndreasson">
  <meta name="color-scheme" content="light dark">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="theme-color" content="#fff" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#080a0d" media="(prefers-color-scheme: dark)">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="default">
  <meta name="apple-mobile-web-app-title" content="zuhd.news">
  <meta name="apple-itunes-app" content="app-id=${SHARE.APP_STORE_ID}">
  <link rel="preload" href="/fonts/source-sans-3-var.woff2" as="font" type="font/woff2" crossorigin fetchpriority="high">
  <link rel="icon" href="/favicon.ico" sizes="32x32">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/apple-touch-icon.png">
  <link rel="manifest" href="/manifest.json">
  <script type="speculationrules">{"prerender":[{"where":{"and":[{"href_matches":"/*"},{"not":{"href_matches":"/api/*"}},{"not":{"href_matches":"/audio/*"}},{"not":{"href_matches":"/feed.xml"}},{"not":{"href_matches":"/sitemap.xml"}},{"not":{"href_matches":"/og-image.png"}},{"not":{"selector_matches":["[data-island]",".article-entity-chip",".map-entity-chip",".map-feed a",".maplibregl-popup a",".map-story-dock a",".map-sheet a"]}}]},"eagerness":"moderate"}]}</script>
  ${CF_BEACON}`

/**
 * The head for the two page types that commit to dark.
 *
 * `theme-color` paints the browser's own chrome — the address bar on Android,
 * the status area of an installed PWA — so it is a claim about what the page
 * behind it looks like. The shared head above makes that claim conditionally,
 * `#fff` under a light system preference, and for the map and the document
 * pages that is simply false: they set `color-scheme: dark` and paint
 * `--map-ground` regardless of what the reader's system says. A light-mode
 * phone therefore got a white bar sitting directly on top of a black map.
 *
 * Unconditional, because these pages are unconditional. The value is
 * `--map-ground` itself, so the chrome and the canvas are the same black
 * across both page types.
 */
const headCommonDark = headCommon.replace(
  / {2}<meta name="theme-color"[^\n]*\n {2}<meta name="theme-color"[^\n]*/,
  '  <meta name="theme-color" content="#080a0d">',
)

/**
 * Cache key for the island bundles, stamped into every URL that points at one.
 *
 * Cloudflare Pages recognises `.js` as a static asset and serves it with its
 * own `max-age=14400`, which `_headers` cannot lower. Without a version in the
 * URL, a code deploy therefore takes up to four hours to reach anyone — the
 * edge keeps handing out the previous bundle, and no amount of reloading on the
 * reader's side helps, because the stale copy is the shared one.
 *
 * Hashing the island *sources* gives a key that changes exactly when the output
 * does: a content-only cycle rebuilds byte-identical bundles and keeps the same
 * URL, so the four-hour cache works for us instead of against us.
 */
// Place-name display rules, shared with the app so a location never reads one
// way in the feed and another in the app.
const { displayLocation } = await loadShared('place-names.ts')

/**
 * The countries a `country:XX` tag can actually be routed to.
 *
 * Derived the same way `buildCountryPages` decides what to emit — every key of
 * `COUNTRY_DATA` whose topojson name resolves to an ISO-2 — so the set of links
 * the prose makes and the set of pages the build writes cannot disagree.
 *
 * They did disagree. The writer tags places we hold no country record for
 * (Bahrain, Hong Kong, Singapore, the Maldives) and occasionally things that
 * are not countries at all (`EU`, `UN`, and `UK` where the code is `GB`) — 15
 * codes across the corpus. Each rendered as a live link to `/country/XX`, which
 * 404s, and as a `country-preview` trigger, which opened a sheet that fetched a
 * missing `/api/country/XX.json` and settled on "Couldn't load country
 * preview." The reader's click was answered with an error either way.
 *
 * `iso.ts` already documents the contract for a code it cannot place —
 * "unknown codes return undefined and the caller should fall back (e.g. skip
 * highlighting, show the raw code as text)". This is that caller. An untagged
 * country name reads exactly like the prose around it, which is the right
 * failure: the sentence is unharmed and nothing offers to go somewhere it
 * cannot.
 */
const ROUTABLE_COUNTRIES = await (async () => {
  const [{ COUNTRY_DATA }, { codeFromTopojsonName }] = await Promise.all([
    loadShared('countries/country-data.ts'),
    loadShared('countries/iso.ts'),
  ])
  return new Set(
    Object.keys(COUNTRY_DATA)
      .map((name) => codeFromTopojsonName(name))
      .filter(Boolean),
  )
})()

/**
 * The share row, rendered as real links.
 *
 * This is the whole row for a reader with no JavaScript, and the starting point
 * for everyone else: `share-bar.ts` replaces it with the operating system's own
 * share sheet on a device that has one. Emitting it server-side rather than
 * letting the island build it from scratch means the affordance is in the HTML
 * — present on first paint, present in the cached page, present if the bundle
 * never arrives.
 */
const shareRowHtml = (target, title) => {
  // Absolute already (`shareUrl`) or a site-relative path (the category pages,
  // which share themselves).
  const url = target.startsWith('http') ? target : `${SHARE.SITE_URL}${target}`
  const links = SHARE.shareLinks({ url, title })
    .map(({ label, href, aria }) => {
      // mailto: must open in place; _blank on it leaves an empty tab behind.
      const target = href.startsWith('mailto:') ? '' : ' target="_blank" rel="noopener noreferrer"'
      return `<a class="share-choice" href="${escHtml(href)}" aria-label="${escHtml(aria)}"${target}>${label}</a>`
    })
    .join('')
  return `<div class="share" data-island-auto="share-bar" data-url="${escHtml(url)}" data-title="${escHtml(title)}"><span class="share-label">Share</span>${links}</div>`
}

const ISLAND_V = (() => {
  const publicDir = join(ROOT, 'public')
  // The lockfile too: the islands bundle maplibre-gl, and a
  // dependency upgrade changes the shipped bundle without touching a source
  // file here — so the 6.10 → 6.11 MapLibre bump would have kept the old key
  // and let browsers hold the old bundle.
  const files = [join(publicDir, 'island-loader.js'), join(publicDir, 'get.js'), join(ROOT, 'package-lock.json')]
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (/\.(ts|js)$/.test(entry.name)) files.push(full)
    }
  }
  walk(join(publicDir, 'islands'))
  // And what the islands import from `shared/`: the chart arithmetic, the
  // framing thresholds, the share links. A change there changes the bundle
  // while touching no file under `public/islands`, and this key did not move.
  walk(join(ROOT, 'shared'))
  const h = createHash('sha256')
  for (const f of files.sort()) h.update(readFileSync(f))
  return h.digest('hex').slice(0, 10)
})()

const BASEMAP_V = basemapVersion(ROOT)

// The page furniture, built once from `shared/share.ts` so the store and
// account links in six footers cannot become six different answers. See
// `lib/site-chrome.js` — two of them had already drifted before this existed.
const FOOTER_NAV = `${siteFooter(SHARE)}\n  <script defer src="/get.js?v={{v}}" data-store-links></script>`

const loadTemplate = (name, head = headCommon) =>
  readFileSync(join(TEMPLATES_DIR, name), 'utf-8')
    .replace('{{headCommon}}', () => head)
    // Last in the head: at 40-120 KB, anything after it is parsed only once the
    // sheet has been, and that was the title, the description and every preload.
    .replace('</head>', () => `  <style>${cssToken(pageCss(cssContent, name))}</style>\n</head>`)
    .replace('{{archetypeHeader}}', () => ARCHETYPE_HEADER)
    .replace('{{footerNav}}', () => FOOTER_NAV)
    .replaceAll('{{wordmark}}', () => WORDMARK)
    .replaceAll('{{ogVersion}}', CARD_VERSION.og)
    .replaceAll('{{v}}', () => ISLAND_V)
    .replaceAll('{{basemapV}}', () => BASEMAP_V)
    .replaceAll('{{maplibreV}}', () => MAPLIBRE_V)

// The map and the document pages carry `body.map-page` / `body.doc-page`, which
// pin `color-scheme: dark` — so they take the dark head. Everything else
// follows the reader.
const homepageTemplate = loadTemplate('index.html', headCommonDark)

const articleTemplate = loadTemplate('article.html')

const staticPageTemplate = loadTemplate('static-page.html', headCommonDark)

const countryTemplate = loadTemplate('country.html')

const entityTemplate = loadTemplate('entity.html')

const archiveTemplate = loadTemplate('archive.html')

/**
 * A page of the archive: the subjects, the days, `/explore` and the index. One
 * template for the four, since what differs between them is their content.
 *
 * @param {{ path: string, title: string, description: string, content: string, bodyClass?: string }} opts
 */
const archivePage = ({ path, title, description, content, bodyClass = '' }) =>
  archiveTemplate
    .replaceAll('{{title}}', () => escHtml(title))
    .replaceAll('{{description}}', () => escHtml(description.length > 200 ? `${description.slice(0, 200).replace(/\s+\S*$/, '')}…` : description))
    .replaceAll('{{path}}', () => escHtml(path))
    .replace('{{bodyClass}}', () => bodyClass)
    // The way to the page one is on says so instead of going there.
    .replace(`<a href="${path}" class="article-back-link"`, (link) => `${link} aria-current="page"`)
    .replace('{{shareRow}}', () => shareRowHtml(path, `${title} — zuhd.news`))
    // Last: what it puts in is prose, and prose may hold a brace.
    .replace('{{content}}', () => content)

// Story thread lookup — maps article slugs to their thread info from the ledger
const ledgerPath = join(ROOT, 'content', '.story-ledger.json')
const briefsPath = join(ROOT, 'content', '.context-briefs.json')
const threadLookup = new Map()
const contextBriefs = existsSync(briefsPath) ? JSON.parse(readFileSync(briefsPath, 'utf8')) : {}
if (existsSync(ledgerPath)) {
  const ledger = JSON.parse(readFileSync(ledgerPath, 'utf8'))
  for (const story of ledger.stories) {
    if (story.arc === 'fading' || story.importance < 2) continue
    const firstDate = new Date(story.firstSeen)
    // Context comes from the separate briefs file (survives selector rewrites)
    const brief = contextBriefs[story.id]
    for (const slug of story.articles || []) {
      threadLookup.set(slug, {
        threadId: story.id,
        threadLabel: story.label,
        threadArc: story.arc,
        // Not `story.summary`. The ledger stores the selector's `angle` there
        // (`lib/ledger.js`), which is its brief to the writer: "Lead with the
        // sentence and the forfeiture…", "The feed title is RT's; write your
        // own. Dateline Kyiv.", and claims it formed from a feed with no
        // bodies. From 2026-03-28 that text was published as the thread's
        // summary in `/api/feed.json` and `/api/articles*.json` (45 of 45
        // values on 2026-10-09) and handed on by the MCP worker. Nothing was
        // written to be read here, so nothing is: the key stays, as null, which
        // it has always been allowed to be. The narrators and the briefing
        // still read the ledger's own field, where a brief is what they want.
        threadSummary: null,
        threadDay: Math.max(1, Math.ceil((Date.now() - firstDate.getTime()) / 86400000)),
        threadArticleCount: story.articles.length,
        threadContext: brief?.timeline || null,
      })
    }
  }
  const briefCount = Object.keys(contextBriefs).length
  console.log(`  Ledger: ${threadLookup.size} articles mapped to ${ledger.stories.filter(s => s.arc !== 'fading' && s.importance >= 2).length} threads (${briefCount} context briefs)`)
}

// Context briefs: articles with slug-keyed briefs get context
let eduCount = 0
for (const [id, brief] of Object.entries(contextBriefs)) {
  const existing = threadLookup.get(id)
  if (existing?.threadContext) continue // already has thread context — skip
  threadLookup.set(id, {
    ...(existing || {}),
    threadId: id,
    threadLabel: existing?.threadLabel || brief.label,
    ...(existing?.threadArc && { threadArc: existing.threadArc }),
    ...(existing?.threadSummary && { threadSummary: existing.threadSummary }),
    ...(existing?.threadDay && { threadDay: existing.threadDay }),
    ...(existing?.threadArticleCount && { threadArticleCount: existing.threadArticleCount }),
    threadContext: brief.timeline,
  })
  eduCount++
}
// Reports what was INDEXED, not what shipped — the two were the same number
// until the api/context gate below, and reading "3193 articles with educational
// briefs" every cycle is how a feature frozen since June went unnoticed into
// late August. The newest brief's own date is the part worth seeing; the count
// that reaches a reader is the "Built: api/context/" line.
if (eduCount > 0) {
  const newest = Object.keys(contextBriefs).filter(k => /^\d{4}-\d{2}-\d{2}-/.test(k)).sort().pop()
  const stamp = newest ? newest.slice(0, 10) : 'unknown'
  const staleDays = Math.floor((Date.now() - Date.parse(stamp)) / 86400000)
  console.log(
    `  Edu context: ${eduCount} briefs indexed, newest ${stamp}` +
    (Number.isFinite(staleDays) && staleDays > 30 ? ` — ${staleDays}d stale, generation stopped` : ''),
  )
}

// Only process articles from the last 14 days — older ones don't appear in any output
// (homepage window is 24h + MIN_PER_CATEGORY backfill, heatmap is 72h, feed is 30 recent)
const buildCutoffDate = new Date(Date.now() - BUILD_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

// Per-article "Built:" lines are ~800 lines of noise per cycle log — opt in
// with ZUHD_BUILD_VERBOSE=1 when debugging a specific article's build.
const BUILD_VERBOSE = process.env.ZUHD_BUILD_VERBOSE === '1'
// When each article was published, stable across the box's rebases
// (lib/published-at.js); mtime for what the log does not name.
const addTimes = await addTimesSoon
/*
 * Local-only fixture articles, for trying a reader surface against a story the
 * corpus does not have yet (a `chart:` before any writer sets one). Read from a
 * directory outside `content/`, so a fixture can never be committed or reach
 * the pipeline's build, and announced loudly so a dist built with them cannot
 * pass for a real one.
 */
const EXTRA_ARTICLES = process.env.ZUHD_EXTRA_ARTICLES || ''
if (EXTRA_ARTICLES && process.env.npm_lifecycle_event === 'publish') {
  console.error('ZUHD_EXTRA_ARTICLES is set — refusing to build fixtures for a publish.')
  process.exit(1)
}
if (EXTRA_ARTICLES) console.warn(`  !! FIXTURES INCLUDED from ${EXTRA_ARTICLES} — never publish this dist`)
const articles = [
  ...readdirSync(CONTENT_DIR)
    .filter(f => f.endsWith('.md') && f !== 'example.md' && f.slice(0, 10) >= buildCutoffDate)
    .map(file => ({ file, dir: CONTENT_DIR })),
  ...(EXTRA_ARTICLES
    ? readdirSync(EXTRA_ARTICLES).filter(f => f.endsWith('.md')).map(file => ({ file, dir: EXTRA_ARTICLES }))
    : []),
]
  .map(({ file, dir }) => {
    const article = buildArticle(file, dir)
    if (BUILD_VERBOSE) console.log(`  Built: ${article.slug}`)
    const addedAt = statSync(join(dir, file)).mtimeMs
    return { ...article, addedAt, publishedAt: addTimes.get(basename(file, '.md')) ?? addedAt }
  })
console.log(`  Built: ${articles.length} articles (last ${BUILD_WINDOW_DAYS}d window)`)

// Sort once, compute cutoff once — shared by the feeds and the API.
// By event time, not mtime: mtime is one value per cycle, so sorting on it put
// a whole cycle in arbitrary order and floated a 38-hour-old story above a
// one-hour-old one. The *window* below stays on `addedAt` — which articles are
// in the feed is a question about zuhd's publishing cadence, while what order
// they read in is a question about the news.
const sorted = articles.sort((a, b) => eventTime(b) - eventTime(a))
// Only expired article links need the archive fallback. Keep recent
// readers static, as well as the homepage, feeds and map assets.
writeFileSync(join(DIST_DIR, '_routes.json'), JSON.stringify({
  version: 1,
  include: ['/api/engagement', '/api/push', '/api/tokens', '/s/*', '/a/*'],
  exclude: Array.from(new Set(sorted.map(a => `/a/${a.slug.slice(0, 10)}-*`))),
}))

const cutoff = Date.now() - WINDOW_MS

// Everything ever published, for the pages that are about more than a
// fortnight: the thread under an article, a country's history, the subjects,
// the days and `/explore`.
const archiveStart = Date.now()
/** How far back the map's scrubber reaches. */
const MAP_ARCHIVE_DAYS = 90
const archiveCutoffDate = new Date(Date.now() - MAP_ARCHIVE_DAYS * 24 * 60 * 60 * 1000)
  .toISOString().slice(0, 10)
/**
 * The articles `map-archive.json` is made of, kept as the archive reads them.
 * Strictly older than the build window: `map.json` owns everything from
 * `buildCutoffDate` on, and a story in both payloads would draw twice, as two
 * beacons on one coordinate and two rows in the rail.
 *
 * @type {{ slug: string, meta: Record<string, any> }[]}
 */
const beforeWindow = []
const archive = await buildArchiveIndex({
  contentDir: CONTENT_DIR,
  windowStart: buildCutoffDate,
  countryPages: ROUTABLE_COUNTRIES,
  visit: ({ slug, meta }) => {
    if (slug.slice(0, 10) < buildCutoffDate && slug.slice(0, 10) >= archiveCutoffDate) beforeWindow.push({ slug, meta })
  },
})
console.log(
  `  Archive: ${archive.stories.length} stories, ${archive.days.size} days, ${archive.subjects.size} subjects (${((Date.now() - archiveStart) / 1000).toFixed(1)}s)`,
)

// Generate audio briefing player HTML
//
// The mp3 has to exist, not just the metadata that describes it. These were
// two different questions answered from one file: `/api/meta.json` below
// checks `existsSync(mp3Path)` and correctly reported `briefing: null`, while
// this gate asked only whether `briefing-meta.json` was there and recent. When
// the metadata is written but generation fails — or the mp3 is cleaned up
// while the metadata survives — the homepage renders a play button over a
// `src` that 404s. Nothing looks broken until the reader presses it: the
// label stays "Today's briefing", the bar never moves, and the only trace is
// a media error in the console.
let audioBriefingHtml = ''
const briefingMetaPath = join(ROOT, 'content', 'audio', 'briefing-meta.json')
if (existsSync(briefingMetaPath)) {
  const meta = JSON.parse(readFileSync(briefingMetaPath, 'utf-8'))
  const age = Date.now() - new Date(meta.generated).getTime()
  const mp3Exists = existsSync(join(ROOT, 'content', 'audio', `briefing-${meta.date}.mp3`))
  if (mp3Exists && age < 36 * 60 * 60 * 1000) {
    const genHour = new Date(meta.generated).getUTCHours()
    const cycles = [3, 9, 15, 21]
    const cycleHour = cycles.reduce((prev, c) => c <= genHour ? c : prev, 0)
    const briefingKey = `${meta.date}-${String(cycleHour).padStart(2, '0')}00`
    const playSvg = '<svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor"><polygon points="3,1 12,7 3,13"/></svg>'
    // Wired by `islands/briefing-player.ts`. The track is the seek control and has
    // to be reachable by keyboard; only the play button was.
    audioBriefingHtml = `<div class="audio-briefing" data-island-auto="briefing-player" data-key="${briefingKey}" data-date="${meta.date}">
      <button type="button" class="briefing-play" aria-label="Play briefing">${playSvg}</button>
      <span class="briefing-label">Today’s briefing</span>
      <div class="briefing-track" role="slider" tabindex="0" aria-label="Seek in the briefing" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="briefing-bar"></div></div>
      <audio preload="none" src="/audio/briefing-${meta.date}.mp3"></audio>
    </div>`
  }
}

// (threadLookup moved above buildArticle calls)

/**
 * A source's optional keys, for the two payloads that publish a story's
 * sources: the feed (`apiCategories`) and the map's story card
 * (`/api/story/{slug}.json`). The mappers themselves stay apart, because the
 * card publishes a missing `url` as `''` and the feed as `null`, and the app
 * drops a story source whose `url` is not a string. What they must not differ
 * on is which optional keys exist: `angle` reached the feed and not the card,
 * so the card could ring a story as contested and not say what each outlet
 * made of it.
 *
 * `angle` is the outlet's framing in the writer's words. `image` is the
 * publisher's lead-image URL when the feed or page offered one; nothing
 * renders it yet.
 *
 * @param {{ angle?: unknown, image?: unknown }} s
 */
function sourceExtras(s) {
  return {
    ...(s.angle ? { angle: s.angle } : {}),
    ...(typeof s.image === 'string' && /^https?:\/\//.test(s.image) ? { image: s.image } : {}),
  }
}

// API feeds — pre-grouped, pre-split blocks for native rendering.
// Mobile reads `article.sentences: string[]` and maps each entry to a `<Text>`
// element. Field name is `sentences` for mobile-client compatibility; each
// entry is a markdown paragraph (block), not necessarily a single sentence.
const generated = new Date().toISOString()
// The map layers are published with the stamp they had when their content last
// changed, so a layer that did not move keeps its bytes and its ETag — see
// `lib/stable-stamp.js`. Not the feed, the heatmap or `meta.json`: their
// `generated` is this build's, and a moved one is how the app knows to look.
const apiStamps = openStampLedger(join(ROOT, '.cache', 'api-stamps.json'))
const apiGrouped = groupByWindow(sorted, cutoff)
const apiCategories = Object.fromEntries(
  Object.entries(apiGrouped).map(([cat, articles]) => [
    cat,
    articles.map(({ slug, meta, addedAt, publishedAt, body, sources, concepts, corrections }) => {
      const thread = threadLookup.get(slug)
      return {
        slug,
        title: meta.title || 'Untitled',
        date: meta.date,
        addedAt,
        // When the story happened, as a number the client does not have to
        // parse. `addedAt` stays exactly as published — it is a contract field
        // and something may still be reading it — but it answers "when did the
        // build run", which collapses to one value per cycle and cannot say
        // how old a story is. Additive, so an older client ignores it and a
        // newer one prefers it. See `eventTime` above for what mtime costs.
        eventAt: eventTime({ meta, addedAt }),
        // When zuhd published it, which `addedAt` is meant to say and a rebase
        // on the box can reset (lib/published-at.js). The app orders its river
        // and dates every card by it (2026-09-26). Additive, like `eventAt`.
        publishedAt: Math.round(publishedAt),
        // Added here rather than in one endpoint, so `feed.json` and
        // `feed-lite.json` cannot disagree about whether a story was corrected.
        // Spread-conditional: the field is absent on the ~100% of articles that
        // have never been corrected, so the published shape is unchanged for
        // every existing consumer and the app keeps parsing.
        ...(corrections?.length && { corrections }),
        source: sources[0]?.name || null,
        sourceUrl: sources[0]?.url || null,
        // `url` and `angle` were dropped here while the page-data mapping
        // above kept them, so the mobile sources sheet had no way to reach the
        // original reporting and no per-story framing line — it fell back to
        // the app's hand-maintained outlet registry, which today covers only
        // ~1/3 of the outlets the feed actually cites. Both fields exist on
        // every article's frontmatter; forwarding them is the whole fix.
        sources: sources.map(s => ({
          name: s.name,
          url: s.url || null,
          country: s.country || null,
          sentiment: s.sentiment != null ? Number(s.sentiment) : null,
          ...sourceExtras(s),
        })),
        concepts: concepts.map(c => typeof c === 'object' ? c.label : c).filter(Boolean),
        eventCoverage: meta.eventCoverage != null ? Number(meta.eventCoverage) : null,
        sentimentDivergence: meta.sentimentDivergence != null ? Number(meta.sentimentDivergence) : null,
        /*
         * Tappable rich-noun references — oil, Hormuz, the lira.
         *
         * The app has shipped an EntitySheet since before this comment, and it
         * has never opened once: `entities[]` was written into
         * `/api/story/*.json` for the map and dropped here, so
         * `Article.entities` was always `undefined` on the only endpoint the
         * app reads. 1,395 of the 8,420 articles in the corpus carry the data.
         *
         * Forwarded in the frontmatter's own shape (`mention`/`indicatorId`/
         * `kind`), not the map's `{id,label}` reshape below — two consumers,
         * two shapes, and the app's is a published type.
         *
         * Canonicalised but deliberately unfiltered: the map's strip filters
         * against `indicatorMap`, which is this build's trends snapshot, while
         * the app resolves each id against the live `/api/trends.json` it
         * already downloads on launch. Filtering here against a staler catalog
         * could only remove chips the app would have resolved fine, and the
         * app drops what it cannot resolve rather than rendering a dead one.
         */
        ...(() => {
          const entities = (Array.isArray(meta.entities) ? meta.entities : [])
            .filter(e => e?.indicatorId && e?.mention)
            .map(e => ({
              mention: String(e.mention),
              indicatorId: canonicalIndicatorId(e.indicatorId),
              ...(e.kind ? { kind: e.kind } : {}),
            }))
          return entities.length ? { entities } : {}
        })(),
        /*
         * The one series the prose cites, drawn under the story (`chart:` in
         * frontmatter). Unfiltered for the reason `entities` is: the app
         * resolves it against its own live catalog and draws nothing for an id
         * it cannot, which is the whole fallback.
         */
        ...(typeof meta.chart === 'string' && meta.chart.trim()
          ? { chart: canonicalIndicatorId(meta.chart.trim()) }
          : {}),
        location: meta.location || null,
        lat: meta.lat != null ? Number(meta.lat) : null,
        lng: meta.lng != null ? Number(meta.lng) : null,
        ...(thread && {
          ...(thread.threadContext && { threadId: thread.threadId }),
          threadLabel: thread.threadLabel,
          threadArc: thread.threadArc,
          threadSummary: thread.threadSummary,
          threadDay: thread.threadDay,
          threadArticleCount: thread.threadArticleCount,
        }),
        sentences: splitBlocks(body)
      }
    })
  ])
)
const apiArticles = Object.values(apiCategories).flat().sort((a, b) => b.addedAt - a.addedAt)

mkdirSync(join(DIST_DIR, 'api', 'articles'), { recursive: true })
mkdirSync(join(DIST_DIR, 'api', 'context'), { recursive: true })

/**
 * Context briefs, published only where they are reachable.
 *
 * This wrote all 3,193 briefs on every deploy — 16 MB of JSON — and on
 * 2026-08-30 **none of them was reachable by anything**. Stage 3.5 was dropped
 * 2026-06-19, so the newest brief is dated 14 June while the article pages this
 * build emits are a 14-day window: zero overlap. Nothing fetches the endpoint
 * either — no `api/context` reference exists in `mobile/`, `public/` or
 * `functions/` — and `threadContext` never reaches the published API, so the
 * other route out of this file is dead too.
 *
 * The guard is "publish what a reader can reach", not an off switch, so this
 * lights up again on its own if brief generation is revived — which is the only
 * form of cleanup that does not have to be undone to restore the feature.
 * `content/.context-briefs.json` is kept: 3,119 briefs are real work, they are
 * already in git history, and deleting the file would reclaim nothing while
 * discarding the input a revived stage would build on.
 */
// The 14-day window this build actually emits pages for.
const builtArticleSlugs = new Set(articles.map(a => a.slug))
const contextIndex = {}
for (const [id, brief] of Object.entries(contextBriefs)) {
  if (!brief?.timeline) continue
  // Article-keyed briefs ride their article page; thread-keyed ones (7 of the
  // 3,193) have no page of their own and are kept unconditionally.
  const articleKeyed = /^\d{4}-\d{2}-\d{2}-/.test(id)
  if (articleKeyed && !builtArticleSlugs.has(id)) continue
  const payload = {
    id,
    type: brief.type || 'thread',
    label: brief.label,
    category: brief.category,
    articleCount: brief.articleCount,
    generatedAt: brief.generatedAt,
    timeline: brief.timeline,
    ...(Array.isArray(brief.sources) && brief.sources.length ? { sources: brief.sources } : {}),
    ...(Array.isArray(brief.blocks) && brief.blocks.length ? { blocks: brief.blocks } : {}),
  }
  writeFileSync(join(DIST_DIR, 'api', 'context', `${id}.json`), JSON.stringify(payload))
  contextIndex[id] = { type: brief.type || 'thread', label: brief.label, category: brief.category, articleCount: brief.articleCount, generatedAt: brief.generatedAt }
}
if (Object.keys(contextIndex).length > 0) {
  console.log(`  Built: api/context/ (${Object.keys(contextIndex).length} briefs)`)
}

/**
 * Indicator dispatch — the prose `narrate-indicators.js` writes once a day.
 *
 * `{ items: { <namespaced id>: { standing, recent, citations } } }`, where the
 * namespace is bare for a trends indicator, `cp:` for a chokepoint and `mkt:`
 * for an exchange. Missing file is a graceful degrade: every surface that reads
 * it spreads the fields conditionally, so a build before the stage has ever run
 * produces exactly the site it produced before.
 *
 * `standing` is joined onto the three list payloads below because it is a row's
 * tooltip and has to be there before anything is pressed. `recent` and
 * `citations` are deliberately *not* joined onto `trends.json` — on the web they
 * are only wanted when a card opens, and they ride `/api/entity/{id}.json`,
 * which is already fetched at that moment. The app has no `/e/{id}` and needs
 * them for a whole column of cards at once, so they reach it through
 * `api/analysis.json` instead: a second endpoint rather than 17KB added to the
 * payload the homepage's instrument rail downloads on every visit.
 */
// Always publish the optional endpoint, including an empty first-run payload.
const { isMarketSignalsSnapshot } = await loadShared('market-signals.ts')
const signalPath = join(ROOT, 'content', '.market-signals.json')
let marketSignals = { version: 1, generatedAt: new Date().toISOString(), signals: [] }
try {
  const candidate = JSON.parse(readFileSync(signalPath, 'utf8'))
  if (isMarketSignalsSnapshot(candidate) && Date.now() - Date.parse(candidate.generatedAt) < 7 * 86400000) marketSignals = candidate
} catch (err) {
  // Optional pipeline output, so absent is fine. Present and unreadable is not.
  if (existsSync(signalPath)) console.warn(`  .market-signals.json unreadable: ${err.message}`)
}
writeFileSync(join(DIST_DIR, 'api', 'market-signals.json'), JSON.stringify(marketSignals))

const dispatchSrc = join(ROOT, 'content', '.indicator-dispatch.json')
const dispatchFile = existsSync(dispatchSrc) ? JSON.parse(readFileSync(dispatchSrc, 'utf8')) : {}
const dispatch = publishedItems(dispatchFile.items || {})
if (Object.keys(dispatch).length) {
  console.log(`  Loaded: indicator dispatch (${Object.keys(dispatch).length} items)`)
}

/**
 * Event dispatch — the prose `narrate-events.js` writes, same shape and same
 * graceful-degrade contract as the indicator dispatch above.
 *
 * Unlike indicators, `recent`/`citations` ARE joined in full below: the
 * events block has no on-demand `/api/entity/{id}.json` of its own — an event
 * carries no time series, so it never earns an `/e/{id}` page — and at
 * ~15-20 events the whole dispatch is a few KB, nowhere near the size that
 * made withholding `recent` from 98 indicators worth doing.
 */
const eventsDispatchSrc = join(ROOT, 'content', '.events-dispatch.json')
const eventsDispatch = existsSync(eventsDispatchSrc)
  ? JSON.parse(readFileSync(eventsDispatchSrc, 'utf8')).items || {}
  : {}
if (Object.keys(eventsDispatch).length) {
  console.log(`  Loaded: event dispatch (${Object.keys(eventsDispatch).length} items)`)
}

const articleBySlug = new Map(sorted.map((a) => [a.slug, a]))

/**
 * Chokepoints, exchanges, companies and AI labs, shaped as indicators so they
 * get `/e/{id}` pages.
 *
 * All are series with a label, a unit, a date axis and an article join — every
 * property `/e/{id}` renders — and all were absent from it only because they
 * arrive in their own payloads rather than in the trends snapshot. The cost of
 * that accident was not cosmetic: `entity-registry.js` resolved a mention of the
 * Strait of Hormuz to a chokepoint id, `indicatorMap` found no page for it, and
 * **305 articles carried a chokepoint entity that rendered no chip at all**.
 *
 * Filled by the blocks below, read by `indicatorMap` and `buildEntityPages`.
 */
const extraIndicators = []

/** An article row as the card lists want it. */
const relatedRow = (a) => ({
  slug: a.slug,
  title: a.title,
  date: a.meta.date,
  dateFormatted: a.dateFormatted,
})

/**
 * The dispatch's cited stories, or the caller's tag matches when there are none.
 *
 * Citations are resolved against the corpus here rather than trusted, because
 * the dispatch file is committed and an article can be renamed or withdrawn
 * between the run that wrote it and the build that reads it.
 */
const citedOr = (d, fallback) => {
  const cited = (d?.citations || []).map((s) => articleBySlug.get(s)).filter(Boolean)
  return cited.length ? cited.map(relatedRow) : fallback
}

/**
 * The same list as `{ relatedArticles }`, with `relatedCited: true` when it is
 * the stories the account was written from and not the fallback.
 *
 * The map numbers a card's stories on its chart as the sources of its account,
 * which is a claim only citations support: where a dispatch's citations no
 * longer resolve, `recent` is kept and the list quietly becomes tag matches.
 * An optional key beside the list, absent on every older payload.
 */
const relatedOf = (d, fallback) => {
  const cited = (d?.citations || []).some((s) => articleBySlug.has(s))
  return { relatedArticles: citedOr(d, fallback), ...(cited ? { relatedCited: true } : {}) }
}

// Chokepoints snapshot — ambient globe layer on mobile, and the data
// source the web chokepoint-sheet island reads when a reader taps a
// chokepoint marker. Web enriches the blob with `relatedArticles[]` so
// the sheet can show matching zuhd coverage without shipping the full
// article feed client-side. Missing input file is a graceful degrade:
// mobile + web both treat a 404 as "no layer this run".
const chokepointsSrc = join(ROOT, 'content', '.chokepoints.json')
if (existsSync(chokepointsSrc)) {
  const raw = JSON.parse(readFileSync(chokepointsSrc, 'utf8'))
  // A strait's stories are the ones the entity stage read as about it
  // (`onVenueList`, `lib/stock-mentions.js`), and no others. They were the
  // first eight articles carrying one of its tags in the title, the dateline
  // or a concept: on the 2026-10-10 build Gibraltar's eight were a Catalan
  // arrest warrant, a Neanderthal find and six more matched on `spain` and
  // `sanctions`, and before the tag was matched whole, Taiwan's `pla` took
  // "plan", "plague" and "displaced".
  const enriched = {
    ...raw,
    chokepoints: (raw.chokepoints || []).map((c) => {
      const hits = []
      for (const a of sorted) {
        if (onVenueList(a.meta, `cp:${c.id}`)) {
          hits.push(relatedRow(a))
          if (hits.length >= 8) break
        }
      }
      const d = dispatch[`cp:${c.id}`]
      return {
        ...c,
        // The cited stories where the dispatch produced some, the tag matches
        // otherwise. A citation list is the stories an explanation was *built
        // from*, ranked by a reader of both; the tag list is the first eight
        // articles containing one of eleven words. Where we have the first, the
        // second is strictly worse and showing both would be the same shelf
        // twice.
        ...relatedOf(d, hits),
        ...(d?.standing ? { standing: d.standing } : {}),
        ...(d?.recent ? { recent: d.recent } : {}),
      }
    }),
  }
  writeFileSync(
    join(DIST_DIR, 'api', 'chokepoints.json'),
    JSON.stringify(apiStamps.hold('chokepoints', enriched)),
  )
  console.log(`  Built: api/chokepoints.json (${enriched.chokepoints.length} chokepoints)`)
  for (const c of enriched.chokepoints) {
    // `series.total`, not `series.values` — the one field name this payload
    // spells differently from every other series on the site.
    if (!Array.isArray(c.series?.total) || c.series.total.length < 2) continue
    // As the week's mean, from the first day that has a whole week behind it.
    // A day's count is noise: Hormuz read 4, 0, 4, 2, 4 over five days while it
    // sat 42% under its 90-day average, so the indicator page printed `+100%
    // day` in green over a strait a story beside it called emptied. The mean is
    // the quantity PortWatch reports (`last7Avg`); `/api/chokepoints.json`
    // keeps the daily counts.
    const week = weekMeanSeries(c.series.total, c.series.periods)
    if (!week) continue
    extraIndicators.push({
      id: `cp:${c.id}`,
      label: c.name,
      unit: 'vessels/day',
      source: 'portwatch',
      sourceLabel: 'IMF PortWatch, 7-day mean',
      cadence: 'daily',
      values: week.values,
      periods: week.periods,
      asOf: c.asOf || '',
    })
  }
}

// Stock-exchange snapshot — the map's markets layer. Enriched the same way as
// chokepoints, with one addition: an exchange is tied to a country in a way a
// strait is not, so coverage matches on `countryTags` against the article's
// inline `[Name](country:XX)` tags as well as on `topicTags` against the title
// and concepts. Source country is deliberately NOT used — that is the outlet's
// country, so joining on it would hang every Reuters story off London.
const marketsSrc = join(ROOT, 'content', '.markets.json')
if (existsSync(marketsSrc)) {
  const raw = JSON.parse(readFileSync(marketsSrc, 'utf8'))
  // An exchange's stories are the ones the entity stage read as market news
  // for it (`onVenueList`), and no others. They were any article carrying one
  // of its tags or linking its country: London listed a by-election and a
  // wildlife census, Stockholm three Nobel prizes, and on the 2026-10-10 build
  // 40 of the 42 stories on seven such lists were none of the market's news.
  const enriched = {
    ...raw,
    exchanges: (raw.exchanges || []).map((e) => {
      const hits = []
      for (const a of sorted) {
        if (!onVenueList(a.meta, `mkt:${e.id}`)) continue
        hits.push(relatedRow(a))
        if (hits.length >= 8) break
      }
      const d = dispatch[`mkt:${e.id}`]
      // Translated here, not in the island, for the same reason and by the same
      // call the map points use above: the catalog holds the untranslated
      // source string so joins stay stable, and the display layer renames. This
      // is what prints Yafa rather than Tel Aviv beside the TA-125.
      return {
        ...e,
        city: displayLocation(e.city) || e.city,
        ...relatedOf(d, hits),
        ...(d?.standing ? { standing: d.standing } : {}),
        ...(d?.recent ? { recent: d.recent } : {}),
      }
    }),
  }
  writeFileSync(join(DIST_DIR, 'api', 'markets.json'), JSON.stringify(enriched))
  for (const e of enriched.exchanges) {
    if (!Array.isArray(e.series?.values) || e.series.values.length < 2) continue
    extraIndicators.push({
      id: `mkt:${e.id}`,
      label: e.indexName ? `${e.name} (${e.indexName})` : e.name,
      unit: e.currency || '',
      source: 'exchange',
      sourceLabel: e.sourceLabel || 'Yahoo Finance',
      cadence: 'daily',
      values: e.series.values,
      periods: e.series.periods || [],
      asOf: e.asOf || '',
    })
  }
  const withCoverage = enriched.exchanges.filter((e) => e.relatedArticles.length).length
  console.log(
    `  Built: api/markets.json (${enriched.exchanges.length} exchanges, ${withCoverage} with coverage)`,
  )
}

// Company quotes — the app's `largest companies` list and its strip gauges,
// and the map's `companies` row. The catalog's standing sentence rides along as
// `blurb`; what the build adds is the desk's account of each share where it
// wrote one (`recent`, from the indicator dispatch's `co:<id>`), and the
// stories behind that account or, without one, the stories about the company
// (`lib/companies.js`). The stamp is held: after New York
// closes on a Friday nothing in it moves until Sunday's Riyadh close, and an
// unheld `generated` would send it to every reader again each cycle anyway.
//
// Caught, unlike the layers above: the map reads this file only where the
// build says it wrote it (`mapFeeds`), and a snapshot the fetcher half-wrote
// must cost one list, never the cycle its build.
/** The payloads written only where their snapshot exists, as `data-feeds` on
 *  the map's shell: the island fetches the ones named and no others. */
const mapFeeds = []
const companiesSrc = join(ROOT, 'content', '.companies.json')
/** `co:<id>` by the ticker its share is tagged with (`stocks:<ticker>`), so a
 *  story that draws the company does not offer the same share again as a chip. */
const companyByTicker = new Map()
if (existsSync(companiesSrc)) {
  try {
    const snapshot = JSON.parse(readFileSync(companiesSrc, 'utf8'))
    const payload = companiesPayload(snapshot, sorted, {
      dispatch,
    })
    writeFileSync(
      join(DIST_DIR, 'api', 'companies.json'),
      JSON.stringify(apiStamps.hold('companies', payload)),
    )
    for (const c of snapshot.companies ?? []) {
      for (const t of c.tickers ?? []) companyByTicker.set(`stocks:${t}`, `co:${c.id}`)
    }
    for (const c of payload.companies) {
      if (!(c.series?.values?.length >= 2)) continue
      extraIndicators.push({
        id: `co:${c.id}`,
        label: `${c.name} shares`,
        unit: c.currency === 'USD' ? '$' : c.currency,
        source: 'company',
        sourceLabel: c.sourceLabel,
        cadence: 'daily',
        values: c.series.values,
        periods: c.series.periods,
        asOf: c.asOf,
        standing: c.blurb,
      })
    }
    mapFeeds.push('companies')
    const withCoverage = payload.companies.filter((c) => c.relatedArticles.length).length
    console.log(
      `  Built: api/companies.json (${payload.companies.length} companies, ${withCoverage} with coverage)`,
    )
  } catch (err) {
    console.error(`  WARNING: api/companies.json not built — ${err?.message || err}`)
  }
}

// AI labs — the app's `AI models` list: each lab's best score on Epoch AI's
// capabilities index at each release, and its newest reported revenue and
// valuation (`lib/ai-models.js`). The map's `ai` row reads the scores. The
// stamp is held, and the fetcher's own `fetched` clock is left behind: the
// scores change a few times a week, the fetch happens daily, and either stamp
// unheld would send ten unchanged labs to every reader each day.
//
// Caught, for the companies' reason.
const aiModelsSrc = join(ROOT, 'content', '.ai-models.json')
if (existsSync(aiModelsSrc)) {
  try {
    const payload = aiModelsPayload(JSON.parse(readFileSync(aiModelsSrc, 'utf8')))
    if (!Array.isArray(payload.labs) || payload.labs.length === 0) throw new Error('no labs')
    writeFileSync(
      join(DIST_DIR, 'api', 'ai-models.json'),
      JSON.stringify(apiStamps.hold('ai-models', payload)),
    )
    for (const l of payload.labs) {
      if (!(l.series?.values?.length >= 2)) continue
      extraIndicators.push({
        id: `ai:${l.id}`,
        label: `${l.name}’s top model score`,
        unit: 'points',
        source: 'epoch',
        sourceLabel: 'Epoch AI capability index',
        cadence: 'release',
        // A score is on a scale with no zero that means anything.
        change: 'points',
        values: l.series.values,
        periods: l.series.periods.map(fullDay),
        asOf: l.asOf,
        standing: l.blurb,
      })
    }
    mapFeeds.push('ai-models')
    console.log(`  Built: api/ai-models.json (${payload.labs.length} labs)`)
  } catch (err) {
    console.error(`  WARNING: api/ai-models.json not built — ${err?.message || err}`)
  }
}

// Records — the official counts the stories draw (`lib/records.js`): deaths in a
// war by month, an outbreak's cases, the rain at a flooded town. Each has a page
// and a chart like any series, and is on no list of instruments. Their own file
// beside the entity ones, for the app: a payload no installed version reads.
const recordsSrc = pathOf('records')
if (existsSync(recordsSrc)) {
  try {
    const { records = [] } = JSON.parse(readFileSync(recordsSrc, 'utf8'))
    extraIndicators.push(...records)
    writeFileSync(join(DIST_DIR, 'api', 'records.json'), JSON.stringify(apiStamps.hold('records', { generated, records })))
    console.log(`  Built: api/records.json (${records.length} records)`)
  } catch (err) {
    console.error(`  WARNING: api/records.json not built — ${err?.message || err}`)
  }
}

// GDACS disaster snapshot — pre-fetched alert list + EQ/TC population
// details, one server-side fetch per cycle replacing N fetches per install.
// Passthrough: the pipeline writes the API-shape directly, and the build
// mirrors it under dist/api/ with its stamp held (`apiStamps`). Missing input
// degrades gracefully (mobile renders an empty disaster layer when the
// endpoint 404s).
/**
 * What the hazard sources hold, kept as each snapshot is read so the country
 * pages can say what they count in one country (`lib/country-hazards.js`).
 * A snapshot that is missing leaves its key unset, and a page says nothing
 * about it.
 */
const hazardSources = {}
const gdacsSrc = join(ROOT, 'content', '.gdacs.json')
if (existsSync(gdacsSrc)) {
  const g = JSON.parse(readFileSync(gdacsSrc, 'utf8'))
  hazardSources.alerts = g.alerts
  writeFileSync(join(DIST_DIR, 'api', 'gdacs.json'), JSON.stringify(apiStamps.hold('gdacs', g)))
  const detailCount = g.details ? Object.keys(g.details).length : 0
  console.log(`  Built: api/gdacs.json (${g.alerts?.length ?? 0} alerts, ${detailCount} details)`)
}

// Conflict-events snapshot — UCDP candidate GED, parallel to GDACS but
// for the mobile globe's conflict layer. Passthrough: pipeline writes the
// API-shape directly, build mirrors it with its stamp held (`apiStamps`) —
// the fetcher re-stamps the snapshot every six hours and the events move
// about monthly. Missing input degrades gracefully (mobile renders an empty
// conflict layer on 404).
const conflictSrc = join(ROOT, 'content', '.conflict.json')
if (existsSync(conflictSrc)) {
  const c = JSON.parse(readFileSync(conflictSrc, 'utf8'))
  hazardSources.conflict = c
  writeFileSync(
    join(DIST_DIR, 'api', 'conflict.json'),
    JSON.stringify(apiStamps.hold('conflict', c)),
  )
  console.log(`  Built: api/conflict.json (${c.events?.length ?? 0} events, ${c.windowStart} → ${c.windowEnd})`)
}

// Genocide determinations — the one overlay with no feed behind it. Written by
// hand in shared/genocide.ts, with the UN body, document and date on every
// entry, and published so the app and anything after it read the same record
// the map draws. Only `determination` entries ship: see that file for the bar.
const { GENOCIDE_MARKED } = await loadShared('genocide.ts')
writeFileSync(
  join(DIST_DIR, 'api', 'genocide.json'),
  JSON.stringify({ situations: GENOCIDE_MARKED }),
)
console.log(`  Built: api/genocide.json (${GENOCIDE_MARKED.length} situations)`)

// IODA country outage snapshot — internet connectivity scored against each
// country's own 90-day baseline. Passthrough, same fail-soft shape as the two
// above. Nothing renders it yet: see the header of scripts/fetch-ioda.js for
// why the map layer was not built, and what would have to be true to build it.
// Published so the data is inspectable and so a per-cycle series accumulates.
const iodaSrc = join(ROOT, 'content', '.ioda.json')
if (existsSync(iodaSrc)) {
  cpSync(iodaSrc, join(DIST_DIR, 'api', 'ioda.json'))
  const i = JSON.parse(readFileSync(iodaSrc, 'utf8'))
  console.log(`  Built: api/ioda.json (${i.countries?.length ?? 0} countries, ${i.recentDays}d vs ${i.baselineDays}d)`)
}

// Trends snapshot — full indicator catalog with values/periods. Mobile
// EntitySheet fetches this to render charts for any entity tapped in an
// article body. Ships the newest snapshot as api/trends.json (single file,
// current as of this deploy). Per-date snapshots are kept 30 days on the
// pipeline host only — the cycle has not committed them since 2026-08-09, so
// git history holds them up to that date and no later.
//
// Dated by the snapshot it shipped, not by today: this looked up
// `content/trends/${today}.json`, which only exists once that day's fetch
// stage has run. Any build before the fetch — or on a day it failed — dropped
// the endpoint entirely, with no log line saying so. Falling back to the
// newest snapshot is what entity pages have always done.
const trendsSrc = latestTrendsPath()
/** The indicator ids the snapshot actually carries, for `analysis.json` below.
 *  Null when there is no snapshot, in which case nothing is filtered. */
let liveIndicatorIds = null
let liveSnapshotAsOf = null
if (trendsSrc && existsSync(trendsSrc)) {
  const snapshot = JSON.parse(readFileSync(trendsSrc, 'utf8'))
  // `standing` joined on, which is why this is a read-modify-write and no
  // longer a `cpSync`. This is the payload the instrument rail reads, so it is
  // where the row's own sentence has to arrive — the copy left it out at first
  // and every rail row went on printing the hardcoded block constant while
  // `/e/{id}` and the cards had prose. `recent` deliberately stays off it: it
  // is only wanted when a card opens, and it rides `/api/entity/{id}.json`.
  const described = (ind) => {
    const s = dispatch[ind.id]?.standing
    return s ? { ...ind, standing: s } : ind
  }
  const settled = (snapshot.settled ?? []).map(described)
  const withStanding = {
    ...snapshot,
    indicators: (snapshot.indicators ?? []).map(described),
    ...(settled.length > 0 ? { settled } : {}),
    events: (snapshot.events ?? []).map((ev) => {
      const d = eventsDispatch[ev.id]
      if (!d) return ev
      return {
        ...ev,
        standing: d.standing,
        recent: d.recent,
        relatedArticles: citedOr(d, []),
      }
    }),
  }
  writeFileSync(join(DIST_DIR, 'api', 'trends.json'), JSON.stringify(withStanding))
  // A settled contract has no row in the lists and keeps its page and its
  // paragraph, for the story that draws it (`settledRows`, lib/trends-carry.js).
  extraIndicators.push(...settled)
  liveIndicatorIds = new Set([...withStanding.indicators, ...settled].map((i) => i.id))
  liveSnapshotAsOf = snapshot.asOf ?? null
  const n = withStanding.indicators.length
  const withProse = withStanding.indicators.filter((i) => i.standing).length
  const eventsN = withStanding.events.length
  const eventsDescribed = withStanding.events.filter((e) => e.standing).length
  console.log(
    `  Built: api/trends.json (${n} indicators, ${withProse} described, ` +
      `${eventsN} events, ${eventsDescribed} described, ${snapshot.asOf ?? 'undated'})`,
  )
} else {
  console.log('  Skipped: api/trends.json (no snapshot in content/trends/)')
}

/**
 * The movement analysis, for a reader who cannot open a card to get it.
 *
 * `recent` is the dispatch's account of what has happened to an instrument and
 * why — the answer to the question a chart that just moved actually raises. On
 * the web it arrives per-instrument, on the press that opens a card, from
 * `/api/entity/{id}.json`. The app has no such page and no such press: its
 * graph decks build a whole column up front and gate deck membership on having
 * an explanation, so it needs every instrument's paragraph before it renders
 * anything.
 *
 * A second endpoint rather than a wider `trends.json`, because that payload is
 * also what the homepage's instrument rail downloads, and 17KB of prose no rail
 * row displays is a real cost paid by every visit for one consumer's benefit.
 *
 * `cp:` and `mkt:` items are not here: their `recent` already rides
 * `api/chokepoints.json` and `api/markets.json`, and a second copy is a second
 * thing to drift. Which of the bare ids a consumer wants is the consumer's
 * judgement — this payload does not make it.
 *
 * An empty `recent` is omitted rather than shipped blank, so a consumer's
 * fallback to `standing` fires on absence and never on an empty string.
 *
 * The prose and nothing else. Adding `citations` measured 34.7KB against 17.2KB
 * without them — half the file, for 50 items x 4 resolved rows that no card
 * renders: the app's `related` is ranking metadata it derives locally, and it
 * is deliberately not printed under an analysis that already names the stories.
 * Doubling a payload for a list no reader sees is the cost this endpoint exists
 * to avoid paying on `trends.json`. They remain on `/api/entity/{id}.json`, and
 * on the chokepoint and exchange payloads, for the surfaces that do show them.
 *
 * Only ids the snapshot beside it carries. The dispatch is a cache keyed by
 * every instrument the desk has ever narrated, and the Polymarket and `wiki-*`
 * sets rotate, so it holds paragraphs for markets the payload no longer ships:
 * measured 2026-09-04, 12 of 76 items — 4KB the app downloaded on every launch
 * and could attach to nothing. The `dropped` count in the log is the health
 * metric for the sticky Polymarket selection: it should sit near zero.
 */
{
  const items = {}
  let dropped = 0
  for (const [id, d] of Object.entries(dispatch)) {
    if (id.includes(':')) continue
    if (liveIndicatorIds && !liveIndicatorIds.has(id)) {
      dropped++
      continue
    }
    const recent = d?.recent?.trim()
    if (!recent) continue
    // The stories that paragraph was grounded in. The app's odds line under a
    // story is this list inverted (`oddsByStory`), and a card marks them on its
    // chart. They ride here rather than on `trends.json`, for the reason
    // `recent` does: joined there they added 24KB (+35%) to what every homepage
    // visit downloads for a rail that prints no story. While they were on
    // neither, the app's odds line never rendered.
    const related = citedOr(d, [])
    items[id] = related.length ? { recent, relatedArticles: related } : { recent }
  }
  writeFileSync(
    join(DIST_DIR, 'api', 'analysis.json'),
    JSON.stringify({
      generatedAt: dispatchFile.generatedAt ?? generated,
      windowDays: dispatchFile.windowDays ?? null,
      items,
    }),
  )
  console.log(
    `  Built: api/analysis.json (${Object.keys(items).length} explained, ` +
      `${dropped} dropped — not in the ${liveSnapshotAsOf ?? 'current'} snapshot, ` +
      `${dispatchFile.generatedAt ?? 'undated'})`,
  )
}

// Legacy flat endpoint (backwards compatible)
writeFileSync(join(DIST_DIR, 'api', 'articles.json'), JSON.stringify({ generated, articles: apiArticles.map(a => ({ ...a, category: CATEGORY_ORDER.find(c => apiCategories[c]?.includes(a)) ?? 'politics', body: a.sentences.join(' ') })) }))
console.log(`  Built: api/articles.json (${apiArticles.length} articles)`)

// Per-category endpoints
for (const [cat, catArticles] of Object.entries(apiCategories)) {
  writeFileSync(join(DIST_DIR, 'api', 'articles', `${cat}.json`), JSON.stringify({ generated, category: cat, articles: catArticles }))
  console.log(`  Built: api/articles/${cat}.json (${catArticles.length} articles)`)
}

// Briefing availability for meta. Expose the latest briefing whenever its
// mp3 still exists on disk — generate-briefing.js cleans up files older
// than 7 days, so the file-existence check is itself the freshness window.
// Older approach (36h time gate) hid playable mp3s for up to 5 days.
const apiBriefingMetaPath = join(ROOT, 'content', 'audio', 'briefing-meta.json')
let briefingInfo = null
if (existsSync(apiBriefingMetaPath)) {
  const bm = JSON.parse(readFileSync(apiBriefingMetaPath, 'utf-8'))
  const mp3Path = join(ROOT, 'content', 'audio', `briefing-${bm.date}.mp3`)
  if (existsSync(mp3Path)) {
    // `generated` says which recording is at that address. A briefing can be
    // recorded again under the same date — 2026-09-26 was, at 17:34, with a
    // new voice — and the app keeps a downloaded mp3 by its URL and a place
    // in it by date, so it went on playing the first recording and resumed a
    // position from it in the second. Additive: older app builds ignore it.
    briefingInfo = {
      date: bm.date,
      available: true,
      duration: bm.duration ?? 0,
      ...(typeof bm.generated === 'string' ? { generated: bm.generated } : {}),
    }
  }
}

// Pre-grouped endpoint. Full payload — consumed by workers/mcp (which reads
// `contexts` and `threadSummary`) and by the dashboard's quality tab.
writeFileSync(join(DIST_DIR, 'api', 'feed.json'), JSON.stringify({
  generated,
  categories: apiCategories,
  briefing: briefingInfo,
  contexts: contextIndex
}))
console.log(`  Built: api/feed.json (${apiArticles.length} articles, pre-grouped)`)

// Pre-grouped endpoint for mobile — same articles, none of the payload the app
// never opens. `contexts` is a ~3,200-entry brief index (89% of feed.json's
// bytes) and `threadSummary` another ~25 KB; the app reads neither. Shipping
// them cost ~180 KB gzipped on every cold launch, every content-rotation
// refresh, and every 4-hour background task, against ~15 KB of actual reading
// material. Derived from `apiCategories` so the article shape cannot drift
// between the two endpoints.
const liteCategories = Object.fromEntries(
  Object.entries(apiCategories).map(([cat, articles]) => [
    cat,
    articles.map(({ threadSummary, ...rest }) => rest)
  ])
)
writeFileSync(join(DIST_DIR, 'api', 'feed-lite.json'), JSON.stringify({
  generated,
  categories: liteCategories,
  briefing: briefingInfo
}))
console.log(`  Built: api/feed-lite.json (${apiArticles.length} articles, mobile)`)

// Build the same six headlines per section that the app projects locally.
// This module is pure, so the existing in-memory TypeScript loader needs no mobile dependencies.
const { selectNewsWidget } = await loadShared('../mobile/lib/news-widget.ts')
const widgetNews = selectNewsWidget({ generated, categories: liteCategories })
if (!widgetNews) throw new Error('Invalid news widget edition')
writeFileSync(join(DIST_DIR, 'api', 'widget-news.json'), JSON.stringify({ version: 1, ...widgetNews }))

// ── The Swedish payload, for islam.se ──────────────────────────────────────
//
// islam.se carries a small "Världen just nu" band and a /nyheter/ page, both
// fed from here. Nothing Swedish is rendered on zuhd.news: this endpoint is
// linked from no page, is in neither sitemap nor feed.xml, and carries
// `X-Robots-Tag: noindex` in `public/_headers`.
//
// It is a NEW endpoint rather than fields on `feed.json`, because the JSON
// APIs are a published contract and the app is live in both stores.
//
// Built from `sorted` rather than from `apiCategories`, deliberately. The two
// differ in both window and shape: `apiCategories` is a 24h window with a
// per-category backfill and carries the full English article, while this is a
// flat 48h list of Swedish text. Deriving it from the grouped object would
// mean unpicking the grouping and then discarding most of each article — the
// anti-drift guarantee that matters here is the assertion in
// `sv-payload.test.js` that the shared fields agree, not a shared expression.
//
// 48h, where the UI shows 24h: the extra day is what keeps a link shared
// yesterday evening resolvable this morning rather than falling back.
const svSrc = join(ROOT, 'content', '.sv.json')
const svTranslations = existsSync(svSrc)
  ? JSON.parse(readFileSync(svSrc, 'utf8')).articles || {}
  : {}
const svCutoff = Date.now() - SV_WINDOW_MS
const svArticles = sorted
  .filter(a => svTranslations[a.slug] && svEventTime(a.meta, a.addedAt) >= svCutoff)
  .sort((a, b) => svEventTime(b.meta, b.addedAt) - svEventTime(a.meta, a.addedAt))
  .map(a => svFeedItem(a, svTranslations[a.slug], SHARE.shareUrl(a.slug)))

mkdirSync(join(DIST_DIR, 'api', 'sv'), { recursive: true })
writeFileSync(join(DIST_DIR, 'api', 'sv', 'feed.json'), JSON.stringify({
  generated,
  fonster: 'PT48H',
  artiklar: svArticles
}))
console.log(`  Built: api/sv/feed.json (${svArticles.length} articles, sv, 48h)`)

// (eventTime hoisted above formatKickerDate — every surface that says how old a
// story is now reads it, not just the geo layers.)

// Heatmap endpoint — 72h of geo-located article points for globe time-decay rendering
const HEATMAP_WINDOW_MS = 72 * 60 * 60 * 1000
const heatmapCutoff = Date.now() - HEATMAP_WINDOW_MS
const heatmapPoints = sorted
  .filter(a => a.addedAt >= heatmapCutoff && a.meta.lat != null && a.meta.lng != null)
  .map(a => {
    const tl = a.meta.threadLabel
    return {
      lat: Number(a.meta.lat),
      lng: Number(a.meta.lng),
      c: Number(a.meta.eventCoverage) || 0,
      t: eventTime(a),
      l: tl ? (tl.includes(':') ? tl.slice(0, tl.indexOf(':')) : tl) : (a.meta.title || ''),
    }
  })
writeFileSync(join(DIST_DIR, 'api', 'heatmap.json'),
  JSON.stringify({ generated, points: heatmapPoints }))
console.log(`  Built: api/heatmap.json (${heatmapPoints.length} points, 72h)`)

// Map endpoints — the full 14-day geo-located corpus behind the homepage
// situational map. Deliberately separate from articles.json/feed.json: those
// are the 24h reading surface mobile depends on, this is the wide, thin point
// set.
//
// Split in two on purpose. map.json is everything needed to *render* a beacon
// and label it; the lead sentences live in map-leads.json, fetched during idle
// after first paint. Inlining the leads tripled the payload the homepage
// blocks on, for text that isn't visible until someone hovers something.
//
// `w` is the beacon's size channel, and it is computed here rather than in the
// browser because the honest version needs the whole corpus at once.
//
// Two things make the raw eventCoverage number unusable as a radius. It is
// absent on roughly two thirds of articles — the selector only records it when
// the feed reported it — and where present it is occasionally nonsense (the
// corpus holds values like 157957, which is not a number of outlets). A plain
// log curve therefore pinned most of the map at the minimum radius while a
// handful of bad rows saturated the top, so the size channel carried almost no
// information.
//
// A percentile rank over the values we actually have fixes both at once: it
// spends the full 0..1 range on real distinctions and an outlier is just "the
// largest", worth no more than the next one down. Articles with no coverage
// figure carry no `w` at all — the map gives them a fixed neutral size, which
// says "unknown" instead of falsely saying "smallest".
const coverageRanks = (() => {
  const known = sorted
    .filter(a => a.meta.lat != null && a.meta.lng != null)
    .map(a => Number(a.meta.eventCoverage))
    .filter(v => Number.isFinite(v) && v > 0)
    .sort((x, y) => x - y)
  if (known.length < 2) return null
  return (v) => {
    // Index of the first value >= v, i.e. this story's standing in the field.
    let lo = 0
    let hi = known.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (known[mid] < v) lo = mid + 1
      else hi = mid
    }
    return Math.round((lo / (known.length - 1)) * 100) / 100
  }
})()

/**
 * A story's opening blocks as the map prints them: plain text.
 *
 * Body copy is markdown, and the pipeline writes country tags as
 * `[Iran](country:IR)`. The rail and the popup render plain text, so links are
 * unwrapped to their label and the same typographic quotes the rest of the
 * site uses are applied. The dateline is stripped outright rather than
 * re-styled the way `buildArticle` does it — the popup's kicker already
 * prints the place, so the body's own "City — " would be a second copy
 * pushing the sentence itself out from the left edge.
 *
 * Two blocks are the lead the preview card shows (`map-leads.json`).
 *
 * @param {{ body: string }} a
 * @param {number} blocks
 */
const openingText = (a, blocks) => {
  const datelineMatch = a.body.match(DATELINE_RE)
  const body = datelineMatch ? a.body.slice(datelineMatch[0].length) : a.body
  return smartQuotes(
    splitBlocks(body)
      .slice(0, blocks)
      .join(' ')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/\*\*?([^*]+)\*\*?/g, '$1'),
  ).trim()
}

/**
 * Which countries each story is about (`MapPoint.k`), for the figures the box
 * in the map's corner shows while the story is open. On the point and not in
 * the story's own payload, so the box opens with the card and not after it.
 */
const { codeFromTopojsonName } = await loadShared('countries/iso.ts')
const countriesBySlug = new Map(
  archive.stories
    .filter((s) => s.slug.slice(0, 10) >= archiveCutoffDate && s.lat != null && s.lng != null)
    .map((s) => {
      const place = placeFinders().nameAt(s.lat, s.lng)
      const home = place ? codeFromTopojsonName(place) : null
      return [
        s.slug,
        storyCountries(
          s.countries.filter((/** @type {string} */ iso) => ROUTABLE_COUNTRIES.has(iso)),
          home && ROUTABLE_COUNTRIES.has(home) ? home : null,
        ),
      ]
    }),
)

/**
 * One story as the map plots it. Both payloads are made here, the fortnight's
 * and the archive's: written twice, only one of them curled a title's quotes.
 *
 * @param {Record<string, any>} meta
 * @param {{ slug: string, t: number, n: number }} own
 */
const mapPointOf = (meta, { slug, t, n }) => {
  const cov = Number(meta.eventCoverage)
  const hasCov = Number.isFinite(cov) && cov > 0
  // Source disagreement. The pipeline measures how far apart the outlets
  // covering a story sit in sentiment; a contested story is a different kind
  // of event from a uniformly reported one, and the map had no way to say so.
  const div = Number(meta.sentimentDivergence)
  const about = countriesBySlug.get(slug) ?? []
  return {
    lat: Number(meta.lat),
    lng: Number(meta.lng),
    t,
    c: hasCov ? cov : 0,
    cat: meta.category || 'politics',
    slug,
    title: smartQuotes(meta.title || 'Untitled'),
    // Display layer, matching the app: locations in historic Palestine are
    // shown under their original Arabic names. The frontmatter is untouched —
    // `location` still has to equal the dateline city exactly, which mobile's
    // dateline strip depends on.
    loc: displayLocation(meta.location || '') || '',
    n,
    // One percentile function for both, deliberately. Ranking the archive
    // against its own distribution would make a radius mean one thing inside
    // the fortnight and another outside it, on a map that draws both at once.
    ...(hasCov && coverageRanks ? { w: coverageRanks(cov) } : {}),
    ...(Number.isFinite(div) && div > 0 ? { d: Math.round(div * 100) / 100 } : {}),
    ...(about.length ? { k: about } : {}),
  }
}

const mapPoints = sorted
  .filter(a => a.meta.lat != null && a.meta.lng != null)
  .map(a => mapPointOf(a.meta, { slug: a.slug, t: eventTime(a), n: a.sources.length }))
  .sort((a, b) => a.t - b.t)

// The three most covered stories of each Makkah day, which the list beside the
// map sets a step larger (`MapPoint.b`). Coverage takes a day to arrive, so a
// rank over the whole window would leave the newest days with none. A story
// near the bottom of that wider rank is not big because its day was quiet.
{
  const days = new Map()
  for (const p of mapPoints) {
    if (!(p.w >= 0.4)) continue
    const day = Math.floor((p.t + 3 * 3_600_000) / 86_400_000)
    days.set(day, [...(days.get(day) ?? []), p])
  }
  for (const stories of days.values()) {
    for (const p of stories.sort((a, b) => b.c - a.c).slice(0, 3)) p.b = 1
  }
}
const mapWindow = {
  start: mapPoints.length ? mapPoints[0].t : Date.now(),
  end: mapPoints.length ? mapPoints[mapPoints.length - 1].t : Date.now(),
}
// Written after the story cards, which is where a row's figure (`f`) is known:
// see `storyFigure` below.

// The story archive — everything between the build window and 90 days back.
//
// The map's time range used to stop at the fortnight because the corpus the
// build produces stops there. Once that control also drives the money block's
// sparklines it grew a 30d and a 90d step, and a range whose two widest
// positions showed the same beacons as the third would be a control lying about
// half of what it governs.
//
// **A separate endpoint, not a wider `map.json`.** The 14-day payload is 217 KB
// (73 KB gzipped, a third of it the hooks) and is `<link rel=preload>`ed — it
// is what the homepage blocks on. Ninety days is 4,700 stories, which measured
// at roughly six and a half times the payload without hooks, so folding them in
// would put ~250 KB of gzipped JSON in front of first paint for stories most
// readers will never ask for. This is the
// bargain `map-leads.json`, the conflict feed and the water layers all already
// strike: ship what the opening view needs, fetch the rest when something asks.
// Nobody who stays inside a week ever downloads it.
//
// Parsed light and separately: `buildArticle` renders markdown, an isnad and a
// page, and none of that reaches a beacon. Frontmatter alone across 4,000 files
// measured at 411 ms, against the seconds a full build of them would cost on
// every one of five daily cycles.
const archivePoints = beforeWindow
  .map(({ slug, meta }) => {
    if (meta.lat == null || meta.lng == null) return null
    // No mtime fallback here, unlike `eventTime`. That fallback exists because
    // a rewritten file's date can be unparseable and the story is still today's
    // news; a story three months old with no readable date has nothing a
    // `statSync` on 4,000 files would recover, and the scrubber would place it
    // at the moment of the build.
    const t = meta.date ? Date.parse(meta.date) : NaN
    if (!Number.isFinite(t)) return null
    return mapPointOf(meta, { slug, t, n: Array.isArray(meta.sources) ? meta.sources.length : 0 })
  })
  .filter(Boolean)
  .sort((a, b) => a.t - b.t)
writeFileSync(join(DIST_DIR, 'api', 'map-archive.json'),
  JSON.stringify({
    generated,
    window: {
      start: archivePoints.length ? archivePoints[0].t : mapWindow.start,
      end: mapWindow.start,
    },
    points: archivePoints,
  }))
console.log(
  `  Built: api/map-archive.json (${archivePoints.length} points, ${BUILD_WINDOW_DAYS}–${MAP_ARCHIVE_DAYS}d)`,
)

// Thermal anomalies — NASA FIRMS active-fire detections, joined to the stories
// they may corroborate. Here rather than beside the GDACS mirror because this is
// the one overlay that is *about* the corpus: the join needs `eventTime` and the
// same geo-located set behind map.json, and an event with nothing to corroborate
// is not published at all.
//
// That last rule is the layer, and it took three gates to get right.
// `content/.firms.json` holds every clustered anomaly within 75 km of a story
// location — 1,391 on the snapshot this was built against — because the
// fetcher's AOI is a 10° grid that knows nothing about *when* anything happened.
// Adding the time window takes it to 58. Adding `isThermallyRelevant` takes it
// to **11**, and that third gate is not a refinement, it is the layer: without
// it the map published a veld fire outside Johannesburg cited against "Joburg
// Bills Wrong Owners", because a city-centroid join catches every fire in a
// metropolitan region. See `lib/firms.js` for the whole account.
//
// The wider snapshot stays on disk and unpublished, the way fetch-ioda.js keeps
// its series: the evidence is inspectable, and only what can be explained is
// drawn.
const firmsSrc = join(ROOT, 'content', '.firms.json')
if (existsSync(firmsSrc)) {
  const raw = JSON.parse(readFileSync(firmsSrc, 'utf8'))
  // The same filter map.json uses, plus the two fields the card needs that a map
  // point does not carry: a formatted date, and the place name to print a
  // distance against.
  const geoIndex = sorted
    .filter((a) => a.meta.lat != null && a.meta.lng != null)
    // Title and concepts, the same haystack the chokepoint and market joins
    // build — and deliberately not the body, which admits matches on a passing
    // mention rather than on what a story is about.
    .filter((a) =>
      isThermallyRelevant(
        [a.title, ...(a.concepts || []).map((x) => (typeof x === 'object' ? x.label : x))].join(' '),
      ),
    )
    .map((a) => ({
      slug: a.slug,
      title: a.title,
      date: a.meta.date,
      dateFormatted: a.dateFormatted,
      loc: displayLocation(a.meta.location || '') || '',
      lat: Number(a.meta.lat),
      lng: Number(a.meta.lng),
      t: eventTime(a),
    }))
  const firmsEvents = []
  for (const event of raw.events ?? []) {
    const hits = nearestStories(event, geoIndex)
    if (hits.length === 0) continue
    // `seedKm` was the fetcher's coarse distance-to-any-story, used only to bound
    // the snapshot. The published distance is to the story actually cited.
    const { seedKm, ...rest } = event
    firmsEvents.push({
      ...rest,
      // **The app's shape, because the app reads this endpoint** (since
      // 2026-09-13, `mobile/lib/overlays.ts`): `near` a place-name string it
      // prints as text, `relatedArticles` slugs it looks up. This emitted
      // `near: {loc, km}` and story objects, which the app's validator rejects
      // and its <Text> would crash on — hidden until 2026-09-25 only because
      // no event had ever been joined (FIRMS_MAP_KEY was missing, so the
      // payload was always `events: []`). The web's richer card reads the two
      // additive fields below instead.
      near: hits[0].loc,
      relatedArticles: hits.map((h) => h.slug),
      nearKm: hits[0].km,
      related: hits.map((h) => ({
        slug: h.slug,
        title: h.title,
        date: h.date,
        dateFormatted: h.dateFormatted,
        km: h.km,
      })),
    })
  }
  writeFileSync(
    join(DIST_DIR, 'api', 'firms.json'),
    JSON.stringify(
      apiStamps.hold('firms', {
        generated,
        source: raw.source,
        dayRange: raw.dayRange,
        joinRadiusKm: raw.joinRadiusKm,
        events: firmsEvents,
        // What was dropped and why, carried through from the fetcher and extended.
        // A bounded layer that does not say what it left out reads as complete.
        skipped: {
          ...(raw.skipped ?? {}),
          unjoined: (raw.events?.length ?? 0) - firmsEvents.length,
        },
      }),
    ),
  )
  console.log(
    `  Built: api/firms.json (${firmsEvents.length} anomalies joined to coverage, ` +
      `${(raw.events?.length ?? 0) - firmsEvents.length} unjoined)`,
  )
}

// Two marks cut from the records' data (`fetch-records.js`): the Ebola outbreak by
// health zone, and the volcanoes the Smithsonian's weekly report has in eruption.
// Neither needs a story beside it. Each is left out when its source went quiet
// for longer than its family's `keep`, since the fetcher drops it then.
const heldRecords = readJson(pathOf('recordsBase'))?.families ?? {}
{
  const { zones: centres } = JSON.parse(readFileSync(join(ROOT, 'shared', 'data', 'drc-health-zones.json'), 'utf8'))
  const nameKey = (/** @type {string} */ s) => s.normalize('NFD').toLowerCase().replace(/[^a-z0-9]/g, '')
  const zones = (heldRecords.ebola?.data?.zones ?? []).flatMap((/** @type {any} */ z) => {
    const at = centres[nameKey(z.name)]
    return at ? [{ id: `zone-${z.code.toLowerCase()}`, name: at[0], lat: at[1], lng: at[2], cases: z.cases, before: z.before, asOf: z.asOf }] : []
  })
  if (zones.length) {
    writeFileSync(join(DIST_DIR, 'api', 'outbreak.json'), JSON.stringify(apiStamps.hold('outbreak', { generated, zones })))
    console.log(`  Built: api/outbreak.json (${zones.length} of ${heldRecords.ebola.data.zones.length} health zones placed)`)
  }
  const volcanoes = heldRecords.volcanoes?.data?.volcanoes ?? []
  if (volcanoes.length) {
    writeFileSync(join(DIST_DIR, 'api', 'volcanoes.json'), JSON.stringify(apiStamps.hold('volcanoes', { generated, volcanoes })))
    console.log(`  Built: api/volcanoes.json (${volcanoes.length} in eruption)`)
  }
}

// Acute food insecurity — the IPC's own area classifications, at Emergency and
// above. Beside the disaster and thermal mirrors rather than in the corpus join
// above, because unlike `firms.json` this layer is not *about* the corpus: an IPC
// determination stands whether or not we happened to write about that district
// this fortnight, in exactly the way a genocide determination does.
//
// `content/.ipc.json` holds every gated area at every phase — 1,852 across 25
// countries on the snapshot this was built against — and only the grave end is
// published: 105 areas, being the 101 the IPC classifies at Phase 4 or worse plus
// the four Gaza areas it classifies at Phase 3 while counting tens of thousands
// of people in Catastrophe. `publishable` in `lib/ipc.js` carries the argument for
// that compound bar. Same treatment `.firms.json` and `.ioda.json` get: the
// evidence stays inspectable, only what can be accounted for is drawn.
const ipcSrc = join(ROOT, 'content', '.ipc.json')
if (existsSync(ipcSrc)) {
  const raw = JSON.parse(readFileSync(ipcSrc, 'utf8'))
  const today = generated.slice(0, 10)
  const all = raw.areas ?? []
  const ipcAreas = []
  for (const a of all) {
    if (!publishable(a)) continue
    // The projection covering today, if the same analysis published one. Used for
    // one line on the card and never to pick a phase — see `lib/ipc.js`, which
    // owns the comparison so this is not a second copy of it.
    const supersedes = windowCoveringDay(a.projections, today)
    ipcAreas.push({
      // Stable and explicit, rather than derived in the island: this is the key
      // the hit test resolves a clicked mark through, and an id computed on the
      // client from a name is an id that changes when the name is tidied.
      id: `${a.iso3}:${a.area}`,
      area: a.area,
      level1: a.level1 || '',
      iso3: a.iso3,
      // Absent rather than guessed when the code is outside the IPC's own list,
      // so the card renders no country link instead of a broken one.
      iso2: ISO3_TO_ISO2[a.iso3] ?? undefined,
      phase: a.phase,
      phaseName: PHASE_NAMES[a.phase],
      confidence: a.confidence ?? undefined,
      prolongedCrisis: a.prolongedCrisis || undefined,
      lat: a.lat,
      lng: a.lng,
      vintage: a.vintage,
      ageMonths: a.ageMonths,
      from: a.from,
      to: a.to,
      // Only the figures a card states. The full per-phase breakdown stays in
      // `.ipc.json`; shipping twenty numbers per area to draw four of them is the
      // `feed.json` / `feed-lite.json` lesson applied before it costs anything.
      pop: {
        total: a.population?.total ?? null,
        p3plus: a.population?.p3plus ?? null,
        p4: a.population?.p4 ?? null,
        p5: a.population?.p5 ?? null,
      },
      ...(supersedes ? { supersededBy: supersedes } : {}),
    })
  }
  // Gravest first, then newest — so the reader of a truncated payload, and the
  // symbol layer's own sort, both lead with what matters most.
  ipcAreas.sort((a, b) => b.phase - a.phase || a.ageMonths - b.ageMonths)
  writeFileSync(
    join(DIST_DIR, 'api', 'ipc.json'),
    JSON.stringify(
      apiStamps.hold('ipc', {
        generated,
        source: raw.source,
        license: raw.license,
        ageLimitMonths: raw.ageLimitMonths,
        countries: [...new Set(ipcAreas.map((a) => a.iso3))].sort(),
        areas: ipcAreas,
        // Each country's caseload over every analysed area, drawn or not: the
        // bar above decides what is a mark, never who is counted. Gaza has no
        // area over it and 1.2 million people in Crisis or worse. A new key
        // beside `areas`, which is all any reader of this file has ever
        // validated.
        totals: countryTotals(all),
        skipped: {
          ...(raw.skipped ?? {}),
          // What the publication bar itself dropped, which the fetcher cannot know.
          belowBar: all.length - ipcAreas.length,
        },
      }),
    ),
  )
  hazardSources.totals = countryTotals(all)
  console.log(
    `  Built: api/ipc.json (${ipcAreas.length} areas at Emergency or worse across ` +
      `${new Set(ipcAreas.map((a) => a.iso3)).size} countries, ` +
      `${all.length - ipcAreas.length} below the bar; ${countryTotals(all).length} country totals)`,
  )
}

// Indicator map: id → {label, kind}. Drives the entity strip on both the
// article page and the map's story card, so only chips that actually resolve
// to a /e/{id} page + /api/entity/{id}.json blob are ever surfaced.
//
// Built here rather than beside the article pages that used to be its only
// consumer, because the story payloads below need it and are written first.
const indicatorMap = new Map()
{
  const p = latestTrendsPath()
  if (p) {
    const trends = JSON.parse(readFileSync(p, 'utf8'))
    for (const ind of trends.indicators || []) {
      if (ind?.id && !indicatorMap.has(ind.id)) {
        indicatorMap.set(ind.id, { label: ind.label, kind: ind.cadence || 'indicator', values: ind.values, unit: ind.unit })
      }
    }
  }
  // The straits, exchanges, companies and AI labs get pages too, so a chip or a
  // chart naming one resolves.
  for (const ind of extraIndicators) {
    if (!indicatorMap.has(ind.id)) {
      indicatorMap.set(ind.id, { label: ind.label, kind: ind.cadence || 'indicator', values: ind.values, unit: ind.unit, change: ind.change, reading: ind.reading, short: ind.short })
    }
  }
}
// Per-story payloads for the map's reading card. The map never navigates away
// to read — the card opens anchored at the story's own coordinates — so each
// story needs its rendered body reachable on its own. One small file per story
// rather than one large blob: only what is opened gets fetched.
mkdirSync(join(DIST_DIR, 'api', 'story'), { recursive: true })
let storyCount = 0
for (const a of sorted) {
  if (a.meta.lat == null || a.meta.lng == null) continue
  const thread = threadLookup.get(a.slug)
  writeFileSync(
    join(DIST_DIR, 'api', 'story', `${a.slug}.json`),
    JSON.stringify({
      slug: a.slug,
      title: a.title,
      date: a.meta.date,
      dateFormatted: a.dateFormatted,
      category: a.meta.category || 'politics',
      location: a.meta.location || '',
      eventCoverage: Number(a.meta.eventCoverage) || 0,
      bodyHtml: a.bodyHtmlBare,
      sentimentDivergence:
        a.meta.sentimentDivergence != null ? Number(a.meta.sentimentDivergence) : null,
      // `country` and `sentiment` were dropped here while feed.json (above)
      // forwarded both. That left the map's story card able to say "230
      // outlets" and nothing else — no names, no datelines, and no way to show
      // *what* the outlets disagreed about on a story the map had already
      // ringed as contested. The ring poses the question; these two fields are
      // the only answer we hold.
      sources: a.sources.map((x) => ({
        name: x.name,
        url: x.url || '',
        country: x.country || null,
        sentiment: x.sentiment != null ? Number(x.sentiment) : null,
        ...sourceExtras(x),
      })),
      /**
       * The indicators this story is about.
       *
       * The article page has carried these as a chip row for a long time and
       * the map's card never did, so the one surface built for a reader who
       * wants to see how things connect was the one surface that could not
       * reach a single chart. A story about the strait of Hormuz sat on the map
       * a few hundred pixels from the Brent series it is about, with no route
       * between them — and taking that route from an article means leaving for
       * `/e/{id}`, which on the map would mean abandoning a camera, a time
       * slice and a set of filters the reader built.
       *
       * Filtered through `indicatorMap` for the same reason the article strip
       * is: an entity naming a series we do not publish would be a chip that
       * opens an empty sheet.
       */
      ...(() => {
        const entities = followedSeries(a.meta, indicatorMap)
          .map((e) => ({
            id: e.indicatorId,
            label: indicatorMap.get(e.indicatorId).label || e.mention || e.indicatorId,
          }))
        return entities.length ? { entities } : {}
      })(),
      // The story's chart, filtered like the strip: an id this build does not
      // publish would open an empty panel.
      ...(() => {
        const id = typeof a.meta.chart === 'string' ? canonicalIndicatorId(a.meta.chart.trim()) : ''
        return id && indicatorMap.has(id) ? { chart: id } : {}
      })(),
      ...(thread?.threadLabel ? { threadLabel: thread.threadLabel } : {}),
      ...storyThreadJson(archive, a.slug),
    }),
  )
  storyCount++
}
console.log(`  Built: api/story/ (${storyCount} story cards)`)

/**
 * A story row's figure: the move its card's chart states, on the row's
 * `place · age` line (`Tehran · 14h ago · Hormuz −46.5%`).
 *
 * Only for a story whose prose names its series (`chart:`), the one the card
 * draws (`chartOf` in `_map/popup.ts`). The same model as the card's sparkline (`seriesModel` over
 * the whole published series), so the row and the card cannot state two
 * moves. Raw numbers only: the island formats them with the card's own
 * `signedPct` and `pointsFigure`. An optional key on `map.json`, which is the
 * map's and not one of the app's contracts.
 *
 * The label is the series' name cut to what a meta line holds. Attention
 * series are left out: `Iran +300%` beside a story about Iran reads as a fact
 * about the country, not about its Wikipedia page.
 */
{
  const { seriesModel } = await loadShared('chart/series.ts')
  const shortLabel = (label) =>
    String(label || '')
      .replace(/\s*\([^)]*\)/g, '')
      .replace(/^Strait of /, '')
      .replace(/ (?:Strait )?transits$/, '')
      .trim()
  const bySlug = new Map(sorted.map((a) => [a.slug, a]))
  const storyFigure = (a) => {
    const id = typeof a.meta.chart === 'string' ? canonicalIndicatorId(a.meta.chart.trim()) : ''
    if (!id || !indicatorMap.has(id) || id.startsWith('wiki-')) return null
    const ind = indicatorMap.get(id)
    const values = Array.isArray(ind.values) ? ind.values : []
    const model = seriesModel({ values, window: values.length })
    if (!model.ok) return null
    const open = model.points[0]
    const close = model.points[model.points.length - 1]
    const points = ind.change === 'points' || ind.unit === '%'
    const move = points ? close.value - open.value : model.windowPct
    const l = ind.short ?? shortLabel(ind.label)
    if (!l || l.length > 24 || !Number.isFinite(move)) return null
    // The line, thinned to twenty points on a 0–99 scale, first and last kept.
    const span = model.hi - model.lo
    const n = Math.min(20, model.points.length)
    const s = n > 2 && span > 0
      ? Array.from({ length: n }, (_, i) => {
          const p = model.points[Math.round((i * (model.points.length - 1)) / (n - 1))]
          return Math.round(((p.value - model.lo) / span) * 99)
        })
      : null
    return { l, m: Math.round(move * 100) / 100, ...(ind.reading ? { t: ind.reading } : {}), ...(points ? { u: 'pts', p: model.places } : {}), ...(s ? { s } : {}) }
  }
  let figures = 0
  for (const p of mapPoints) {
    const a = bySlug.get(p.slug)
    const f = a && storyFigure(a)
    if (f) {
      Object.assign(p, { f })
      figures++
    }
  }
  writeFileSync(join(DIST_DIR, 'api', 'map.json'),
    JSON.stringify({ generated, window: mapWindow, points: mapPoints }))
  console.log(`  Built: api/map.json (${mapPoints.length} points, ${figures} with a figure, ${BUILD_WINDOW_DAYS}d)`)
}

// Lead sentences, keyed by slug. Lazily fetched by the map island so a beacon
// sheet has real text the moment it opens, without a per-beacon round trip.
const mapLeads = {}
for (const a of sorted) {
  if (a.meta.lat == null || a.meta.lng == null) continue
  const lead = openingText(a, 2)
  if (lead) mapLeads[a.slug] = lead
}
writeFileSync(join(DIST_DIR, 'api', 'map-leads.json'),
  JSON.stringify({ generated, leads: mapLeads }))
console.log(`  Built: api/map-leads.json (${Object.keys(mapLeads).length} leads)`)

// Basemap sources for MapLibre — the 1:10m coastline as tiles, and the names,
// water and places as GeoJSON. All served from our own origin so the CSP stays
// `default-src 'none'`.
console.log(
  `  Built: basemap/ (${await writeBasemap({ root: ROOT, version: BASEMAP_V, outDir: join(DIST_DIR, 'basemap'), cacheDir: join(ROOT, '.cache', 'basemap') })})`,
)

// When an article last changed, for the feed and the sitemap. Through `eventTime`
// because `toISOString` throws on a bad date, and one bad date there is every
// later build failing.
const lastChanged = (a) => new Date(a.correctedAt || eventTime(a)).toISOString()

// Atom feed for RSS readers
const feedArticles = sorted.filter(a => a.addedAt >= cutoff).slice(0, 30)
const atomEntries = feedArticles.map(a => `  <entry>
    <title>${escXml(a.meta.title || 'Untitled')}</title>
    <link href="https://zuhd.news/a/${a.slug}" rel="alternate"/>
    <id>tag:zuhd.news,${a.meta.date?.slice(0, 10) || '2026'}:${a.slug}</id>
    <updated>${lastChanged(a)}</updated>
    <category term="${escXml(a.meta.category || 'politics')}"/>
    <summary>${escXml(a.body.trim().replace(/\[([^\]]+)\]\([^)]*\)/g, '$1'))}</summary>${a.sources[0] ? `\n    <source><title>${escXml(a.sources[0].name)}</title></source>` : ''}
  </entry>`).join('\n')

const atomFeed = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>zuhd.news</title>
  <subtitle>Global news, no noise.</subtitle>
  <link href="https://zuhd.news/" rel="alternate"/>
  <link href="https://zuhd.news/feed.xml" rel="self"/>
  <id>tag:zuhd.news,2025:feed</id>
  <updated>${generated}</updated>
  <icon>https://zuhd.news/favicon.svg</icon>
  <author><name>zuhd.news</name></author>
${atomEntries}
</feed>
`
writeFileSync(join(DIST_DIR, 'feed.xml'), atomFeed)
console.log(`  Built: feed.xml (${feedArticles.length} entries)`)

writeFileSync(join(DIST_DIR, 'api', 'meta.json'), JSON.stringify({
  generated,
  total: apiArticles.length,
  categories: Object.fromEntries(CATEGORY_ORDER.filter(c => c in apiCategories).map(c => [c, apiCategories[c].length])),
  briefing: briefingInfo
}))
console.log('  Built: api/meta.json')

// Homepage and static pages
const homepage = homepageTemplate
  .replace('{{storyRail}}', () => printedFeed(mapPoints, (cat) => CATEGORY_COLOUR[cat] ?? FALLBACK_CATEGORY_COLOUR))
  .replace('{{archiveSince}}', () => dayWords(archive.stories[0]?.day ?? new Date().toISOString().slice(0, 10)))
  .replace(/{{audioBriefing}}/g, () => audioBriefingHtml)
  .replace(/{{mapFeeds}}/g, () => mapFeeds.join(' '))
writePage(join(DIST_DIR, 'index.html'), homepage)
// Cloudflare Web Analytics counts paths, without query strings. These dedicated
// Search landings share the homepage and its canonical. Keep them out of search.
for (const market of ['ng', 'pk', 'ke', 'in', 'xx']) {
  writePage(join(DIST_DIR, `world-news-map-${market}.html`),
    homepage.replace('<head>', '<head>\n  <meta name="robots" content="noindex">'))
}
console.log(`  Built: index.html (${articles.length} articles)`)


// Islands: compile public/islands/*.ts via esbuild into dist/islands/*.js.
// Each island is an ESM entry that island-loader.js lazy-loads on first
// activation of its affordance (a [data-island] click or a
// [data-island-auto] element on the page).
const islandsResult = await buildIslands()
if (islandsResult.count > 0) {
  console.log(`  Built: islands/ (${islandsResult.count} entries)`)
}

// Per-article OG images at /api/og/{slug}.png — typography + monochrome
// orthographic map inset. Generated at build time; Cloudflare Pages serves
// the static PNGs from the edge with standard cache headers. OG scrapers
// (WhatsApp, X, iMessage, Facebook) dereference og:image URLs emitted by
// article pages and render rich previews with the article's map view.
//
// OG rendering dominates the build (~160 s for 852 articles). We cache
// each PNG outside dist/ keyed by a content hash of the render inputs,
// so cold builds stay expensive but warm rebuilds (the typical dev loop)
// are a pure file copy. SKIP_OG=1 bypasses generation entirely — used by
// `npm run dev` since local previews don't need share cards.
mkdirSync(join(DIST_DIR, 'api', 'og'), { recursive: true })
if (process.env.SKIP_OG === '1') {
  console.log('  Skipped: api/og/ (SKIP_OG=1)')
} else {
  const OG_CACHE_DIR = join(ROOT, '.cache', 'og')
  mkdirSync(OG_CACHE_DIR, { recursive: true })
  const ogStart = Date.now()
  let cached = 0
  let rendered = 0
  for (const article of sorted) {
    const inputs = {
      v: CARD_VERSION.og,
      title: article.title,
      category: article.meta.category || null,
      date: article.meta.date,
      location: article.meta.location || null,
      lat: article.meta.lat != null ? Number(article.meta.lat) : null,
      lng: article.meta.lng != null ? Number(article.meta.lng) : null,
    }
    const key = createHash('sha1').update(JSON.stringify(inputs)).digest('hex')
    const cachePath = join(OG_CACHE_DIR, `${key}.png`)
    const dstPath = join(DIST_DIR, 'api', 'og', `${article.slug}.png`)
    let png
    if (existsSync(cachePath)) {
      png = readFileSync(cachePath)
      cached++
    } else {
      png = buildOgPng(inputs, 'light')
      writeFileSync(cachePath, png)
      rendered++
    }
    writeFileSync(dstPath, png)
  }
  console.log(
    `  Built: api/og/ (${sorted.length} OG images · ${cached} cached + ${rendered} rendered in ${((Date.now() - ogStart) / 1000).toFixed(1)}s)`,
  )
  // A card is read again only for an article still in the window, so twice the
  // window is a file nothing will ask for (`lib/prune-cache.js`).
  const ogPruned = pruneOlderThan(OG_CACHE_DIR, 2 * BUILD_WINDOW_DAYS * 86_400_000)
  if (ogPruned.removed > 0) console.log(`  Pruned: .cache/og (${ogPruned.removed} cards past ${2 * BUILD_WINDOW_DAYS}d, ${ogPruned.kept} kept)`)
}

// Instagram share cards at /api/ig/{slug}.jpg (+ .story.jpg) — the "headline
// over a delicate globe" card the auto-poster publishes. One story a cycle is
// posted, and it is chosen before this build (`lib/push-choice.js`), so its card
// is the one drawn: drawing the whole cycle's took 40 s of every run. A build
// with no cycle to read falls back to the most
// recent IG_RECENT. Same content-hash disk cache as OG. Instagram's publish API
// needs a public JPEG URL, hence .jpg alongside the PNG OG cards. SKIP_OG
// bypasses both.
mkdirSync(join(DIST_DIR, 'api', 'ig'), { recursive: true })
if (process.env.SKIP_OG === '1') {
  console.log('  Skipped: api/ig/ (SKIP_OG=1)')
} else {
  const IG_CACHE_DIR = join(ROOT, '.cache', 'ig')
  const IG_RECENT = 20 // dev/manual fallback window
  const IG_CACHE_DAYS = 3 // how long a rendered card is kept; see the prune below
  // What the card is drawn from is `igCardInputs`, in lib/ig-image.js beside
  // the card it feeds. It used to be spelled here and again in each of the two
  // posters, and the three had parted twice: over whether the dek is cut on an
  // ellipsis, and over whether the headline's quotes are curled.
  mkdirSync(IG_CACHE_DIR, { recursive: true })
  let igArticles = sorted.slice(0, IG_RECENT)
  try {
    const posted = readPushChoice().choice.selected.map((a) => a.slug)
    igArticles = sorted.filter((a) => posted.includes(a.slug))
  } catch {
    /* no cycle file: the recent window stands */
  }
  const igStart = Date.now()
  let igCached = 0
  let igRendered = 0
  for (const article of igArticles) {
    // `v` first and the inputs in their own order: the cache key is a hash of
    // this object as it is written out.
    const inputs = { v: CARD_VERSION.ig, ...igCardInputs(article.meta, article.body) }
    /** @type {[string, { width: number, height: number }][]} */
    const igSizes = [
      ['jpg', IG_FEED],
      ['story.jpg', IG_STORY],
    ]
    for (const [suffix, size] of igSizes) {
      const key = createHash('sha1').update(JSON.stringify({ ...inputs, size: suffix })).digest('hex')
      const cachePath = join(IG_CACHE_DIR, `${key}.jpg`)
      const dstPath = join(DIST_DIR, 'api', 'ig', `${article.slug}.${suffix}`)
      let jpg
      if (existsSync(cachePath)) {
        jpg = readFileSync(cachePath)
        igCached++
      } else {
        jpg = buildIgJpeg(inputs, size)
        writeFileSync(cachePath, jpg)
        igRendered++
      }
      writeFileSync(dstPath, jpg)
    }
  }
  console.log(
    `  Built: api/ig/ (${igArticles.length} IG cards × 2 · ${igCached} cached + ${igRendered} rendered in ${((Date.now() - igStart) / 1000).toFixed(1)}s)`,
  )
  // Only this cycle's story gets a card, so one from an earlier cycle is
  // never read again. Three days covers a rebuild of the day's cycles.
  const igPruned = pruneOlderThan(IG_CACHE_DIR, IG_CACHE_DAYS * 86_400_000)
  if (igPruned.removed > 0) console.log(`  Pruned: .cache/ig (${igPruned.removed} cards past ${IG_CACHE_DAYS}d, ${igPruned.kept} kept)`)
}

// Per-category pages at /c/{category}.html — chronological list of
// every article in the category within the build window. Each category
// page is a simple archetype: header + headline list, no reader chrome.
const categoryPageTemplate = loadTemplate('category.html')

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1)
mkdirSync(join(DIST_DIR, 'c'), { recursive: true })
const byCategory = {}
for (const a of sorted) {
  const cat = a.meta.category || 'politics'
  // biome-ignore lint/suspicious/noAssignInExpressions: the (x ??= []) group-by idiom, in statement position. The rule is here for `if (a = b)`.
  ;(byCategory[cat] ??= []).push(a)
}
for (const cat of CATEGORY_ORDER) {
  const items = (byCategory[cat] || [])
    .slice()
    .sort((a, b) => (b.meta.date || '').localeCompare(a.meta.date || ''))
  if (items.length === 0) continue
  const html = categoryPageTemplate
    .replaceAll('{{shareRow}}', () => shareRowHtml(`/c/${cat}`, `${capitalize(cat)} — zuhd.news`))
    .replaceAll('{{cat}}', () => cat)
    .replace('{{categoryHue}}', () => CATEGORY_COLOUR[cat])
    .replaceAll('{{catCap}}', () => capitalize(cat))
    .replaceAll('{{count}}', () => String(items.length))
    .replaceAll('{{days}}', () => String(BUILD_WINDOW_DAYS))
    .replaceAll('{{description}}', () => escHtml(`${items.length} ${cat} articles on zuhd.news. Minimalist global news, typography-first.`))
    .replaceAll('{{rows}}', () => storyDays(items))
  writePage(join(DIST_DIR, 'c', `${cat}.html`), html)

  // The desk's own share card. Four files, no disk cache — the render is a
  // rectangle and two lines of type, and the story count on it changes every
  // cycle anyway, so a cache keyed on the inputs would miss every time.
  if (process.env.SKIP_OG !== '1') {
    mkdirSync(join(DIST_DIR, 'api', 'og', 'c'), { recursive: true })
    writeFileSync(
      join(DIST_DIR, 'api', 'og', 'c', `${cat}.png`),
      buildCategoryOgPng({ category: cat, count: items.length, days: BUILD_WINDOW_DAYS }, 'light'),
    )
  }
}
console.log(`  Built: c/ (${CATEGORY_ORDER.filter(c => (byCategory[c]||[]).length > 0).length} category pages)`)

/**
 * The card for the site itself, overwriting the one copied out of `public/`.
 *
 * `/og-image.png` is what a bare `zuhd.news` link renders as, and what every
 * static page, `/e/{id}` and `/get` still point at. It was a hand-made PNG last
 * touched in April — a grey capital Z, a mark this site replaced everywhere
 * else, on a dark field no other generated card uses. So the front door had the
 * exact problem the note at the head of `og-image.js`'s second section was
 * written about, and was the one page that section never reached.
 *
 * Generated rather than checked in, so it cannot drift from the card family
 * again, and unconditional — `SKIP_OG` guards the 718 per-article renders
 * because they are the expensive part of a cycle; this is one rectangle, one
 * globe and three lines of type.
 *
 * The meta tags point at `?v=2`. Scrapers cache a card by URL and this URL is
 * permanent, so without the token X, Facebook and WhatsApp would go on serving
 * the Z they scraped months ago. Bump it when the card's design changes; do not
 * make it a build stamp, or every deploy invalidates every cached card for no
 * reason.
 */
writeFileSync(join(DIST_DIR, 'og-image.png'), buildSiteOgPng('light'))
console.log('  Built: og-image.png (site share card)')

// Per-entity pages at /e/{id}.html — stock/commodity/index/chokepoint.
// Renders a monochrome inline SVG sparkline + the articles that
// reference the entity via frontmatter entities[].indicatorId.
const entityResult = await buildEntityPages({
  sorted,
  distDir: DIST_DIR,
  template: entityTemplate,
  shareRowHtml,
  dispatch,
  extraIndicators,
})
console.log(`  Built: e/ (${entityResult.count} entity pages)`)

// Per-article static pages at /a/{slug}.html — replaces the legacy
// functions/a/[slug].js runtime redirect with real, crawlable, share-ready
// HTML. Uses `sorted` so prev/next navigation follows reverse-chronological
// order (newest → oldest), matching the homepage list semantics.

// Built after the entity pages: an article prints its story's series from the
// `/api/entity/{id}.json` those write, the file the map's card reads. And only
// a story `map.json` holds gets a way to the map: `/s/{slug}` sends any other
// back here (`openSharedStory`).
mkdirSync(join(DIST_DIR, 'a'), { recursive: true })
const onMapSlugs = new Set(mapPoints.map((p) => p.slug))
for (let i = 0; i < sorted.length; i++) {
  const article = sorted[i]
  const prev = sorted[i + 1] ?? null
  const next = sorted[i - 1] ?? null
  const thread = threadLookup.get(article.slug) || null
  const html = buildArticlePage(article, prev, next, thread, articleTemplate, indicatorMap, {
    locator: locatorHtml({
      lat: article.meta.lat,
      lng: article.meta.lng,
      place: displayLocation(article.meta.location || ''),
    }),
    chart: storyChartHtml(storyChartId(article.meta, indicatorMap, canonicalIndicatorId), DIST_DIR),
    onMap: onMapSlugs.has(article.slug),
    thread: storyThreadHtml(archive, article.slug),
    about: aboutRowHtml(archive, article.slug),
  })
  writePage(join(DIST_DIR, 'a', `${article.slug}.html`), html)
}
console.log(`  Built: a/ (${sorted.length} article pages)`)

// Per-country pages at /country/{ISO2}.html — country profile (flag,
// capital, 26 metrics × percentile strip × source attribution) + recent
// coverage for articles datelined in the country. Reads COUNTRY_DATA,
// COUNTRY_AUGMENTED, and country-ranking.ts directly from /shared/.
const countryResult = await buildCountryPages({
  metricName,
  sorted,
  distDir: DIST_DIR,
  template: countryTemplate,
  hazards: hazardSources,
  shareRowHtml,
  archive,
  skipOg: process.env.SKIP_OG === '1',
})
console.log(
  `  Built: country/ (${countryResult.count} pages · ${countryResult.ogCached} cached + ${countryResult.ogRendered} rendered share cards)`,
)

// What each country's page says the hazard sources count in it, for the map's
// country card: the IPC's caseload, UCDP's latest week, the live GDACS alerts.
// Its own file and not a key of `/api/country/*`, which is cached for a day
// while an alert is fifteen minutes old (`public/_headers`).
writeFileSync(join(DIST_DIR, 'api', 'country-hazards.json'), JSON.stringify({ countries: countryResult.hazards }))
console.log(`  Built: api/country-hazards.json (${Object.keys(countryResult.hazards).length} countries)`)

// The same 27 metrics arranged the other way round — one file per metric,
// every country in it — so the map can tint the whole world by one dimension.
// Country pages answer "what is this country like"; these answer "where does
// this country sit", which is the question a map is for.
const metricResult = await buildCountryMetrics({ distDir: DIST_DIR, drawn: await drawnCountryCodes(ROOT) })
console.log(`  Built: api/metric/ (${metricResult.count} metrics)`)

// The archive's own pages: a subject, a day, and the two that lead to them. An
// edition with nothing published yet has none of them.
if (archive.stories.length) {
  const archivePagesStart = Date.now()
  writeFileSync(join(DIST_DIR, 'world.svg'), worldSvg())
  const subjectResult = buildSubjectPages({ archive, page: archivePage, distDir: DIST_DIR })
  const dayResult = buildDayPages({ archive, page: archivePage, distDir: DIST_DIR, categoryColour: CATEGORY_COLOUR })
  const { codeFromTopojsonName } = await loadShared('countries/iso.ts')
  buildExplorePage({
    archive,
    page: archivePage,
    distDir: DIST_DIR,
    now: Date.now(),
    codeOf: codeFromTopojsonName,
    countryPages: ROUTABLE_COUNTRIES,
    promises: readJson(pathOf('promises'))?.promises ?? [],
  })
  buildSubjectIndex({ archive, page: archivePage, distDir: DIST_DIR })
  console.log(
    `  Built: t/ (${subjectResult.count} subjects), day/ (${dayResult.count} days), explore, subjects (${((Date.now() - archivePagesStart) / 1000).toFixed(1)}s)`,
  )
}

// sitemap.xml covers homepage, static pages, and all article pages.
// Cloudflare Pages serves /a/{slug}.html at /a/{slug} (extensionless).
const staticPages = ['about', 'contact', 'privacy', 'mcp']
// The pages the new front page brings, while it has the site (edition/RUNBOOK.md). Its stories and countries are below.
const editionPages = editionSwitch(ROOT) === 'live'
  ? ['politics', 'economy', 'science', 'tech', 'latest', 'ai', 'world', 'atlas', 'data', 'markets', 'ahead', 'charts', 'country', 'record', 'method', 'standards', 'corrections']
  : []
const STATIC_DESCRIPTIONS = {
  about: 'What zuhd.news is, and how an editorial pipeline writes global hard news without the noise.',
  contact: 'How to reach zuhd.news.',
  privacy: 'What zuhd.news and its app collect: no cookies on the site and only cookieless visit counts; in the app, usage statistics, crash reports, a push token if you turn on notifications, and ad measurement on Android unless you turn it off.',
  mcp: 'Connect an AI assistant to zuhd.news through its MCP server.',
}
// A `lastmod` is a story's own date, on the lists the newest of theirs, and
// left out where the build does not know when a page changed. The build's
// clock stood on every one of those, the privacy page among them, in five
// sitemaps a day, and Google stops reading a site's dates once they are wrong.
const listChanged = (list) => list.length > 0 ? `<lastmod>${list.map(lastChanged).toSorted().at(-1)}</lastmod>` : ''
const sitemapEntries = [
  `  <url><loc>https://zuhd.news/</loc>${listChanged(sorted)}<changefreq>hourly</changefreq><priority>1.0</priority></url>`,
  ...staticPages.map(p => `  <url><loc>https://zuhd.news/${p}</loc><changefreq>monthly</changefreq><priority>0.3</priority></url>`),
  ...editionPages.map(p => `  <url><loc>https://zuhd.news/${p}</loc><priority>0.6</priority></url>`),
  ...sorted.map(a => `  <url><loc>https://zuhd.news/a/${a.slug}</loc><lastmod>${lastChanged(a)}</lastmod><priority>0.8</priority></url>`),
  ...(countryResult.codes || []).map(cc => `  <url><loc>https://zuhd.news/country/${cc}</loc><changefreq>weekly</changefreq><priority>0.5</priority></url>`),
  ...CATEGORY_ORDER.filter(c => (byCategory[c]||[]).length > 0).map(c => `  <url><loc>https://zuhd.news/c/${c}</loc>${listChanged(byCategory[c])}<changefreq>hourly</changefreq><priority>0.7</priority></url>`),
  ...['explore', 'subjects'].map(p => `  <url><loc>https://zuhd.news/${p}</loc>${listChanged(sorted)}<changefreq>daily</changefreq><priority>0.7</priority></url>`),
  // Their own dates: a day is as old as itself, a subject as its last story.
  ...[...archive.subjects.values()].map(s => `  <url><loc>https://zuhd.news${s.href}</loc><lastmod>${s.stories.at(-1)?.day}</lastmod><priority>0.6</priority></url>`),
  ...[...archive.days.keys()].map(day => `  <url><loc>https://zuhd.news/day/${day}</loc><lastmod>${day}</lastmod><priority>0.4</priority></url>`),
  ...(entityResult.ids || []).map(id => `  <url><loc>https://zuhd.news/e/${id}</loc><changefreq>daily</changefreq><priority>0.5</priority></url>`),
]
writeFileSync(join(DIST_DIR, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${sitemapEntries.join('\n')}
</urlset>
`)
console.log(`  Built: sitemap.xml (${sitemapEntries.length} URLs)`)

// Google News sitemap — a separate feed that lists ONLY articles published in
// the last 48 hours, per the Google News sitemap spec (older items are dropped
// automatically). Each <url> carries a <news:news> block with publication name
// + language, the ISO 8601 publication date, and the headline. Publication date
// reuses the same field the NewsArticle JSON-LD emits (meta.date, falling back
// to the file mtime). Empty is valid: when no article is fresh enough the feed
// renders an empty <urlset>.
const NEWS_SITEMAP_WINDOW_MS = 48 * 60 * 60 * 1000
const newsCutoff = Date.now() - NEWS_SITEMAP_WINDOW_MS
const newsArticles = sorted.filter((a) => {
  const pubMs = a.meta.date ? new Date(a.meta.date).getTime() : a.addedAt
  return Number.isFinite(pubMs) && pubMs >= newsCutoff
})
const newsEntries = newsArticles.map((a) => {
  const pubDate = new Date(eventTime(a)).toISOString()
  return `  <url>
    <loc>https://zuhd.news/a/${a.slug}</loc>
    <news:news>
      <news:publication>
        <news:name>zuhd.news</news:name>
        <news:language>en</news:language>
      </news:publication>
      <news:publication_date>${pubDate}</news:publication_date>
      <news:title>${escXml(a.title)}</news:title>
    </news:news>
  </url>`
})
writeFileSync(join(DIST_DIR, 'news-sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
${newsEntries.join('\n')}
</urlset>
`)
console.log(`  Built: news-sitemap.xml (${newsEntries.length} articles, last 48h)`)

for (const page of staticPages) {
  const pagePath = join(ROOT, 'content', `${page}.md`)
  if (!existsSync(pagePath)) continue
  const body = readFileSync(pagePath, 'utf-8')
  // These used to be clones of the homepage with the reader pane filled in.
  // With the homepage now a full-bleed map they get their own plain template.
  const contentHtml = markdownToHtml(body)
  writePage(join(DIST_DIR, `${page}.html`), staticPageTemplate
    .replace(/{{pageName}}/g, () => page)
    .replace(/{{description}}/g, () => STATIC_DESCRIPTIONS[page])
    .replace('{{content}}', () => contentHtml)
    // The link to the page you are already reading is marked current and loses
    // its overlay trigger — opening a sheet of the page behind it is a no-op
    // the reader has to undo.
    .replace(
      `href="/${page}" data-island="doc-sheet" data-doc="${page}"`,
      `href="/${page}" aria-current="page"`,
    )
  )

  // The same prose, reachable without a page load, so the map can show these
  // over itself instead of navigating away from it. The standalone page above
  // stays the canonical URL — it is what a shared link, a crawler and a
  // JS-less browser get, and what the overlay's own address bar points at.
  mkdirSync(join(DIST_DIR, 'api', 'doc'), { recursive: true })
  writeFileSync(
    join(DIST_DIR, 'api', 'doc', `${page}.json`),
    JSON.stringify({ page, title: page, html: contentHtml }),
  )
  console.log(`  Built: ${page}.html`)
}

// After the last file: a build that died half-way leaves the ledger describing
// the last build that finished, which is the one that was deployed.
apiStamps.save()

console.log('Done.')
