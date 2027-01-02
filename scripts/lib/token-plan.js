// What a cycle may spend at NewsAPI, and on what.
//
// The month has 5,000 tokens and a cycle took 18, which left 2,200 unused every
// month, and they do not carry over. The owner raised it to at most 30 on
// 2027-01-02. A search made after the month's last token is refused, and the
// cycle then has the free feeds alone, so each cycle first reads the month's
// own count (the question is free) and takes its share of what is left.
//
// The searches by outlet are always made. What is over goes to three things, in
// turns, so that a lean cycle has some of each:
//
// - **look**: after the selection, other outlets for a pick that rests on one.
//   282 of 514 picks did, over the 41 cycles to 2027-01-02.
// - **panel**: before it, the reports on a large event not yet covered.
// - **page**: the next hundred articles of a search that did not reach back to
//   the cycle before. On a quiet Saturday the newest hundred of the wires and
//   regional papers went back three hours, and the cycles are four to seven apart.

/** Hours, UTC, at which a cycle starts (`zuhd-news-cycle.timer`). */
export const CYCLE_HOURS = [5, 10, 14, 18, 22]

/** The owner's limit for one cycle. */
export const MOST = 30
/** What a cycle costs when the month is short, or its count cannot be read. It is what every cycle cost until 2027-01-02. */
export const LEAST = 18
/** The searches every cycle makes: the events (5) and twelve by outlet or subject. `token-plan.test.js` counts them. */
export const SEARCHES = 17
/** Left at the end of the month, for a cycle started by hand. */
const KEPT = 100

const ORDER = /** @type {const} */ (['look', 'look', 'panel', 'page', 'look', 'page', 'panel', 'look', 'page', 'look', 'panel', 'page', 'look'])

const DAY = 86_400_000

/** When the cycle `now` belongs to began, by the timetable. @param {number} now */
function slots(now) {
  const midnight = Math.floor(now / DAY) * DAY
  return [-1, 0, 1].flatMap((day) => CYCLE_HOURS.map((h) => midnight + day * DAY + h * 3_600_000))
}

/** How many cycles the month still has, this one with them. @param {number} now */
export function cyclesLeft(now) {
  const d = new Date(now)
  const end = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)
  const midnight = Math.floor(now / DAY) * DAY
  const today = CYCLE_HOURS.filter((h) => midnight + h * 3_600_000 > now).length
  return 1 + today + Math.round((end - midnight) / DAY - 1) * CYCLE_HOURS.length
}

/** Hours since the cycle before this one began, which is how far back a search has to reach. @param {number} now */
export function hoursToCover(now) {
  const begun = slots(now).filter((t) => t <= now)
  return (now - (begun.at(-2) ?? now)) / 3_600_000
}

/**
 * The tokens this cycle may use.
 *
 * @param {{ used: number, of: number } | null} month as the provider counts it, or null when it did not say
 * @param {number} now
 */
export function allowance(month, now) {
  if (!month || !Number.isFinite(month.used) || !Number.isFinite(month.of)) return LEAST
  const share = Math.floor((month.of - month.used - KEPT) / cyclesLeft(now))
  return Math.min(MOST, Math.max(LEAST, share))
}

/** What is over after the searches, by what it goes to. @param {number} tokens */
export function planOf(tokens) {
  const over = ORDER.slice(0, Math.max(0, tokens - SEARCHES))
  const count = (/** @type {typeof ORDER[number]} */ what) => over.filter((x) => x === what).length
  return { looks: count('look'), panels: count('panel'), pages: count('page') }
}

/**
 * Whether the newest articles of a search leave a gap to the cycle before: the
 * page is full, and its last article was found later than that.
 *
 * @param {{ dateTime?: string }[]} articles newest first
 * @param {number} now
 * @param {number} [full] how many a page holds
 */
export function leavesGap(articles, now, full = 100) {
  const last = Date.parse(articles.at(-1)?.dateTime ?? '')
  return articles.length >= full && (now - last) / 3_600_000 < hoursToCover(now)
}
