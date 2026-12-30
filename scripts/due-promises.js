#!/usr/bin/env node
// What the newsroom said was due, that the feed now appears to answer: a
// signal for the selector (`lib/promises.js`).
//
// Output: up to six lines on stdout, and nothing else there: the selector step
// pastes stdout into the prompt. No lines when nothing is owed or nothing in
// the feed answers it. The finds are also written to `/tmp/zuhd-due.json`, by
// the feed story that answers, for `attach-indicators.js` to hand the writer
// what was said. One Haiku call, made only when the feed shares its words with
// something owed; a failure exits non-zero and the step injects nothing.
//
//   node scripts/due-promises.js --feed <path> --promises <path> --now <ISO> --dry-run   replay

import { argAt, hasFlag } from './lib/argv.js'
import { callClaudeJson, callCost } from './lib/claude-envelope.js'
import { pathOf } from './lib/datasets.js'
import { readJson, writeJson } from './lib/json-file.js'
import { modelFor } from './lib/models.js'
import { MAX_OFFERED, answerPrompt, answersFrom, couldAnswer, distinctMatters, offerLine, owed } from './lib/promises.js'
import { runStage } from './lib/stage.js'

/** The step gives this 60 seconds. */
const CALL_TIMEOUT_MS = 50_000

export async function main() {
  const dryRun = hasFlag('dry-run')
  const now = argAt('now') ? Date.parse(String(argAt('now'))) : Date.now()
  /** @param {any[]} due */
  const write = (due) => !dryRun && writeJson(pathOf('due'), { generated: new Date(now).toISOString(), due })
  // First, so a call that fails leaves nothing of the last cycle's.
  write([])

  const said = new Date(now).toISOString().slice(0, 10)
  const promises = (readJson(argAt('promises', pathOf('promises')))?.promises ?? []).filter((/** @type {any} */ p) => p.day <= said)
  const due = distinctMatters(owed(promises, now))
  const feed = readJson(argAt('feed', pathOf('feedSlim')))
  const texts = [...(feed?.multiSourceStories ?? []), ...(feed?.nicheStories ?? [])].map((s) => ({
    key: String(s.link), title: String(s.title), day: String(s.pubDate ?? said).slice(0, 10), text: `${s.title}. ${s.description ?? ''}`,
  }))
  const asked = couldAnswer(due, texts)
  console.error(`due-promises: ${due.length} owed, ${asked.length} share words with ${texts.length} feed stories`)
  if (asked.length === 0) return { counts: { owed: due.length, asked: 0, offered: 0 } }

  const res = await callClaudeJson(answerPrompt(asked), { model: modelFor('haiku'), effort: 'low', timeout: CALL_TIMEOUT_MS })
  if (res.error) throw new Error(res.error)
  const found = answersFrom(res.out, asked).slice(0, MAX_OFFERED)
  write(found.map(({ promise, by, outcome }) => ({ link: by.key, title: by.title, outcome, promise })))
  if (found.length) process.stdout.write(`${found.map(offerLine).join('\n')}\n`)
  console.error(`due-promises: ${found.length} answered${callCost(res)}`)
  return { counts: { owed: due.length, asked: asked.length, offered: found.length } }
}

await runStage(import.meta, 'due-promises', main)
