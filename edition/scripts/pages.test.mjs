import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

const dir = mkdtempSync(join(tmpdir(), 'edition-pages-'))
process.env.EDITION_PAGES = join(dir, 'mine')
process.env.EDITION_SOURCES = join(dir, 'newsroom')
const { page } = await import('./pages.mjs')
test.after(() => rmSync(dir, { recursive: true, force: true }))

const put = (folder, url, text, hours = 0) => {
  mkdirSync(join(dir, folder), { recursive: true })
  const name = createHash('sha1').update(url).digest('hex') + '.json'
  const at = Date.now() - hours * 3.6e6
  writeFileSync(
    join(dir, folder, name),
    typeof text === 'object' ? JSON.stringify({ url, at, ...text }) : text,
  )
}
/** An outlet that answers with a text, and counts how often it is asked. */
const outlet = (text, ms = 0) => {
  const read = async () => (read.asked++, await wait(ms), text)
  read.asked = 0
  return read
}

test('a page is fetched once, for all who want it at the same time and later', async () => {
  const read = outlet('words', 50)
  assert.ok(!existsSync(join(dir, 'newsroom')), 'without the newsroom it works too')
  const all = await Promise.all(Array.from({ length: 5 }, () => page('https://a/1', read)))
  assert.deepEqual([...all, await page('https://a/1', read)], Array(6).fill('words'))
  assert.equal(read.asked, 1)
  assert.equal(readdirSync(join(dir, 'mine')).length, 1, 'no lock is left')
})

test("the newsroom's copy is read before anybody is asked", async () => {
  const read = outlet('fetched')
  put('newsroom', 'https://a/2', { text: 'from the newsroom' })
  assert.equal(await page('https://a/2', read), 'from the newsroom')
  // Also where this step failed a moment ago, and the longer of two wins.
  put('mine', 'https://a/2', { text: null })
  assert.equal(await page('https://a/2', read), 'from the newsroom')
  put('mine', 'https://a/2', { text: 'a longer text than the newsroom has' })
  assert.equal(await page('https://a/2', read), 'a longer text than the newsroom has')
  put('mine', 'https://a/2', { text: 'short' })
  assert.equal(await page('https://a/2', read), 'from the newsroom')
  assert.equal(read.asked, 0)
})

test('a broken copy is as good as none', async () => {
  for (const [i, bad] of ['{"text":"ha', 'null', '[]', '{"text":5}', ''].entries()) {
    const read = outlet('fetched')
    put('newsroom', `https://b/${i}`, bad)
    put('mine', `https://b/${i}`, bad)
    assert.equal(await page(`https://b/${i}`, read), 'fetched', bad)
  }
})

test('a page that could not be read is tried again by the next edition, not by this one', async () => {
  put('mine', 'https://c/1', { text: null }, 1)
  put('mine', 'https://c/2', { text: null }, 3)
  put('mine', 'https://c/3', { text: 'old words' }, 50)
  const read = outlet('now it can')
  assert.equal(await page('https://c/1', read), null)
  assert.equal(await page('https://c/2', read), 'now it can')
  assert.equal(await page('https://c/3', read), 'now it can')
})

test('the lock of a process that died does not hold a page back', async () => {
  const name = createHash('sha1').update('https://d/1').digest('hex') + '.json.lock'
  writeFileSync(join(dir, 'mine', name), '4194399 1 1')
  assert.equal(await page('https://d/1', outlet('words')), 'words')
  assert.equal(await page('https://d/2', () => Promise.reject(Error('no'))), null)
})
