// The cycle's one breaking story, read from what the cycle has left on disk.
//
// Asked twice, before the deploy and after it: the build draws the story's
// Instagram card, and the push sends the story. One answer, or the card that
// was drawn is not the one that is posted.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { choosePush, pushCandidates, pushFields } from './breaking.js'
import { pathOf } from './datasets.js'

/** @param {string} path */
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))

/** Throws where there is no ledger or no last cycle to read. */
export function readPushChoice() {
  const candidates = pushCandidates(json(pathOf('storyLedger')), json(pathOf('lastCycle')), (slug) => {
    try {
      return pushFields(readFileSync(join(pathOf('articles'), `${slug}.md`), 'utf8'))
    } catch {
      return {}
    }
  })
  let pick = null
  try {
    pick = json(pathOf('breakingPick'))
  } catch { /* no pick this cycle: coverage order stands */ }
  return { candidates, choice: choosePush(candidates, pick) }
}
