// What the selector never needs to see: the feed stories that match something
// already published. This was the body of `scripts/prefilter-feed.js`.

import { THIN_BODY, isThin, wouldDedup } from './dedup.js'
import { fillThinSources } from './enrich.js'

/** @typedef {import('./schema.js').FeedItem} FeedItem */
/** @typedef {{ multiSourceStories?: FeedItem[], nicheStories?: FeedItem[] } & Record<string, any>} Feed */

/**
 * Take out of the feed every story the deterministic dedup would drop after
 * selection, so the selector does not spend a pick on it, and bring the
 * selector's body-less copy into line.
 *
 * One whose words match an article over a day old stays, and the selector's
 * copy names that article as `seenBefore` (`SAME_REPORT_MS`, `lib/dedup.js`).
 *
 * Both feeds are changed in place and returned.
 *
 * @param {Feed} feed
 * @param {Feed | null} slim the selector's copy, when there is one
 * @param {Parameters<typeof wouldDedup>[1]} ctx from `loadDedupContext`
 */
export function prefilterFeed(feed, slim, ctx) {
  /** @type {{ slug: string, reason: string, match: string }[]} */
  const removed = []
  /** @type {Map<string, string>} */
  const seenBefore = new Map()
  /** @param {FeedItem[]} stories */
  const keep = (stories) =>
    stories.filter((s) => {
      const result = wouldDedup(s, ctx)
      if (result.deduped) removed.push({ slug: s.suggestedSlug || s.title, reason: result.reason ?? '', match: result.match ?? '' })
      else if (result.seenBefore) seenBefore.set(s.suggestedSlug, result.seenBefore)
      return !result.deduped
    })

  feed.multiSourceStories = keep(feed.multiSourceStories || [])
  feed.nicheStories = keep(feed.nicheStories || [])

  if (slim) {
    const survivors = [...feed.multiSourceStories, ...feed.nicheStories]
    // Keep only stories whose suggestedSlug survived the filter
    const kept = new Set(survivors.map((s) => s.suggestedSlug))
    slim.multiSourceStories = (slim.multiSourceStories || []).filter((s) => kept.has(s.suggestedSlug))
    slim.nicheStories = (slim.nicheStories || []).filter((s) => kept.has(s.suggestedSlug))

    for (const s of [...slim.multiSourceStories, ...slim.nicheStories]) {
      if (seenBefore.has(s.suggestedSlug)) s.seenBefore = seenBefore.get(s.suggestedSlug)
    }
  }
  return { feed, slim, removed, seenBefore }
}

/**
 * Read the page of every thin story (no source with text enough to write
 * from), and take out of both feeds the ones that still have none.
 *
 * The selector reads a feed without bodies and cannot see this. The page was
 * read only for what it had picked, and 15 picks in the 40 cycles to
 * 2027-01-01 were lost there, each in the slot of another story; one of them
 * was picked three cycles running.
 *
 * Both feeds are changed in place.
 *
 * @param {Feed} feed
 * @param {Feed | null} slim
 * @param {(url: string) => Promise<string | null>} fetchText null when the page gave nothing
 * @returns {Promise<{ thin: number, unread: string[] }>} how many were thin, and the slugs taken out
 */
export async function readThin(feed, slim, fetchText) {
  const thin = [...(feed.multiSourceStories || []), ...(feed.nicheStories || [])].filter(isThin)
  await fillThinSources(thin.flatMap((s) => (s.sources || []).filter((o) => o?.url)), fetchText)
  const unread = new Set(thin.filter(isThin).map((s) => s.suggestedSlug))
  const read = new Map(thin.map((s) => [s.suggestedSlug, s.sources?.find((o) => (o.body || '').length >= THIN_BODY)?.body]))
  for (const copy of slim ? [feed, slim] : [feed]) {
    for (const section of /** @type {const} */ (['multiSourceStories', 'nicheStories'])) {
      copy[section] = (copy[section] || []).filter((s) => !unread.has(s.suggestedSlug))
      // What the selector goes by was the teaser.
      for (const s of copy[section]) if (read.get(s.suggestedSlug)) s.description = read.get(s.suggestedSlug)?.slice(0, 300) ?? s.description
    }
  }
  return { thin: thin.length, unread: [...unread] }
}

/**
 * How many stories each layer removed. The reasons `wouldDedup` has today come
 * first and in its order, at zero when unused; any other reason is counted
 * as it comes.
 *
 * The stage counted with `counts[reason]++` over those five keys, so a reason
 * it did not list became NaN, and the summary, which prints the counts above
 * zero, then left it out: the stories were removed and the breakdown did not
 * add up. `url` would have gone unreported that way when it was added on
 * 2026-08-30, had the list not been edited with it.
 *
 * @param {{ reason: string }[]} removed
 * @returns {Record<string, number>}
 */
export function reasonCounts(removed) {
  /** @type {Record<string, number>} */
  const counts = { exact: 0, url: 0, eventUri: 0, fuzzy: 0, recap: 0 }
  for (const r of removed) counts[r.reason] = (counts[r.reason] ?? 0) + 1
  return counts
}
