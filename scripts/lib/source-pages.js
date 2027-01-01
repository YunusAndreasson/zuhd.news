// What the outlets wrote, kept for the new site (`edition/`).
//
// The writer is handed the text of nearly every source, and the new site then
// asked the same outlets for the same pages minutes later. On 2027-01-01 it
// could read 61 of 82, and of the 21 that failed (seven of them Dawn's) this
// pipeline had held the text of 20. So it leaves what it has:
//
//   .cache/source-pages/<sha1 of the address>.json   { url, at, text }
//
// the format of the site's own copies (`edition/scripts/pages.mjs`). Not in
// git, and only ever a help: nothing here can fail a stage.

import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { readJson, writeJson } from './json-file.js'
import { ROOT } from './paths.js'

const PAGES = join(ROOT, '.cache', 'source-pages')
/** Under this a text is a teaser (`MIN_USEFUL`, `lib/fetch-source-text.js`). */
const LEAST = 500
/** Science stays on the page for three days, and a story is asked for again until it is ready. */
const DAYS = 4

/** @param {string} url */
export const pageFile = (url) => `${createHash('sha1').update(url).digest('hex')}.json`

/**
 * Keep the text of each source that has one. A longer text already held for
 * the address stays. Copies past their days go.
 *
 * @param {{ url?: string, body?: string }[]} sources
 * @param {{ dir?: string, now?: number }} [where]
 * @returns {number} how many are held now
 */
export function keepPages(sources, { dir = PAGES, now = Date.now() } = {}) {
  let held = 0
  try {
    mkdirSync(dir, { recursive: true })
    for (const { url, body } of sources) {
      if (!url || typeof body !== 'string' || body.length < LEAST) continue
      const path = join(dir, pageFile(url))
      if ((readJson(path)?.text ?? '').length < body.length) writeJson(path, { url, at: now, text: body }, { pretty: false })
      held++
    }
    for (const file of readdirSync(dir)) if (now - statSync(join(dir, file)).mtimeMs > DAYS * 86_400_000) rmSync(join(dir, file))
  } catch (err) {
    console.error(`Source pages not kept: ${/** @type {Error} */ (err).message}`)
  }
  return held
}
