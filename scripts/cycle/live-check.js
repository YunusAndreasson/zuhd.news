#!/usr/bin/env node
// Open the live site and see that it is what the cycle deployed
// (`lib/live-check.js`). It reads and asks; the one thing it writes is the
// copy of a sound edition kept for the day another is not.
//
//   node scripts/cycle/live-check.js <folder> [--after deploy|back]
//
// <folder> is what was deployed: .cache/site, or dist. The status it ends with
// is `FOUND` there: 0 for a sound site and for one that cannot be measured.

import { argAt } from '../lib/argv.js'
import { check, lookLine, opener, statusOf } from '../lib/live-check.js'

const [folder] = process.argv.slice(2)
if (!folder || folder.startsWith('--')) {
  console.error('usage: live-check.js <folder> [--after deploy|back]')
  process.exit(2)
}
const found = await check({ folder, after: /** @type {'deploy' | 'back' | null} */ (argAt('after') ?? null), open: opener() })
for (const { kind, what } of found.faults.slice(0, 5)) console.log(`⚠ Live site, ${kind}: ${what}`)
console.log(lookLine(found))
process.exitCode = statusOf(found)
