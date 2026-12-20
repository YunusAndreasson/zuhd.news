#!/usr/bin/env node
// The two things the cycle does to the push log around a breaking push.
//
//   node scripts/cycle/breaking-push.js pick
//       Choose the story to push from the cycle just deployed, add the
//       decision to the push log, and print `{"articles":[…]}` for the one
//       chosen; nothing when there is none.
//
//   BJSON=<payload> PRESP=<response> node scripts/cycle/breaking-push.js sent
//       Mark that decision as sent, with what went out and what came back.
//
//   node scripts/cycle/breaking-push.js receipts
//       Ask Expo what became of the pushes sent in the last day, write it on
//       their decisions and print a line for each. Run before `pick`, on the
//       next cycle: Expo takes a push at once, and only the receipt says
//       whether Apple or Google delivered it.
//
// Who is chosen and what is logged is `lib/breaking.js`.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { choosePush, markPushSent, pushCandidates, pushDecision, pushFields, receiptCounts, receiptLine, receiptsDue, ticketWarning } from '../lib/breaking.js'
import { pathOf } from '../lib/datasets.js'
import { postLog } from '../lib/post-log.js'

/** @param {string} path */
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))

function pick() {
  const ledger = json(pathOf('storyLedger'))
  const cycle = json(pathOf('lastCycle'))
  const candidates = pushCandidates(ledger, cycle, (slug) => {
    try {
      return pushFields(readFileSync(join(pathOf('articles'), `${slug}.md`), 'utf8'))
    } catch {
      return {}
    }
  })
  let chosen = null
  try {
    chosen = json(pathOf('breakingPick'))
  } catch { /* no pick this cycle: coverage order stands */ }
  const choice = choosePush(candidates, chosen)

  // A log that cannot be read is left as it is and said so. It used to be
  // taken for "the first decision ever logged" and replaced by a log of one
  // entry. It does not stop the push: the endpoint keeps its own record of
  // what it has sent, and nothing here is decided from this log.
  try {
    postLog('pushLog').add(pushDecision(candidates, choice, Date.now()))
  } catch (e) {
    process.stderr.write(`push log not written: ${/** @type {Error} */ (e).message}\n`)
  }

  if (choice.selected.length) console.log(JSON.stringify({ articles: choice.selected }))
}

function sent() {
  try {
    // Title and body come from the payload that was sent, not from the shell.
    const payload = JSON.parse(/** @type {string} */ (process.env.BJSON))
    const art = payload.articles?.[0] || {}
    const log = postLog('pushLog')
    if (log.entries.length === 0) throw new Error('no decision in the log to mark')
    markPushSent(log.entries, art, process.env.PRESP)
    log.save()
    // On stderr, which the cycle appends to its log.
    const warning = ticketWarning(log.entries.at(-1)?.response)
    if (warning) process.stderr.write(`${warning}\n`)
  } catch (e) {
    process.stderr.write(`push-log update failed: ${/** @type {Error} */ (e).message}\n`)
  }
}

const RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts'

async function receipts() {
  try {
    const log = postLog('pushLog')
    const due = receiptsDue(log.entries, Date.now())
    if (due.length === 0) return
    const ids = [...new Set(due.flatMap((entry) => entry.response.receipts))]
    const res = await fetch(RECEIPTS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ ids }),
      signal: AbortSignal.timeout(15_000),
    })
    const body = await res.json().catch(() => null)
    if (!res.ok || !body?.data || body.errors) {
      console.log(`Push receipts: Expo did not answer (HTTP ${res.status}${body?.errors?.[0]?.code ? `, ${body.errors[0].code}` : ''})`)
      return
    }
    for (const entry of due) {
      const count = receiptCounts(entry.response.receipts, body.data)
      // Not one receipt yet: asked again next cycle, while Expo still has them.
      if (count.pending === entry.response.receipts.length) continue
      entry.receiptCheck = { at: new Date().toISOString(), ...count }
      console.log(receiptLine(entry.timestamp, count))
    }
    log.save()
  } catch (e) {
    console.log(`Push receipts not read: ${/** @type {Error} */ (e).message}`)
  }
}

const command = { pick, sent, receipts }[process.argv[2] ?? '']
if (!command) {
  console.error('usage: breaking-push.js pick | sent | receipts')
  process.exit(2)
}
await command()
