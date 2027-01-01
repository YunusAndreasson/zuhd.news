// The steps that write, each run whole against a model that is a script: what it is asked, what it may spoil.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after } from 'node:test'
import { fileURLToPath } from 'node:url'

const home = mkdtempSync(join(tmpdir(), 'words-'))
after(() => rmSync(home, { recursive: true, force: true }))
const NOW = Date.parse('2027-01-05T10:00:00Z')
const iso = (hours) => new Date(NOW - hours * 3.6e6).toISOString()
const story = (slug, hours, more = {}) => ({
  slug,
  title: `The ${slug} matter`,
  date: iso(hours),
  addedAt: NOW - hours * 3.6e6,
  sentences: [`Officials in Oslo say the ${slug} vote is due on 7 January and 40 towns take part in it.`],
  sources: [],
  concepts: [],
  eventCoverage: 10,
  ...more,
})
/** The model: notes what it is asked and answers in the right form, except where SPOIL tells it to fail. */
const MODEL = `#!${process.execPath}
const fs = require('node:fs')
const ask = process.argv.at(-1)
const KINDS = { 'You deepen': 'depth', 'You write headlines': 'headlines', 'You are the front': 'front', 'You keep a newspaper': 'changes', 'You write the standing': 'event', 'You are the last': 'proof', 'Below is everything': 'agree', 'You brief readers': ask.includes('L1. ') ? 'mend' : ask.includes('Choose the 28') ? 'pick' : 'since', 'You are the editor of a newspaper': 'question' }
const what = Object.entries(KINDS).find(([start]) => ask.startsWith(start))?.[1]
const about = [...new Set([...ask.matchAll(/The ([\\w-]+) matter/g)].map((m) => m[1]))]
fs.appendFileSync(process.env.ASKED, JSON.stringify({ what, about }) + '\\n')
const times = fs.readFileSync(process.env.ASKED, 'utf8').split('\\n').filter((l) => l.includes('"' + what + '"')).length
if (process.env.SPOIL && eval(process.env.SPOIL)({ what, about, times })) { console.error('overloaded'); process.exit(1) }
const all = [...ask.matchAll(/^(?:STORY|Story) (\\d+)[: ]/gm)].map((m) => Number(m[1]))
const line = 'It is said that 40 towns take part in the vote on 7 January and that more may follow.'
const out = {
  depth: () => ({ stories: all.map((n) => ({ n, more: [], standing: { known: null, said: { from: [0], text: 'The count of 40 towns is that of officials.' }, unknown: null }, claim: 'The count is that of officials.', before: [], figures: [{ from: 0, value: '40', label: 'Towns in the vote' }, { from: 0, value: '40', label: 'Towns that take part' }], next: null })) }),
  headlines: () => ({ headlines: all.map((n) => ({ n, text: 'Officials in Oslo say 40 towns take part in the vote', dek: line })) }),
  front: () => ({ rank: ask.split('\\n').flatMap((l) => l.match(/^(\\d+)\\. \\[\\w+, /)?.[1] ?? []).map(Number), running: [], moved: [] }),
  changes: () => ({ changes: [] }),
  event: () => ({ lede: { text: line, from: [1] }, known: [], claimed: [], unknown: [], parts: [{ head: 'How it began', text: line, from: [1] }, { head: 'What it costs', text: line, from: [1] }] }),
  proof: () => JSON.parse(process.env.FAULTS ?? '{"faults":[]}'),
  agree: () => ({ clashes: [] }),
  mend: () => ({ add: [], drop: [], change: [] }),
}[what]?.() ?? {}
if (process.env.MEANWHILE) require(process.env.MEANWHILE)
console.log(JSON.stringify({ type: 'result', result: JSON.stringify(out), usage: {} }))
`
let count = 0
const site = (data) => {
  const root = join(home, String(count++))
  for (const dir of ['src/data/edition', 'bin', 'archive']) mkdirSync(join(root, dir), { recursive: true })
  const at = (name) => join(root, 'src/data/edition', name + '.json')
  for (const [name, d] of Object.entries(data)) writeFileSync(at(name), JSON.stringify(d))
  writeFileSync(join(root, 'bin/claude'), MODEL)
  writeFileSync(join(root, 'bin/package.json'), '{"type":"commonjs"}')
  chmodSync(join(root, 'bin/claude'), 0o755)
  writeFileSync(
    join(root, 'archive/old.md'),
    `---\ntitle: "Towns Prepare Vote"\ndate: "${iso(100)}"\nconcepts:\n  - "Oslo"\n---\nOslo said 40 towns prepare a vote on 7 January.\n`,
  )
  return {
    read: (name) => JSON.parse(readFileSync(at(name), 'utf8')),
    at,
    run: (step, env = {}) => {
      const log = join(root, `asked-${step}`)
      rmSync(log, { force: true })
      const res = spawnSync(process.execPath, [fileURLToPath(new URL(step + '.mjs', import.meta.url))], {
        encoding: 'utf8',
        timeout: 60_000,
        env: {
          ...process.env,
          EDITION_ROOT: root,
          EDITION_ARCHIVE: join(root, 'archive'),
          EDITION_PAGES: join(root, 'pages'),
          EDITION_CALLS_LOG: join(root, 'calls'),
          EDITION_SLOTS: join(root, 'slots'),
          ASKED: log,
          PATH: `${join(root, 'bin')}:${process.env.PATH}`,
          ...env,
        },
      })
      assert.equal(res.status, 0, res.stderr)
      const asked = existsSync(log)
        ? readFileSync(log, 'utf8')
            .trim()
            .split('\n')
            .map((l) => JSON.parse(l))
        : []
      return { asked, of: (what) => asked.filter((a) => a.what === what), said: res.stdout + res.stderr }
    },
  }
}
const feed = (stories) => ({ generated: iso(0), categories: { politics: stories } })
const deep = { more: [], standing: { known: null, said: 'x', unknown: null }, before: [], figures: [{}, {}] }

test('depth: the weightiest story goes first and alone, and one that fails is asked for again by itself', () => {
  const stories = Array.from({ length: 9 }, (_, i) => story('s' + i, 0.1, { eventCoverage: 10 + i * 50 }))
  const s = site({ feed: feed(stories) })
  const { asked } = s.run('depth', {
    SPOIL: `({ about }) => about.length > 1 && about.includes('s0')`,
  })
  assert.ok(asked.slice(0, 7).some((a) => a.about.join() === 's8'))
  assert.deepEqual(
    asked
      .filter((a) => a.about.length === 1)
      .map((a) => a.about[0])
      .filter((slug) => slug > 's4')
      .sort(),
    ['s5', 's6', 's7', 's8'],
  )
  assert.equal(Object.keys(s.read('depth')).length, 9)
  assert.ok(asked.some((a) => a.about.join() === 's0'))
  // With nothing new, nothing is asked.
  assert.equal(s.run('depth').asked.length, 0)
})
test('depth: a model that always fails costs two tries a story and loses nothing already made', () => {
  const s = site({ feed: feed([story('old', 5), story('new', 0.1)]), depth: { old: deep } })
  const { asked, said } = s.run('depth', { SPOIL: '() => true' })
  assert.equal(asked.length, 2)
  assert.deepEqual(Object.keys(s.read('depth')), ['old'])
  assert.match(said, /1 of the top 12 have nothing/)
})
test('edit: earlier reports are searched for the new stories only, and what was found before stays', () => {
  const change = (slug, from) => ({ slug, about: 'the ' + slug, was: 'a', now: 'b', from: { slug: from } })
  const old = Array.from({ length: 9 }, (_, i) => story('o' + i, 5))
  const s = site({
    feed: feed([...old, story('new', 0.1)]),
    edit: {
      edition: iso(4),
      headlines: Object.fromEntries(old.map((o) => [o.slug, 'A headline'])),
      deks: Object.fromEntries(old.map((o) => [o.slug, 'A dek'])),
      looked: [...old.map((o) => o.slug), 'gone'],
      changes: [change('o1', 'x'), change('gone', 'y')],
      rank: ['o3'],
    },
  })
  const { of } = s.run('edit')
  assert.deepEqual(
    of('changes').map((a) => a.about),
    [['new']],
  )
  assert.deepEqual(
    of('headlines').map((a) => a.about),
    [['new']],
  )
  const edit = s.read('edit')
  assert.deepEqual(
    edit.changes.map((c) => c.slug),
    ['o1'],
  )
  assert.ok(edit.looked.includes('new') && !edit.looked.includes('gone'))
  assert.equal(edit.lastLead, 'o3')
})
test('edit: with 25 new stories a failed group of headlines is asked for again, and the lead is whole without an editor', () => {
  const stories = Array.from({ length: 25 }, (_, i) => story('s' + i, 0.1, { eventCoverage: 10 + i * 50 }))
  const s = site({ feed: feed([...stories, story('old', 30)]), depth: { s3: deep, old: deep } })
  const { of } = s.run('edit', {
    SPOIL: `({ what, times }) => what === 'front' || (what === 'headlines' && times < 4)`,
  })
  assert.equal(of('front').length, 2)
  const edit = s.read('edit')
  assert.equal(Object.keys(edit.headlines).length, 26)
  assert.deepEqual(edit.rank, ['s3'])
})
test('event: an account that has seen every story of its event is not written again', () => {
  const stories = [story('a', 30), story('b', 5), story('new', 0.1)]
  const account = (id, now) => ({
    id,
    name: id,
    written: iso(5),
    lede: { text: 'The old account.', from: [] },
    known: [],
    claimed: [],
    unknown: [],
    parts: [{}, {}],
    now,
    reports: now.map((slug) => ({ slug })),
  })
  const run = (name, now) => ({ name, now, earlier: [{ slug: 'old' }] })
  const s = site({
    feed: feed(stories),
    edit: { edition: iso(0), running: [run('war', ['a', 'b']), run('vote', ['new'])] },
    events: { edition: iso(4), events: [account('war', ['a', 'b']), account('vote', ['a'])] },
  })
  const { asked } = s.run('event')
  assert.equal(asked.length, 1)
  const [war, vote] = s.read('events').events
  assert.equal(war.lede.text, 'The old account.')
  assert.equal(war.written, iso(5))
  assert.match(vote.lede.text, /40 towns/)
  // A model that fails leaves an account of a few hours ago, and none that is older.
  const t = site({
    feed: feed(stories),
    edit: { edition: iso(0), running: [run('vote', ['new'])] },
    events: { edition: iso(4), events: [{ ...account('vote', ['a']), written: iso(20) }] },
  })
  assert.equal(t.run('event', { SPOIL: '() => true' }).asked.length, 2)
  assert.deepEqual(t.read('events').events, [])
})
test('since: between two full readings one call is enough, and a quiet hour needs none', () => {
  const items = Array.from({ length: 10 }, (_, i) => ({
    slug: 'i' + i,
    date: iso(50),
    weight: i + 1,
    about: 'a',
    text: 't',
    now: null,
  }))
  const map = { points: [{ slug: 'old', t: NOW - 13 * 3.6e6, title: 'Towns Prepare Vote', loc: 'Oslo' }] }
  const before = { edition: iso(4), picked: iso(10), upto: NOW - 16 * 3.6e6, items }
  const s = site({ feed: feed([story('a', 5)]), map, since: before })
  assert.deepEqual(
    s.run('since').asked.map((a) => a.what),
    ['mend'],
  )
  assert.equal(s.read('since').items.length, 10)
  const q = site({ feed: feed([story('a', 5)]), map: { points: [] }, since: before })
  assert.equal(q.run('since').asked.length, 0)
})
test('question: the answer of this morning stands until the evening', () => {
  const question = {
    question: 'Why?',
    answer: 'So.',
    steps: [{}, {}],
    edition: iso(5),
    written: iso(5),
    asked: ['Why?'],
  }
  const s = site({ feed: feed([story('a', 5)]), question })
  assert.equal(s.run('question').asked.length, 0)
  assert.equal(s.read('question').written, iso(5))
  assert.equal(s.read('question').edition, iso(0))
  writeFileSync(s.at('question'), JSON.stringify({ ...question, edition: iso(1), written: iso(12) }))
  assert.equal(s.run('question', { SPOIL: '() => true' }).of('question').length, 2)
  assert.equal(s.read('question').written, iso(12))
})
test('proof: only the faulty sentence changes, in the file as it is by then, and a thin story does not lead', () => {
  const fix = 'Oslo says 40 towns take part in a vote due on 7 January'
  const s = site({
    feed: feed([story('a', 1), story('b', 2), story('c', 3)]),
    edit: {
      edition: iso(0),
      rank: ['a', 'b', 'c'],
      headlines: { a: 'Oslo says 40 towns took part in the vote', b: 'Another headline of Oslo' },
      deks: { a: 'x', b: 'y' },
      changes: [],
    },
    depth: { b: deep },
  })
  const meanwhile = join(home, 'meanwhile.cjs')
  const edited = JSON.stringify(s.at('edit'))
  writeFileSync(
    meanwhile,
    `const fs = require('node:fs'), e = JSON.parse(fs.readFileSync(${edited})); e.late = 'kept'; fs.writeFileSync(${edited}, JSON.stringify(e))`,
  )
  s.run('proof', {
    FAULTS: JSON.stringify({ faults: [{ n: 1, fault: 'not yet', fix }] }),
    MEANWHILE: meanwhile,
  })
  const edit = s.read('edit')
  assert.equal(edit.headlines.a, fix)
  assert.equal(edit.late, 'kept')
  assert.deepEqual(edit.rank, ['b', 'a', 'c'])
  // What was read is not read again, but a corrected sentence gets a second look.
  assert.equal(s.run('proof').of('proof').length, 1)
  assert.equal(s.run('proof').asked.length, 0)
})
