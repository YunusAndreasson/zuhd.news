// How often a subject was in the news, week by week, and what kind of life
// that makes: one that came and went, one that never left, one that is rising.
//
// Everything here counts zuhd.news's own published stories and nothing else.
// It says what this newsroom printed, about 55 stories a day, and a page that
// shows a count says whose it is.

const DAY_MS = 86_400_000
export const WEEK_MS = 7 * DAY_MS

/** Weeks start on a Monday, 00:00 UTC. The epoch was a Thursday. */
const MONDAY = 4 * DAY_MS

/** @param {number} t ms @returns {number} the start of its week, ms */
export const weekStart = (t) => Math.floor((t - MONDAY) / WEEK_MS) * WEEK_MS + MONDAY

/**
 * Every week from the first story to the last, oldest first, as its start.
 *
 * @param {number} first
 * @param {number} last
 */
export function weeksBetween(first, last) {
  const out = []
  for (let w = weekStart(first); w <= last; w += WEEK_MS) out.push(w)
  return out
}

/**
 * A subject's stories sorted into the corpus's weeks.
 *
 * By the day a story is filed under rather than the hour it happened: that is
 * the page its link leads to.
 *
 * @template {{ day: string }} T
 * @param {T[]} stories
 * @param {number[]} weeks
 * @returns {T[][]} one list a week, empty ones included
 */
export function byWeek(stories, weeks) {
  /** @type {T[][]} */
  const out = weeks.map(() => [])
  for (const s of stories) out[Math.round((weekStart(Date.parse(s.day)) - weeks[0]) / WEEK_MS)]?.push(s)
  return out
}

/** The index of the largest, the latest of equals. */
export const peakOf = (counts) => counts.reduce((best, n, i) => (n >= counts[best] ? i : best), 0)

/** A story's own length in the news, weeks: from breaking to being over. */
const SPELL = 6

/**
 * How much of a subject's coverage stands in its busiest six weeks, 0 to 1.
 * Six of the corpus's forty-two are a seventh of it, so an even subject scores
 * 0.14 and an election or an outbreak 0.6 and up.
 *
 * @param {number[]} counts
 */
export function burst(counts) {
  const total = counts.reduce((a, b) => a + b, 0)
  if (!total) return 0
  let best = 0
  for (let i = 0; i < counts.length; i++) {
    best = Math.max(best, counts.slice(i, i + SPELL).reduce((a, b) => a + b, 0))
  }
  return best / total
}

/**
 * How much oftener a subject was in the news over the last week than over the
 * rest of its life, stories a day against stories a day.
 *
 * Its life begins at its first story and is never read as shorter than a
 * month: a name first printed on Monday has no ordinary week to be above.
 *
 * @param {{ t: number }[]} stories oldest first
 * @param {number} now
 * @returns {{ week: number, lift: number }}
 */
export function rising(stories, now) {
  const week = stories.filter((s) => s.t > now - WEEK_MS).length
  const days = Math.max(30, (now - stories[0].t) / DAY_MS) - 7
  const before = (stories.length - week) / days
  return { week, lift: week / 7 / Math.max(before, 1 / 30) }
}

/**
 * Those of `ranked` that are not another one over again, in order.
 *
 * Hungary's April is `Viktor Orbán`, `Péter Magyar`, `Fidesz` and `Tisza`: four
 * names on one set of stories, and a list of what filled the year has one line
 * for it. A subject goes when most of its stories, or of the kept one's,
 * whichever is shorter, are the same.
 *
 * @template {{ stories: { slug: string }[] }} T
 * @param {T[]} ranked best first
 * @param {number} limit
 * @param {number} [shared] how much of the shorter list may be the longer's
 * @returns {T[]}
 */
export function distinct(ranked, limit, shared = 0.4) {
  /** @type {{ subject: T, slugs: Set<string> }[]} */
  const kept = []
  for (const subject of ranked) {
    if (kept.length === limit) break
    const slugs = new Set(subject.stories.map((s) => s.slug))
    const again = kept.some((k) => {
      let same = 0
      for (const s of slugs) if (k.slugs.has(s)) same++
      return same > shared * Math.min(slugs.size, k.slugs.size)
    })
    if (!again) kept.push({ subject, slugs })
  }
  return kept.map((k) => k.subject)
}
