// The site as this checkout holds it: `npm run build:dated`.
//
// `build.js` publishes the fourteen days before now. On the server that is the
// edition. Anywhere else it depends on when the articles last came over from
// `master`, and two weeks after that it is nothing: CI built a site without
// one story and called it proof, and the tests that read a built site failed
// on a checkout with nothing wrong in it. So the clock is held an hour after
// the newest article (`lib/frozen-clock.js`), and share cards are left out.

import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { tryReadArticle } from './lib/article.js'
import { pathOf } from './lib/datasets.js'
import { ROOT } from './lib/paths.js'

/** Files are named by day, and a day's stories are not in the order of their hours. */
const LAST_FILES = 50

/** An edition is built after its stories, and a date that is the build's own has to show. */
const AFTER_MS = 3_600_000

const dir = pathOf('articles')
const dates = readdirSync(dir)
  .filter((f) => f.endsWith('.md'))
  .sort()
  .slice(-LAST_FILES)
  .map((f) => Date.parse(tryReadArticle(join(dir, f)).article?.meta.date ?? ''))
  .filter(Number.isFinite)
if (dates.length === 0) throw new Error(`build-dated: no dated article in ${dir}`)

const now = new Date(Math.min(Date.now(), Math.max(...dates) + AFTER_MS)).toISOString()
console.log(`Building the site as of ${now}`)
const { status } = spawnSync(process.execPath, ['--import', new URL('./lib/frozen-clock.js', import.meta.url).href, join(ROOT, 'scripts', 'build.js')], {
  env: { SKIP_OG: '1', ...process.env, ZUHD_FROZEN_NOW: now },
  stdio: 'inherit',
})
process.exitCode = status ?? 1
