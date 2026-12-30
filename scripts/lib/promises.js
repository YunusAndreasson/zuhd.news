// What a story said would happen, and by when.
//
// The newsroom printed that Gambians were voting on a third term for their
// president and never printed who won. The result was in the next day's feed,
// and nothing told the selector it was owed: the coverage map lists what has
// been reported, not what was left open. Of 150 dated commitments that fell
// due over 2026-11-20..12-27, about a quarter had no later story here at all.
//
// So each story's dated commitments are kept (`content/.promises.json`,
// `note-promises.js`), and before a selection the ones that have fallen due
// are held against the feed (`due-promises.js`). The selector is told only of
// those the feed appears to answer; the writer, when one is picked, is told
// what was said and on what day.
//
// The model reads; this file checks. A date is the easiest thing for a model
// to get wrong and the whole of what is kept here, so each comes with the
// words it was read from, and a commitment whose words are not in the story,
// or name another day, is dropped (`checkPromise`).
//
// Pure: no clock, no disk, no model call.

import { visibleText } from './article.js'
import { titleWords } from './dedup.js'

const DAY = 86_400_000
const isoDay = (/** @type {number} */ t) => new Date(t).toISOString().slice(0, 10)
const dayOf = (/** @type {string} */ iso) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`)

/** Furthest ahead a commitment is kept: past this a date is an aspiration. */
export const MAX_AHEAD_DAYS = 550
/** How long after its day a commitment is still owed. Past this, the outcome is history rather than news. */
export const OWED_DAYS = 21
/** How far before its day an outcome is looked for: a bid is refused before its deadline, a hearing moved. */
export const EARLY_DAYS = 7
/** A closed or lapsed commitment is kept this long after its day, for the page that lists them, then dropped. */
export const KEEP_DAYS = 60
/** The most the selector is told of in one cycle. */
export const MAX_OFFERED = 6
/** The most feed stories or articles one commitment is held against. */
export const PER_PROMISE = 4
/**
 * The most commitments one call is asked about, the closest matches first. The
 * prompt is an argument to `claude`, and Linux takes none past 128 KB: a feed
 * that shared words with sixty of them was not refused but never sent.
 */
export const MAX_ASKED = 24

/**
 * @typedef {object} Promise_
 * @property {string} id  the story's slug and a number
 * @property {string} slug  the story that said so
 * @property {string} title
 * @property {string} day  when it was said, ISO
 * @property {string} due  ISO
 * @property {'day' | 'month'} precision
 * @property {string} event  as a diary has it: "Nigeria votes for president"
 * @property {string} question  what a reader would ask once the day has passed
 * @property {number} weight  3 when many readers would want the outcome, 2 when some would
 * @property {true} [unsure]  the story hedged it and the diary line does not; kept to be followed up, never printed
 * @property {string} [answered]  the slug of the story that reported the outcome
 */

/** @param {{ slug: string, title: string, body: string }[]} stories */
export function extractPrompt(stories) {
  return `Below are short news stories, each with a number and the day it was published. Find each statement that a specific event is due to happen, or was promised, ordered or threatened, by a date that can be worked out: a ruling, vote, hearing, launch, deadline, departure, delivery, expiry, return.

Leave out: vague futures; forecasts of prices, weather or growth; betting odds; what has already happened; anniversaries; routine publications of statistics; dates more than 18 months off. Many stories have none, and few have more than one.

For each:
- "quote": the words of the story that give the date, copied exactly, 4 to 20 words.
- "due": YYYY-MM-DD, worked out from the publication day ("Monday" is the next Monday). For a month or "year-end", its last day.
- "precision": "day" when the words fix the day, otherwise "month".
- "event": at most 9 words, in the present tense, as a diary entry that reads on its own: "Nigeria votes for president", "US–China tariff truce expires". Name the country or body. Claim nothing the story does not: a possible event is "Senate may vote on…". What happens only if or unless something else does is a deadline or a "may": "Deadline for South Africa's trade talks", not "South Africa loses access".
- "question": what a reader would ask once the day has passed, naming who and what.
- "weight": 3 when many readers would want to know the outcome, 2 when some would, 1 when few would.

Return ONLY JSON: {"items":[{"story":0,"quote":"","due":"","precision":"day","event":"","question":"","weight":2}]}

${stories.map((s, i) => `#${i} [${s.slug.slice(0, 10)}] ${s.title}\n${plain(s.body)}`).join('\n\n')}`
}

const plain = (/** @type {string} */ body) => visibleText(body).replace(/\s+/g, ' ').trim()

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const DATED = new RegExp(`(?:\\b(\\d{1,2}) (${MONTHS.join('|')})\\b|\\b(${MONTHS.join('|')}) (\\d{1,2})\\b(?!\\d))`, 'g')
/** What makes a commitment depend on something, or only possible; and what a diary line says when it has kept that. */
const HEDGED = /\b(?:unless|if|could|may|might|would|provisional(?:ly)?|tentative(?:ly)?|hopes?|wants?|seeks?|proposed|expected|reportedly)\b/
const HEDGED_EVENT = /\b(?:may|might|could|deadline|due|expected|provisional|proposed|planned|hearing|vote[sd]?|hopes?|wants?|seeks?)\b/i
const flat = (/** @type {string} */ s) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim()

/**
 * The commitment as kept, or why it is not. The words must be the story's, and
 * where they name a day of the month or of the week, that is the day.
 *
 * @param {any} raw one of the model's items
 * @param {{ slug: string, title: string, body: string }} story
 * @returns {{ promise: Omit<Promise_, 'id'> } | { why: string }}
 */
export function checkPromise(raw, story) {
  const day = story.slug.slice(0, 10)
  const { quote, due, event, question } = raw ?? {}
  if (![quote, due, event, question].every((v) => typeof v === 'string' && v.trim())) return { why: 'incomplete' }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || !Number.isFinite(dayOf(due)) || isoDay(dayOf(due)) !== due) return { why: `no such day: ${due}` }
  if (!(raw.weight >= 2)) return { why: 'few would ask' }
  const ahead = (dayOf(due) - dayOf(day)) / DAY
  if (ahead <= 0) return { why: 'not ahead of the story' }
  if (ahead > MAX_AHEAD_DAYS) return { why: 'too far off' }
  const said = flat(quote).replace(/[.…]+$/, '')
  if (!flat(plain(story.body)).includes(said)) return { why: 'not the story’s words' }

  const at = new Date(dayOf(due))
  const dates = [...said.matchAll(DATED)].map((m) => ({ d: Number(m[1] ?? m[4]), m: MONTHS.indexOf(m[2] ?? m[3]) }))
  if (dates.length && !dates.some(({ d, m }) => d === at.getUTCDate() && m === at.getUTCMonth())) return { why: `the words name another day than ${due}` }
  const weekdays = WEEKDAYS.filter((w) => new RegExp(`\\b${w}\\b`).test(said))
  if (!dates.length && weekdays.length && (!weekdays.includes(WEEKDAYS[at.getUTCDay()]) || ahead > 13)) return { why: `the words name another weekday than ${due}` }
  // The sentence the words stand in, for what it hangs on.
  const text = flat(plain(story.body))
  const from = text.indexOf(said)
  const sentence = `${text.slice(0, from).split(/[.!?] /).at(-1)}${said}${text.slice(from + said.length).split(/[.!?](?: |$)/)[0]}`
  const unsure = HEDGED.test(sentence) && !HEDGED_EVENT.test(event)
  // A day is exact only when the words fix one: "next week" does not.
  const fixed = dates.length > 0 || weekdays.length > 0 || /\b(tomorrow|tonight|\d+[- ](?:hours?|days?)|(?:two|three|four|five|six|seven|ten) days)\b/.test(said)
  const precision = raw.precision === 'day' && fixed ? 'day' : 'month'
  return {
    promise: {
      slug: story.slug, title: story.title, day, due, precision,
      event: event.trim().replace(/\.$/, ''), question: question.trim(), weight: raw.weight >= 3 ? 3 : 2, ...(unsure ? { unsure: /** @type {const} */ (true) } : {}),
    },
  }
}

/**
 * @param {any} out the model's answer
 * @param {{ slug: string, title: string, body: string }[]} stories
 * @returns {{ kept: Promise_[], dropped: { slug: string, why: string }[] }}
 */
export function promisesFrom(out, stories) {
  const kept = []
  const dropped = []
  for (const raw of Array.isArray(out?.items) ? out.items : []) {
    const story = stories[raw?.story]
    if (!story) continue
    const checked = checkPromise(raw, story)
    if ('why' in checked) dropped.push({ slug: story.slug, why: checked.why })
    else kept.push({ id: `${story.slug}#${kept.filter((p) => p.slug === story.slug).length + 1}`, ...checked.promise })
  }
  return { kept, dropped }
}

/** The day a commitment is counted from: its own, or for a month the last of it. */
const owedFrom = (/** @type {Promise_} */ p) => dayOf(p.due)

/**
 * Those owed an answer now: open, and from `EARLY_DAYS` before their day to
 * `OWED_DAYS` after it.
 *
 * @param {Promise_[]} promises
 * @param {number} now
 */
export const owed = (promises, now) =>
  promises.filter((p) => !p.answered && owedFrom(p) - EARLY_DAYS * DAY <= now && now <= owedFrom(p) + (OWED_DAYS + 1) * DAY)

/** What is worth keeping: everything still ahead, and `KEEP_DAYS` of what has passed. @param {Promise_[]} promises @param {number} now */
export const prune = (promises, now) => promises.filter((p) => owedFrom(p) + KEEP_DAYS * DAY >= now)

const wordsOf = (/** @type {Promise_} */ p) => titleWords(`${p.event} ${p.question} ${p.title}`)

/** Whether two commitments are one: the same day or nearly, and mostly the same words. @param {Promise_} a @param {Promise_} b */
export function sameMatter(a, b) {
  if (Math.abs(dayOf(a.due) - dayOf(b.due)) > 2 * DAY) return false
  const [x, y] = [titleWords(`${a.event} ${a.question}`), titleWords(`${b.event} ${b.question}`)]
  const shared = [...x].filter((w) => y.has(w)).length
  return shared / Math.max(1, Math.min(x.size, y.size)) >= 0.5
}

/**
 * One of each matter, the ones most stories spoke of first: fourteen named the
 * day Nigeria votes. Of one matter's sayings the weightier is kept, then the
 * later, since it knows more.
 *
 * @param {Promise_[]} promises
 * @param {(a: Promise_, b: Promise_) => boolean} [same]
 */
export function distinctMatters(promises, same = sameMatter) {
  /** @type {{ p: Promise_, said: number }[]} */
  const out = []
  for (const p of [...promises].sort((a, b) => b.weight - a.weight || b.day.localeCompare(a.day))) {
    const held = out.find((q) => same(p, q.p))
    if (held) held.said++
    else out.push({ p, said: 1 })
  }
  return out.sort((a, b) => b.p.weight - a.p.weight || b.said - a.said).map(({ p }) => p)
}

const names = (/** @type {Promise_} */ p) => new Set(p.event.match(/\p{Lu}[\p{L}]{3,}/gu) ?? [])

/** For a list a reader sees: also one when a day apart at most and naming the same name. @param {Promise_} a @param {Promise_} b */
const readsAsOne = (a, b) => sameMatter(a, b) || (Math.abs(dayOf(a.due) - dayOf(b.due)) <= DAY && [...names(a)].some((n) => names(b).has(n)))

/**
 * For each commitment, the texts that could hold its answer: those published
 * since it was said that share at least two uncommon words with it, the
 * closest first, for the `MAX_ASKED` commitments matched best. No model reads
 * a commitment with none.
 *
 * @template {{ key: string, day: string, text: string }} T
 * @param {Promise_[]} promises
 * @param {T[]} texts
 * @param {number} [limit]
 * @returns {{ promise: Promise_, texts: T[] }[]}
 */
export function couldAnswer(promises, texts, limit = MAX_ASKED) {
  const read = texts.map((t) => ({ t, words: titleWords(t.text) }))
  /** @type {Map<string, number>} */
  const uses = new Map()
  for (const { words } of read) for (const w of words) uses.set(w, (uses.get(w) ?? 0) + 1)
  const common = Math.max(3, texts.length * 0.15)
  return promises
    .map((promise) => {
      const own = [...wordsOf(promise)]
      const near = read
        .filter(({ t }) => t.key !== promise.slug && t.day >= promise.day)
        .map(({ t, words }) => {
          const shared = own.filter((w) => words.has(w) && (uses.get(w) ?? 0) <= common)
          return { t, n: shared.length, score: shared.reduce((s, w) => s + Math.log(1 + texts.length / (uses.get(w) ?? 1)), 0) }
        })
        .filter((c) => c.n >= 2)
        .sort((a, b) => b.score - a.score)
        .slice(0, PER_PROMISE)
      return { promise, texts: near.map((c) => c.t), best: near[0]?.score ?? 0 }
    })
    .filter((x) => x.texts.length > 0)
    .sort((a, b) => b.best - a.best)
    .slice(0, limit)
    .map(({ promise, texts }) => ({ promise, texts }))
}

/** @param {{ promise: Promise_, texts: { text: string, day: string }[] }[]} asked */
export function answerPrompt(asked) {
  return `A news site reported that something was due by a date. For each item, decide whether one of the numbered reports states the outcome: that it happened, how it came out, or that it was missed, refused, put off or called off.

Be strict. A preview, a poll, a repeat that it is coming, or another event in the same matter is not the outcome. The same kind of event in another country, year or case is not the outcome. When unsure, leave the item out.

Return ONLY JSON: {"answers":[{"item":0,"report":0,"outcome":"at most 14 words, from the report alone"}]}

${asked
  .map(
    ({ promise: p, texts }, i) =>
      `## Item ${i}. Reported ${p.day}: ${p.event}, ${p.precision === 'day' ? 'due' : 'due by'} ${p.due}. ${p.question}\n${texts.map((t, k) => `report ${k} [${t.day}]: ${t.text.replace(/\s+/g, ' ').slice(0, 360)}`).join('\n')}`,
  )
  .join('\n\n')}`
}

/**
 * @template {{ key: string, day: string, text: string }} T
 * @param {any} out the model's answer
 * @param {{ promise: Promise_, texts: T[] }[]} asked
 * @returns {{ promise: Promise_, by: T, outcome: string }[]}
 */
export function answersFrom(out, asked) {
  const seen = new Set()
  const found = []
  for (const a of Array.isArray(out?.answers) ? out.answers : []) {
    const item = asked[a?.item]
    const by = item?.texts[a?.report]
    if (!item || !by || seen.has(item.promise.id)) continue
    seen.add(item.promise.id)
    found.push({ promise: item.promise, by, outcome: String(a.outcome ?? '').trim() })
  }
  return found
}

const spoken = (/** @type {string} */ iso) => new Date(dayOf(iso)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })

/** As the selector reads it. @param {{ promise: Promise_, by: { title?: string, text: string }, outcome: string }} a */
export const offerLine = ({ promise: p, by, outcome }) =>
  `- Reported ${spoken(p.day)} ("${p.title}"): ${p.event}, due ${p.precision === 'day' ? '' : 'by '}${spoken(p.due)}. In the feed: "${by.title ?? by.text}"${outcome ? ` (${outcome})` : ''}`

/** What the writer is handed with the story. @param {Promise_} p */
export const toldBefore = (p) => ({ reported: spoken(p.day), headline: p.title, said: p.event, due: spoken(p.due), slug: p.slug })

/**
 * What is due over the days ahead, one of each matter, in order of its day.
 *
 * @param {Promise_[]} promises
 * @param {number} now
 * @param {{ days?: number, limit?: number }} [opts]
 */
export function comingUp(promises, now, { days = 21, limit = 10 } = {}) {
  const today = isoDay(now)
  const ahead = promises.filter((p) => !p.answered && !p.unsure && p.precision === 'day' && p.due >= today && dayOf(p.due) <= now + days * DAY)
  return distinctMatters(ahead, readsAsOne)
    .slice(0, limit)
    .sort((a, b) => a.due.localeCompare(b.due))
}
