#!/usr/bin/env node
// Stage 3.72: what the cycle's new stories say is due, and which of the
// commitments already kept they answer (`lib/promises.js` says why).
//
// Two short Haiku calls, the second only when a new story shares its words
// with a commitment that is owed. Writes `content/.promises.json`. A failed
// call keeps the file as it was: a commitment missed is a follow-up missed,
// and nothing in the edition waits on it.
//
//   node scripts/note-promises.js --dry-run              print, write nothing
//   node scripts/note-promises.js --since 2026-11-01     read every story since, to fill the file

import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { argAt, hasFlag } from './lib/argv.js'
import { tryReadArticle, visibleText } from './lib/article.js'
import { articleFilesSince, batchFiles } from './lib/article-files.js'
import { callClaudeJson, callCost } from './lib/claude-envelope.js'
import { runSettled } from './lib/concurrency.js'
import { pathOf } from './lib/datasets.js'
import { readJson, writeJson } from './lib/json-file.js'
import { modelFor } from './lib/models.js'
import { answerPrompt, answersFrom, couldAnswer, extractPrompt, owed, promisesFrom, prune } from './lib/promises.js'
import { runStage } from './lib/stage.js'

/** The stage is killed at 150 s (`cycle/stages.js`), and a cycle makes one call of each kind. */
const CALL_TIMEOUT_MS = 65_000
/** Stories, and commitments, to a call. */
const PER_CALL = 40
const ASKED_PER_CALL = 15

const ask = (/** @type {string} */ prompt) => callClaudeJson(prompt, { model: modelFor('haiku'), effort: 'low', timeout: CALL_TIMEOUT_MS })
const chunk = (/** @type {any[]} */ list, /** @type {number} */ n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, (i + 1) * n))

/** @param {string} path */
const storyAt = (path) => {
  const { article } = tryReadArticle(path)
  return article ? { slug: article.slug, title: String(article.meta.title || ''), body: article.body } : null
}

/** @param {string | undefined} since */
function storiesToRead(since) {
  const paths = since
    ? articleFilesSince(pathOf('articles'), Date.parse(since)).filter((/** @type {string} */ f) => f.slice(0, 10) >= since).map((/** @type {string} */ f) => join(pathOf('articles'), f))
    : (existsSync(pathOf('newArticles')) ? batchFiles() : []).map((/** @type {{ path: string }} */ f) => f.path)
  return paths.filter((/** @type {string} */ p) => p.endsWith('.md') && existsSync(p)).map(storyAt).filter(Boolean)
}

export async function main() {
  const dryRun = hasFlag('dry-run')
  const stories = storiesToRead(argAt('since'))
  if (stories.length === 0) {
    console.log('No new articles — no commitments to note.')
    return { skipped: 'no new articles' }
  }
  const now = Date.now()
  const slugs = new Set(stories.map((s) => s.slug))
  // A story read again replaces what it said the first time.
  const held = (readJson(pathOf('promises'))?.promises ?? []).filter((/** @type {any} */ p) => !slugs.has(p.slug))
  let cost = 0
  /** @type {string | null} */
  let error = null

  const read = await runSettled(chunk(stories, PER_CALL), 4, async (batch) => {
    const res = await ask(extractPrompt(batch))
    cost += res.costUsd ?? 0
    if (res.error) throw new Error(res.error)
    return promisesFrom(res.out, batch)
  })
  if (read.failed) error = String(read.firstError)
  const kept = read.values.filter(Boolean).flatMap((/** @type {any} */ v) => v.kept)
  const dropped = read.values.filter(Boolean).flatMap((/** @type {any} */ v) => v.dropped)
  for (const p of stories.length > 60 ? [] : kept) console.log(`  ◷ ${p.due}${p.precision === 'day' ? '' : ' (month)'} ${p.event}  ${p.slug}`)

  const all = [...held, ...kept]
  const texts = stories.map((s) => ({ key: s.slug, day: s.slug.slice(0, 10), text: `${s.title}. ${visibleText(s.body)}` }))
  const asked = couldAnswer(owed(all, now), texts, stories.length > PER_CALL ? Infinity : undefined)
  const closed = await runSettled(chunk(asked, ASKED_PER_CALL), 4, async (batch) => {
    const res = await ask(answerPrompt(batch))
    cost += res.costUsd ?? 0
    if (res.error) throw new Error(res.error)
    return answersFrom(res.out, batch)
  })
  if (closed.failed) error = String(closed.firstError)
  const answers = closed.values.filter(Boolean).flat()
  for (const a of answers) {
    a.promise.answered = a.by.key
    if (stories.length <= 60) console.log(`  ✓ ${a.promise.event} (${a.promise.day}) → ${a.by.key}`)
  }

  if (error) console.error(`  ✗ commitments: ${error}`)
  const promises = prune(all, now).sort((a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id))
  if (!dryRun && (kept.length || answers.length)) writeJson(pathOf('promises'), { generated: new Date(now).toISOString(), promises })
  console.log(`Commitments: ${kept.length} noted in ${stories.length} stories (${dropped.length} not kept), ${answers.length} answered of ${asked.length} asked, ${promises.length} held${callCost({ costUsd: cost })}${dryRun ? ' — dry run, nothing written' : ''}`)
  return { counts: { stories: stories.length, noted: kept.length, refused: dropped.length, asked: asked.length, answered: answers.length, held: promises.length }, ...(error ? { degraded: error } : {}) }
}

await runStage(import.meta, 'note-promises', main)
