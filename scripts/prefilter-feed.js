#!/usr/bin/env node
// Pre-filter: removes feed stories that match already-published articles.
// Runs after merge-feeds.js, before the selector, so the LLM never wastes
// picks on stories that would be deduped downstream, and reads the page of each
// story the feed gave only a teaser of, so that it never picks one the writer
// cannot write. What is removed and what is thin is `lib/prefilter.js`.
import { existsSync, readFileSync } from 'node:fs'
import { pathOf } from './lib/datasets.js'
import { PREFILTER_WINDOW_MS, THIN_BODY, loadDedupContext } from './lib/dedup.js'
import { fetchSourceText } from './lib/fetch-source-text.js'
import { writeJson } from './lib/json-file.js'
import { prefilterFeed, readThin, reasonCounts } from './lib/prefilter.js'
import { runStage } from './lib/stage.js'

export async function main() {
  const FEED = pathOf('feed')
  const SLIM = pathOf('feedSlim')
  if (!existsSync(FEED)) return { skipped: 'no feed' }

  // Seven days, where the selection's own dedup has 48 hours
  // (`PREFILTER_WINDOW_MS`, with the experiment that set it). That is the reach
  // of the slug layer. The event layer sees an event for the six cycles its
  // ledger entry lives, about 28 hours, whatever window it is given.
  const ctx = loadDedupContext(PREFILTER_WINDOW_MS)

  const { feed, slim, removed, seenBefore } = prefilterFeed(
    JSON.parse(readFileSync(FEED, 'utf-8')),
    existsSync(SLIM) ? JSON.parse(readFileSync(SLIM, 'utf-8')) : null,
    ctx,
  )
  for (const r of removed) console.log(`Pre-filtered (${r.reason}): ${r.slug} — matches ${r.match}`)
  for (const [slug, match] of seenBefore) console.log(`Kept, seen before: ${slug} — like ${match}`)
  const { thin, unread } = await readThin(feed, slim, fetchSourceText)
  if (thin > 0) console.log(`Thin stories (<${THIN_BODY} chars of source text): read the pages of ${thin}, ${unread.length} taken out with nothing to write from`)
  writeJson(FEED, feed)
  if (slim) writeJson(SLIM, slim)

  const counts = reasonCounts(removed)
  if (removed.length > 0) {
    // Rendered from the tally itself, and the tally counts a reason it was not
    // told of (`reasonCounts`): a layer added to `wouldDedup` is in the
    // breakdown without this file being edited.
    const breakdown = Object.entries(counts).filter(([, v]) => v > 0).map(([k, v]) => `${k}: ${v}`).join(', ')
    console.log(`Pre-filtered: removed ${removed.length} stories (${breakdown})`)
  } else {
    console.log('Pre-filter: all feed stories are new')
  }
  return {
    counts: { ...counts, removed: removed.length, seenBefore: seenBefore.size, thin, unread: unread.length, kept: feed.multiSourceStories.length + feed.nicheStories.length },
    dropped: [
      ...removed.map((r) => ({ slug: r.slug, reason: `${r.reason}: ${r.match}` })),
      ...unread.map((slug) => ({ slug, reason: 'its page gave no text' })),
    ],
  }
}

await runStage(import.meta, 'prefilter-feed', main)
