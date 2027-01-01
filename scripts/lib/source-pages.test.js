// Run: node --test scripts/lib/source-pages.test.js
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { keepPages, pageFile } from './source-pages.js'

const URL_ = 'https://dawn.example/news/1'

test('a text is kept under its address, the longest one held, and goes after four days', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'zuhd-pages-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const kept = () => JSON.parse(readFileSync(join(dir, pageFile(URL_)), 'utf8'))
  const now = Date.now()

  assert.equal(keepPages([{ url: URL_, body: 'x'.repeat(900) }, { url: 'https://a.example/teaser', body: 'Subscribe.' }, { url: 'https://b.example/none' }, { body: 'y'.repeat(900) }], { dir, now }), 1)
  assert.deepEqual(kept(), { url: URL_, at: now, text: 'x'.repeat(900) })
  keepPages([{ url: URL_, body: 'z'.repeat(600) }], { dir, now })
  assert.equal(kept().text.length, 900, 'a shorter text does not replace it')
  keepPages([{ url: URL_, body: 'z'.repeat(1200) }], { dir, now })
  assert.equal(kept().text.length, 1200)

  const old = new Date(now - 5 * 86_400_000)
  utimesSync(join(dir, pageFile(URL_)), old, old)
  keepPages([], { dir, now })
  assert.deepEqual(readdirSync(dir), [])
})

// The name `edition/scripts/pages.mjs` looks for.
test('the file is the sha1 of the address', () => {
  assert.equal(pageFile('https://zuhd.news/'), 'd79dc2d2057fa8666d4778c57cb9c86ee1e9fc39.json')
})

test('a folder that cannot be written is said and costs nothing', (t) => {
  const said = t.mock.method(console, 'error', () => {})
  assert.equal(keepPages([{ url: URL_, body: 'x'.repeat(900) }], { dir: '/proc/none' }), 0)
  assert.equal(said.mock.callCount(), 1)
})
