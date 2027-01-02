// Run: node --test scripts/lib/run-report.test.js
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { runReport } from './run-report.js'

/** @param {string} id @param {Record<string, any>} [more] @returns {any} */
const record = (id, more = {}) => ({
  schema: 1, id, exit: 0, totalSeconds: 1200, stages: [], warnings: [], commits: [], pushes: [], abort: null, newsApiTokens: 18,
  funnel: { target: 2, selected: 2, written: 2, published: 2 },
  articles: [{ slug: 'a', outcome: 'published', category: 'tech', sources: 1 }, { slug: 'b', outcome: 'published', category: 'politics', sources: 3 }],
  ...more,
})
const supply = {
  pool: { tech: { stories: 9, several: 2, hours: 6.5 }, politics: { stories: 30, several: 14, hours: 4 } },
  queries: { events: { tokens: 5, got: 50, stories: 44, pool: 30, picked: 1, first: 1 }, tech: { tokens: 1, got: 19, stories: 10, pool: 7, picked: 1, first: 1 } },
  picks: [{ slug: 'a', category: 'tech', sources: 1, hours: 8, coverage: null, via: ['tech'] }, { slug: 'b', category: 'politics', sources: 3, hours: 2, coverage: 300, via: ['events'] }],
}

test('a cycle is read out beside what its numbers usually are', () => {
  const now = record('2027-01-02_1402', {
    supply, reach: { app: 700, site: 1100 }, newsApiMonth: { used: 222, of: 5000 }, diskFreeMb: 3500,
    models: [{ name: 'selector', usd: 1.5 }, { name: 'writer', usd: 1 }, { name: 'writer', usd: 0.5 }],
    warnings: ['WARNING: post-dedup floor violation — science: 0 < 2'],
    stages: [{ id: 'writer', exit: 0, seconds: 100, retried: true }, { id: 'editor', exit: 0, seconds: 100, retried: false }],
    edition: { outcome: 'new', why: null, seconds: 270, calls: { count: 79, in: 1, out: 1, usd: 7.33, steps: { learn: 3.1, edit: 1.2 } }, made: { stories: 49, pictures: 48 }, front: { lead: 'b', desks: { tech: { front: 5, of: 12 } } }, missing: [] },
    live: { outcome: 'sound', tried: null, faults: [], seen: { pages: 20, pictures: 259 }, seconds: 5 },
  })
  const text = runReport({
    record: now,
    earlier: [record('2027-01-02_1002', { totalSeconds: 1080 }), record('2027-01-02_0503', { totalSeconds: 1440, newsApiTokens: 17 }), record('2027-01-02_1802', { totalSeconds: 9 }), now],
    timeline: { commands: [{ what: 'claude claude-opus-5-6', at: 20, seconds: 155.2, exit: 0 }, { what: 'git commit', at: 400, seconds: 0.2, exit: 0 }] },
    stages: [{ stage: 'prefilter-feed', at: '', status: 'ok', seconds: 1, dropped: [{ slug: 'x', reason: 'slug: y' }, { slug: 'z', reason: 'slug: w' }, { slug: 'v', reason: 'event: u' }] }],
  })
  assert.match(text, /^Cycle 2027-01-02_1402: exit 0, 20\.0 min \(usually 21\.0 min\)$/m, 'a later cycle and the cycle itself are not what is usual')
  assert.match(text, /^Out after 11\.7 min in the apps and 18\.3 min on the new front page$/m)
  assert.match(text, /^ {2}tech +1 +1 +1 +9 +2 +6\.5 h$/m)
  assert.match(text, /Chosen at a middle age of 5 h, the oldest 8 h; 1 of 2 rest on one source/)
  assert.match(text, /^NewsAPI: 18 tokens \(usually 17\.5\), 222 of 5000 this month$/m)
  assert.match(text, /^ {2}tech +1 +19 +10 +7 +1 +1 +1\.00$/m)
  assert.match(text, /^Models, at list price: \$3\.00 for the news, \$7\.33 for the front page$/m)
  assert.match(text, /The news: selector \$1\.50, writer \$1\.50/, 'a second try is counted with the first')
  assert.match(text, /^Slowest: claude claude-opus-5-6 155 s$/m)
  assert.match(text, /prefilter-feed: 2 slug, 1 event/)
  assert.match(text, /tried twice: writer \(exit 0, twice\)/)
  assert.match(text, /On it: 5 of 12 tech/)
  assert.match(text, /^Live site: sound, 279 things asked for$/m)
  assert.doesNotMatch(text, /undefined|NaN|null/)
})

test('a record from before any of this was kept is still read out', () => {
  const old = record('2026-10-08_1804', { articles: [{ slug: 'a', outcome: 'published' }], exit: null, newsApiTokens: null })
  const text = runReport({ record: old })
  assert.match(text, /^Cycle 2026-10-08_1804: exit \?, 20\.0 min$/m)
  assert.match(text, /^Stories: 2 asked for, 2 chosen, 2 written, 2 published$/m)
  assert.doesNotMatch(text, /undefined|NaN|null|NewsAPI|Models/)
})
