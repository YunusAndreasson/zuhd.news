// The interface names things; it does not talk about itself.
//
// Written on 2026-12-25, when a reading of the site found the map's tooltips
// running to forty words, a page introducing its own sections, and cards
// saying they had found nothing to say. `foundation.md`: "Information appears
// exactly once." A label, a tooltip or a note is held to a length here; prose
// about the news is written elsewhere and is not.

import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { transform } from 'esbuild'
import { ROOT } from './paths.js'

const MOST_WORDS = 14

/**
 * Longer, and meant to be: each opens with the string and says why. Adding one
 * is a decision, so it is made here.
 */
const ALLOWED = [
  // Read aloud in place of a chart, by a reader who cannot see it.
  /^Vessel transits a day at/,
  // What a thing is, on a card for an instrument the dispatch has not reached.
  /^What the US government pays to borrow/,
]

const files = (dir, ext) =>
  readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith(ext) && !f.includes('.test.') && !f.endsWith('.d.ts'))
    .map((f) => join(dir, f))

/** The strings of a file as they reach a reader: joined up, no comments. */
async function strings(file) {
  const { code } = await transform(readFileSync(join(ROOT, file), 'utf8'), {
    loader: file.endsWith('.ts') ? 'ts' : 'js',
    minifySyntax: true,
    charset: 'utf8',
    legalComments: 'none',
  })
  return [...code.matchAll(/"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)].map((m) => m[1] ?? m[2] ?? '')
}

/** Its words, or none where it is markup, a style, a query or code. */
const words = (text) => {
  const bare = text.replace(/\$\{[^}]*\}/g, 'x').replace(/<[^>]*>/g, ' ')
  if (/[{}=;]|=>|\\n|https?:/.test(bare)) return []
  return bare.split(/\s+/).filter((w) => /[A-Za-z]{2}/.test(w))
}

test('no label, tooltip or note runs past a line', async () => {
  const long = []
  for (const file of [...files('public/islands', '.ts'), ...files('scripts/build', '.js'), 'shared/prayer.ts']) {
    for (const text of await strings(file)) {
      if (words(text).length > MOST_WORDS && !ALLOWED.some((re) => re.test(text))) long.push(`${file}: ${text.slice(0, 160)}`)
    }
  }
  assert.deepEqual(long, [], `longer than ${MOST_WORDS} words; cut it, or say why in ALLOWED:\n  ${long.join('\n  ')}`)
})

test('no page or card introduces itself', async () => {
  const chatty = [
    /\bthese are the\b/i,
    /\bhow many people (?:open|read)\b/i,
    /\ba polymarket contract\b/i,
    /\bclick (?:here|on|to)\b/i,
    /\byou can\b/i,
    /\bwelcome to\b/i,
  ]
  const found = []
  for (const file of [...files('public/islands', '.ts'), ...files('scripts/build', '.js')]) {
    for (const text of await strings(file)) if (words(text).length > 2 && chatty.some((re) => re.test(text))) found.push(`${file}: ${text.slice(0, 120)}`)
  }
  assert.deepEqual(found, [])
})
