#!/usr/bin/env node
// The new front page, for the cycle and for the person who runs the server
// (edition/RUNBOOK.md). What each does is `lib/cycle-edition.js`.
//
//   node scripts/cycle/edition.js check     what this machine still lacks; changes nothing
//   node scripts/cycle/edition.js lay       the last good edition over the build in dist, into .cache/site
//   node scripts/cycle/edition.js make      a new edition over it, in the time the cycle has left
//   node scripts/cycle/edition.js back      the last edition seen live and sound over it, in place of the one that is out
//   node scripts/cycle/edition.js stock     look for the next edition's pictures, on its own for some minutes
//   node scripts/cycle/edition.js save      copy what the models wrote to content/edition, for the daily commit
//   node scripts/cycle/edition.js restore   put back what is missing, from there, the library and the live site
//
// `lay`, `make` and `back` exit 0 when .cache/site may be deployed in place of dist.
// Nothing here deploys: that is the cycle's.

import { back, lay, make, restore, save, stock } from '../lib/cycle-edition.js'
import { checkMachine } from '../lib/edition-check.js'

/** @type {Record<string, () => Promise<number> | number>} */
const commands = {
  lay: async () => ((await lay()) ? 0 : 1),
  make: async () => ((await make()) ? 0 : 1),
  back: async () => ((await back()) ? 0 : 1),
  stock: async () => ((await stock()) ? 0 : 1),
  save: () => {
    const changed = save()
    console.log(`Edition state: ${changed.length ? changed.join(', ') : 'nothing changed'}`)
    return 0
  },
  restore: async () => {
    const { files, photos, lost } = await restore()
    console.log(`Restored ${files.length} data files${files.length ? ` (${files.join(', ')})` : ''} and ${photos} photographs.${lost.length ? ` Not found anywhere: ${lost.join(', ')}; the next edition chooses others.` : ''}`)
    return 0
  },
  check: () => {
    const found = checkMachine()
    for (const { ok, what, said } of found) console.log(`${ok === null ? '  - ' : ok ? 'ok  ' : 'FIX '} ${what}: ${said}`)
    const wrong = found.filter((f) => f.ok === false).length
    console.log(wrong ? `\n${wrong} to put right before the switch is turned.` : '\nReady.')
    return wrong ? 1 : 0
  },
}

const command = commands[process.argv[2]]
if (!command) {
  console.error('usage: edition.js check | lay | make | back | stock | save | restore')
  process.exit(2)
}
process.exitCode = await command()
