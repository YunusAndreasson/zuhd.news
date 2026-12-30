#!/usr/bin/env node
// The data the stories' records are cut from (Stage 3.4c6): deaths in conflict
// by country, displacement, inflation, Gaza's and the Ebola outbreak's counts,
// the Pacific, the world's temperature, the US debt, and Our World in Data's
// long views. `lib/record-sources.js` is who is asked and what for.
//
// Each family has its own clock, so most cycles ask three or four sources and
// a first run asks them all. One that fails keeps its last answer for as long
// as that may stand, and costs the others nothing. Never published: the build
// reads `.records.json`, which holds only what a story draws
// (`story-records.js`).
//
//   node scripts/fetch-records.js              what is due
//   FORCE=1 node scripts/fetch-records.js      everything

import { pathOf } from './lib/datasets.js'
import { readJson, writeJson } from './lib/json-file.js'
import { FAMILIES } from './lib/record-sources.js'
import { runStage } from './lib/stage.js'
import { stageBudget } from './lib/stage-budget.js'

export async function main() {
  const now = Date.now()
  const path = pathOf('recordsBase')
  const held = readJson(path)?.families ?? {}
  const budget = stageBudget('fetch-records')
  const ageOf = (/** @type {string} */ name) => now - Date.parse(held[name]?.fetchedAt ?? 0)
  const due = Object.entries(FAMILIES).filter(([name, f]) => process.env.FORCE || !(ageOf(name) < f.every))

  /** @type {Record<string, any>} */
  const families = {}
  for (const [name, f] of Object.entries(FAMILIES)) if (held[name] && ageOf(name) < f.keep) families[name] = held[name]

  /** @type {string[]} */
  const failed = []
  // Different hosts, so all at once; within one, a few at a time.
  await Promise.all(
    due.map(async ([name, f]) => {
      const started = Date.now()
      try {
        const data = await f.get(held[name]?.data, budget)
        families[name] = { fetchedAt: new Date(now).toISOString(), data }
        console.log(`  · ${name}: read in ${((Date.now() - started) / 1000).toFixed(1)}s`)
      } catch (err) {
        failed.push(name)
        const kept = families[name] ? `its answer of ${families[name].fetchedAt.slice(0, 10)} stands` : 'and there is none to stand in'
        console.error(`  ✗ ${name}: ${/** @type {Error} */ (err).message}, ${kept}`)
      }
    }),
  )
  if (due.length > failed.length) writeJson(path, { generated: new Date(now).toISOString(), families }, { pretty: false })
  console.log(`Records data: ${due.length - failed.length} of ${due.length} due families read, ${Object.keys(families).length} of ${Object.keys(FAMILIES).length} held`)
  return { counts: { due: due.length, read: due.length - failed.length, held: Object.keys(families).length }, ...(failed.length ? { degraded: failed.join(', ') } : {}) }
}

await runStage(import.meta, 'fetch-records', main)
