// The site's one stylesheet, cut down for each kind of page.

import { writeFileSync } from 'node:fs'

/** A class that is one of `names` (a `|` list), or starts with one and a hyphen. */
const family = (names) => new RegExp(`\\.(?:${names})(?:-[\\w-]*)?(?![\\w-])`)

/**
 * The classes only some pages wear, by what they dress. A rule that needs one
 * matches nothing on the rest, and every page carries its stylesheet inline.
 */
export const FAMILIES = {
  /** The map, less the loading state `entity-strip` borrows from its card. */
  map: /\.(?:map-(?!popup-loading)|maplibregl-)[\w-]+/,
  home: family('briefing|audio-briefing'),
  /** An article, and the country sheet its prose opens. */
  article: family(
    'article-(?:context|entity|entities|locator|framing|ledger|sources|map-link|chart-link|chart-span|chart-source|app-store|about|standalone|kicker|category|title|corrections|corrected|body|page-body)|country-preview|context|framing|ledger',
  ),
  chart: family('chart'),
  /** A country's page. `country-link` is any country named in prose. */
  country: /\.(?:country-(?!link(?![\w-])|preview)|metric-)[\w-]+/,
  entity: family('entity|archive-article-list|t-data-numeral'),
  /** Rows of stories by day: a category's page, a series'. */
  list: family('list-row|category-(?:day|page|article)'),
  /** A subject, a day, `/explore`, the index, and what a country page shares with them. */
  archive: family('calendar|counted|day|explore|facts|fold|history|index|past|pulse|rising|silence|spells?|subject|tellings?|world'),
  doc: family('doc-page|doc-panel|page-title'),
}

/** The families each template's pages wear. */
export const PAGE_FAMILIES = {
  'index.html': ['map', 'home', 'chart'],
  'article.html': ['article', 'chart'],
  'category.html': ['list'],
  'entity.html': ['entity', 'list', 'chart'],
  'country.html': ['archive', 'country', 'chart'],
  'archive.html': ['archive'],
  'static-page.html': ['doc'],
}

/**
 * `css` for the pages made from `template`.
 *
 * @param {string} css
 * @param {keyof typeof PAGE_FAMILIES} template
 */
export const pageCss = (css, template) =>
  Object.keys(FAMILIES)
    .filter((name) => !PAGE_FAMILIES[template].includes(name))
    .reduce((left, name) => dropRulesNeedingClass(left, FAMILIES[name]), css)

/** Index of the `}` closing the `{` at `open`, past strings. */
const closingBrace = (css, open) => {
  let depth = 0
  for (let i = open; i < css.length; i++) {
    const c = css[i]
    if (c === '"' || c === "'") {
      for (i++; css[i] !== c; i++) if (css[i] === '\\') i++
    } else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return i
  }
  return css.length - 1
}

/** A selector list, split at its top-level commas. */
const selectors = (list) => {
  const out = []
  let depth = 0
  let from = 0
  for (let i = 0; i < list.length; i++) {
    if (list[i] === '(') depth++
    else if (list[i] === ')') depth--
    else if (list[i] === ',' && depth === 0) {
      out.push(list.slice(from, i))
      from = i + 1
    }
  }
  return [...out, list.slice(from)]
}

/** `selector` outside its brackets: what is in `:not()` or `:is()` is no requirement. */
const required = (selector) => {
  let out = ''
  let depth = 0
  for (const c of selector) {
    if (c === '(') depth++
    else if (c === ')') depth--
    else if (!depth) out += c
  }
  return out
}

/**
 * `css` without the rules no element can match unless it has a class `pattern`
 * names. `@media` and `@supports` are walked into and
 * dropped when nothing is left.
 *
 * Takes esbuild's minified output: no comments, and every rule a block.
 *
 * @param {string} css
 * @param {RegExp} pattern
 * @returns {string}
 */
export function dropRulesNeedingClass(css, pattern) {
  const needed = (selector) => pattern.test(required(selector))
  let out = ''
  let i = 0
  while (i < css.length) {
    const open = css.indexOf('{', i)
    const semi = css.indexOf(';', i)
    // `@charset`, `@layer a,b;` and the like carry no block.
    if (semi !== -1 && (open === -1 || semi < open)) {
      out += css.slice(i, semi + 1)
      i = semi + 1
      continue
    }
    if (open === -1) {
      out += css.slice(i)
      break
    }
    const prelude = css.slice(i, open)
    const close = closingBrace(css, open)
    const block = css.slice(open + 1, close)
    if (/^@(media|supports|layer|container)\b/.test(prelude)) {
      const inner = dropRulesNeedingClass(block, pattern)
      if (inner) out += `${prelude}{${inner}}`
    } else if (prelude.startsWith('@') || !selectors(prelude).every(needed)) {
      out += css.slice(i, close + 1)
    }
    i = close + 1
  }
  return out
}

// ── Putting a sheet into a page ──────────────────────────────────────
//
// A page is a template with a dozen or two `{{…}}` filled in one after another,
// and each `replace` copies the whole string. With 60-100 KB of CSS already in
// it that copying was a quarter of the build. So a template holds a short token
// where its sheet goes, and `writePage` puts the sheet in last.

/** @type {Map<string, string>} token → sheet */
const sheets = new Map()

/** @param {string} css @returns {string} what stands for it in a template */
export const cssToken = (css) => {
  for (const [token, sheet] of sheets) if (sheet === css) return token
  const token = `/*css:${sheets.size}*/`
  sheets.set(token, css)
  return token
}

/** @param {string} html @returns {string} */
export const withCss = (html) => {
  for (const [token, css] of sheets) {
    const at = html.indexOf(token)
    if (at !== -1) return html.slice(0, at) + css + html.slice(at + token.length)
  }
  // Better no deploy than a page of unstyled text.
  throw new Error('page has no stylesheet token: its template did not come from loadTemplate')
}

/** @param {string} path @param {string} html a page filled in from a template */
export const writePage = (path, html) => writeFileSync(path, withCss(html))
