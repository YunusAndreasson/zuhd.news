// The Swedish payload: what a translation has to satisfy, and what the feed
// item looks like once it does.
//
// Split out from `translate-swedish.js` because these are the parts worth
// testing and none of them touch the model, the filesystem or the clock. The
// stage script owns the IO; this file owns the rules.
//
// The rules exist because the Swedish text is rendered on islam.se by a client
// script that does no parsing and no repair. Anything malformed that reaches
// the payload is malformed on the page, so it is cheaper to drop an article
// here than to defend against it there.

import { regionFromCoords } from './regions.js'
import { sha1Hex } from './hash.js'

/** Inline country markup: `[Label](country:XX)`. ~52% of articles carry it. */
const COUNTRY_LINK = /\[([^\]]*)\]\(country:([A-Za-z]{2})\)/g

/** Feed window. The UI shows 24h; the extra day is what keeps a link shared
 *  yesterday evening still resolvable this morning instead of 404-ing into a
 *  fallback. */
export const SV_WINDOW_MS = 48 * 60 * 60 * 1000

/** zuhd's four categories, in Swedish. Values are the API's, not display
 *  strings — islam.se capitalises them for its own surface. */
export const KATEGORI = {
  politics: 'politik',
  economy: 'ekonomi',
  science: 'vetenskap',
  tech: 'teknik',
}

/** The `country:XX` codes in a string, in order, upper-cased.
 *  Order matters: a translation that keeps the right codes but attaches them to
 *  the wrong labels has silently relabelled a country. */
export const countryTargets = (text) =>
  [...String(text).matchAll(COUNTRY_LINK)].map((m) => m[2].toUpperCase())

/** What forces a re-translation: the English the reader would see change.
 *  Hashing title+body means a re-run costs nothing and a corrected article is
 *  picked up on the next cycle without a flag. */
export const articleFingerprint = (title, body) =>
  sha1Hex(`${title}\n\n${body}`)

/**
 * Is there anything to translate? Only when the article is new or its English has
 * changed. How the cached one was made (`recipe`) is not asked: a sharper prompt
 * is for the notices that come after it, and one that is published stands.
 *
 * @param {{ fingerprint?: string, recipe?: string } | undefined} hit the cached translation
 * @param {string} fingerprint of the English as it is now
 */
export const needsTranslation = (hit, fingerprint) => hit?.fingerprint !== fingerprint

/**
 * Does this translation survive contact with the renderer?
 *
 * Returns `null` when it does, and a short reason when it does not. A reason
 * rather than a boolean because the stage logs it per slug — a run that drops
 * six articles with no reason is a run nobody can act on.
 *
 * @param {{ blocks: string[] }} en
 * @param {{ titel?: unknown, plats?: unknown, stycken?: unknown }} sv
 */
export function translationFault(en, sv) {
  const str = (v) => typeof v === 'string' && v.trim().length > 0

  if (!sv || typeof sv !== 'object') return 'no object'
  if (!str(sv.titel)) return 'missing titel'
  if (!str(sv.plats)) return 'missing plats'
  if (!Array.isArray(sv.stycken)) return 'stycken not an array'

  // 1. Block count is preserved exactly. Merging two paragraphs is the most
  //    common way a translation comes back subtly wrong, and it is invisible
  //    downstream — the article just reads as though a beat is missing.
  if (sv.stycken.length !== en.blocks.length) {
    return `block count ${sv.stycken.length} != ${en.blocks.length}`
  }
  if (!sv.stycken.every(str)) return 'empty block'

  // 2. The dateline. islam.se strips it by exact-matching `plats` against the
  //    head of block 1, exactly as zuhd's own readers strip the English one.
  if (!sv.stycken[0].startsWith(`${sv.plats} — `)) {
    return `block 1 does not open with "${sv.plats} — "`
  }

  // 3. Country markup survives, labels translated, targets untouched. Compared
  //    as an ordered list: same codes in the same places, or the labels have
  //    been shuffled onto the wrong countries.
  const enCodes = countryTargets(en.blocks.join('\n\n'))
  const svCodes = countryTargets(sv.stycken.join('\n\n'))
  if (enCodes.join(',') !== svCodes.join(',')) {
    return `country markup ${svCodes.join(',') || '(none)'} != ${enCodes.join(',') || '(none)'}`
  }

  return null
}

/**
 * The register gate: does this read as Swedish, or as translated English?
 *
 * `translationFault` above asks whether the payload *renders*. This asks
 * whether it is *idiomatic*, and the two are answered separately because the
 * responses differ. A structural fault is malformed and gets dropped; a
 * register fault still renders perfectly, so dropping it would punch a hole in
 * islam.se's feed over a word choice. The stage retries once and publishes what
 * it has, logging the reason either way.
 *
 * Every trap here was produced by a real run of this stage against a real
 * article — none is hypothetical. Most are source-aware (`en`) because the
 * Swedish word alone is innocent: `strök` is ordinary Swedish, and only wrong
 * when the English said `scrapped`; `biljon` is the correct rendering of
 * `trillion` and a factor-of-1000 error against `billion`. Checking the pair
 * is what keeps this from firing on prose that was already right.
 *
 * This is a denylist and denylists do not scale — hard news mints new
 * specialist vocabulary daily, and the register rules in `sv-prompt.md` remain
 * the primary defence. What this catches is the *recurrence*: once a trap has
 * shipped to readers, it should never ship twice.
 *
 * Both parameters are typed loosely on purpose: this runs on the retry path as
 * well, where it is handed whatever came back before `translationFault` has had
 * a say, so it must tolerate the shapes that one exists to reject.
 *
 * @param {{ blocks?: unknown } | null | undefined} en
 * @param {{ titel?: unknown, stycken?: unknown } | null | undefined} sv
 * @returns {string | null} reason when the Swedish trips a known trap
 */
export function registerFault(en, sv) {
  if (!sv || typeof sv.titel !== 'string' || !Array.isArray(sv.stycken)) return null
  const svText = `${sv.titel}\n${sv.stycken.join('\n')}`
  const enText = (Array.isArray(en?.blocks) ? en.blocks : []).join('\n')

  for (const trap of REGISTER_TRAPS) {
    if (!trap.sv.test(svText)) continue
    if (trap.en && !trap.en.test(enText)) continue
    if (trap.enNot?.test(enText)) continue
    return trap.why
  }
  return formFault(sv.titel, sv.stycken)
}

/** The prompt asks for at most 65 characters; the gate leaves a little room. */
const TITLE_MAX = 72

/**
 * The house's form, as far as it can be counted: what sv-prompt.md states under
 * »Rubriken« and »Skrivregler« and a regex can see without judging.
 *
 * @param {string} titel
 * @param {unknown[]} stycken
 * @returns {string | null}
 */
function formFault(titel, stycken) {
  const title = titel.trim()
  if (title.length > TITLE_MAX) return `rubriken är ${title.length} tecken (högst ${TITLE_MAX})`
  if (/[^.]\.$/.test(title)) return 'rubriken slutar med punkt'
  const texts = [title, ...stycken.map(String)]
  // The dateline is not the sentence: »Seoul — 48 miljoner …« opens with a figure.
  if (texts.some((t) => /^\d/.test(t.replace(/^[^—]{1,60} — /, '')))) return 'mening som börjar med siffror'
  const all = texts.join('\n')
  if (/["“”]/.test(all)) return 'raka eller engelska citattecken (ska vara »…«)'
  if (/\d\s?%/.test(all)) return '»%« i löpande text (ska vara »procent«)'
  if (/\d (?:fot|engelska mil|pund per|gallon|tunnland|grader Fahrenheit)\b/i.test(all)) return 'brittiska mått som inte räknats om'
  return null
}

/** @type {{ sv: RegExp, why: string, en?: RegExp, enNot?: RegExp }[]} */
const REGISTER_TRAPS = [
  {
    sv: /\bkrediterade\b/i,
    en: /\bcredit(?:ed|s)\b/i,
    why: '"credited" → »krediterade« (bokföringsterm; avses »tillskrev«)',
  },
  {
    // Swedish biljon is 10¹², so this is a factor of a thousand — but only when
    // the English actually said billion. Against `trillion` it is correct.
    sv: /\bbiljon(?:er|en|erna)?\b/i,
    en: /\bbillions?\b/i,
    enNot: /\btrillions?\b/i,
    why: '"billion" → »biljon« (faktor 1000 fel; avses »miljard«)',
  },
  {
    sv: /\bströk\b/i,
    en: /\b(?:scrapp|cancell?)/i,
    why: '"scrapped/cancelled" → »strök« (avses »ställde in«)',
  },
  { sv: /\bvakthund(?:en|ar|arna)?\b/i, why: '"watchdog" → »vakthund« (avses »tillsynsorgan«)' },
  { sv: /\bomprisar?\b/i, why: '»omprisar« är inte svenska (avses »omvärderar«/»prissätter om«)' },
  {
    sv: /\bstabil[at]?\s+mynt\b/i,
    why: '"stablecoin" → »stabilt mynt« (behåll »stablecoin«)',
  },
  { sv: /\bspekulativ\s+klass\b/i, why: '"speculative grade" → »spekulativ klass« (avses kreditvärdighet)' },
  { sv: /\bbrunnhuvud/i, why: '»brunnhuvud« saknar foge-s (»brunnshuvud«)' },
  {
    sv: /\bdeal(?:en|s|er|erna)?\b/i,
    en: /\bdeals?\b/i,
    why: '"deal" behållet på engelska (avses »avtal«/»uppgörelse«)',
  },
]

/**
 * A batch's translations after its one retry: for each article, the better
 * of its two draws. Sound and idiomatic beats sound with a register trap,
 * which beats one the renderer would break on, which beats none; a tie keeps
 * the first.
 *
 * The retry used to replace the whole batch when it had fewer register
 * faults than the first draw. Six articles come back from one call, and the
 * count says nothing of which: a retry that returns four of the six wins on
 * having fewer faults, and the two sound translations it did not return are
 * thrown away with the faulty one, to be translated again a cycle later. A
 * retry that mends one article and merges two blocks of another was a trade,
 * too. One retry in the 41 cycles to 2026-10-09, so this is the rule being
 * right rather than a loss counted.
 *
 * @template {{ slug: string, blocks: string[] }} A
 * @param {A[]} batch
 * @param {Map<string, any>} first what the first call returned, by slug
 * @param {Map<string, any>} again what the retry returned
 * @returns {Map<string, any>}
 */
export function mergeRetry(batch, first, again) {
  /** @param {A} article @param {any} sv */
  const rank = (article, sv) => (!sv ? 3 : translationFault(article, sv) ? 2 : registerFault(article, sv) ? 1 : 0)
  const out = new Map()
  for (const article of batch) {
    const one = first.get(article.slug)
    const two = again.get(article.slug)
    const best = rank(article, two) < rank(article, one) ? two : one
    if (best) out.set(article.slug, best)
  }
  return out
}

/**
 * One item of `/api/sv/feed.json`.
 *
 * Swedish keys throughout, because the only consumer is a Swedish site and a
 * payload that mixes `title` with `stycken` invites exactly the mistake of
 * rendering the English one. The English `location` is deliberately *not*
 * carried: `plats` is the display string and `lat`/`lng` are what the map
 * needs, so there is nothing for an English city name to do here.
 *
 * @param {{ slug: string, meta: Record<string, any>, sources: any[], addedAt: number }} article
 * @param {{ titel: string, plats: string, stycken: string[] }} sv
 * @param {string} kartaUrl  from `shareUrl` in shared/share.ts — spelled once, there
 */
export function svFeedItem(article, sv, kartaUrl) {
  const { slug, meta, sources, addedAt } = article
  const lander = [
    ...new Set(
      (sources || [])
        .map((s) => (typeof s?.country === 'string' ? s.country.toUpperCase() : null))
        .filter(Boolean),
    ),
  ]
  const num = (v) => (v != null && Number.isFinite(Number(v)) ? Number(v) : null)
  const lat = num(meta.lat)
  const lng = num(meta.lng)

  return {
    slug,
    titel: sv.titel,
    plats: sv.plats,
    stycken: sv.stycken,
    kategori: KATEGORI[meta.category] || null,
    datum: meta.date || null,
    addedAt,
    kalla: sources?.[0]?.name || null,
    kallaUrl: sources?.[0]?.url || null,
    lander,
    // Coarse continent bucket, from the one bbox ladder in lib/regions.js.
    // A neutral fact, not a score: islam.se ranks its own front page from
    // this and `lander`, and that editorial judgement belongs on islam.se.
    region: regionFromCoords(lat, lng),
    lat,
    lng,
    kartaUrl,
  }
}

/** When the thing happened, not when we published it — the frontmatter date,
 *  falling back to the file mtime. The same rule the map's timeline uses. */
export const eventTime = (meta, addedAt) => {
  const parsed = meta?.date ? Date.parse(meta.date) : Number.NaN
  return Number.isNaN(parsed) ? addedAt : parsed
}
