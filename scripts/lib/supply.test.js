// Run: node --test scripts/lib/supply.test.js
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { grouped, median, supplyOf } from './supply.js'

const NOW = Date.parse('2027-01-02T14:05:00Z')
const ago = (/** @type {number} */ h) => new Date(NOW - h * 3_600_000).toISOString()
/** @param {string} name @param {string} category @param {number} hours @param {string[] | null} via @param {number} [sources] */
const story = (name, category, hours, via, sources = 1) => ({
  title: name, link: `https://a.example/${name}`, suggestedSlug: `2027-01-02-${name}`, category, pubDate: ago(hours), eventCoverage: 40,
  sources: Array.from({ length: sources }, (_, i) => ({ name: `S${i}`, url: `https://${i}.example/${name}` })), ...(via ? { via, origin: 'api' } : { origin: 'rss' }),
})

const war = story('war', 'politics', 2, ['events', 'reader', 'panel'], 3)
const chips = story('chips', 'tech', 5, ['tech'])
const copper = story('copper', 'economy', 9, ['wide', 'economy'], 2)
const stale = story('stale', 'economy', 30, ['economy'])
const bank = story('bank', 'economy', 3, null)
const api = {
  asked: { events: { tokens: 5, got: 50 }, reader: { tokens: 1, got: 100 }, tech: { tokens: 1, got: 19 }, economy: { tokens: 1, got: 100 }, wide: { tokens: 1, got: 90 }, panel: { tokens: 3, got: 41 } },
  stories: [war, chips, copper, stale],
}
const feed = { multiSourceStories: [war, copper], nicheStories: [chips, bank] }

test('each query is told by what it gave, and by what only it had', () => {
  // The selector gives a pick another title, and the enrichment more sources.
  const selection = { stories: [{ ...war, title: 'Another title', via: undefined }, { ...chips, sources: [...chips.sources, { name: 'More', url: 'https://more.example' }] }, bank] }
  const s = supplyOf({ api, rss: { stories: [bank] }, feed, selection }, NOW)
  assert.deepEqual(s?.queries.events, { tokens: 5, got: 50, stories: 1, pool: 1, picked: 1, first: 1 })
  assert.deepEqual(s?.queries.reader, { tokens: 1, got: 100, stories: 1, pool: 1, picked: 1, first: 0 }, 'the event had it before')
  assert.deepEqual(s?.queries.economy, { tokens: 1, got: 100, stories: 2, pool: 1, picked: 0, first: 0 })
  assert.deepEqual(s?.queries.rss, { tokens: 0, got: 1, stories: 1, pool: 1, picked: 1, first: 1 })
  assert.deepEqual(s?.picks.map((p) => [p.slug, p.category, p.sources, p.hours, p.via]), [
    ['2027-01-02-war', 'politics', 3, 2, ['events', 'reader', 'panel']],
    ['2027-01-02-chips', 'tech', 2, 5, ['tech']],
    ['2027-01-02-bank', 'economy', 1, 3, ['rss']],
  ])
  assert.deepEqual(s?.pool, {
    politics: { stories: 1, several: 1, hours: 2 },
    economy: { stories: 2, several: 1, hours: 6 },
    tech: { stories: 1, several: 0, hours: 5 },
  })
})

test('a cycle without the paid feed, or that chose nothing, still has its pool', () => {
  const s = supplyOf({ api: null, rss: { stories: [bank] }, feed: { multiSourceStories: [], nicheStories: [bank] }, selection: null }, NOW)
  assert.deepEqual(s?.picks, [])
  assert.deepEqual(Object.keys(s?.queries ?? {}), ['rss'])
  assert.equal(supplyOf({ api, rss: null, feed: null, selection: null }, NOW), null, 'no pool, nothing to tell')
})

test('a pick that is in no list is kept, and says that nobody knows where it came from', () => {
  const s = supplyOf({ api, rss: null, feed, selection: [{ title: 'Invented', suggestedSlug: 'x', category: 'tech' }] }, NOW)
  assert.deepEqual(s?.picks, [{ slug: 'x', category: 'tech', sources: 0, hours: null, coverage: null, via: [] }])
})

test('the middle of a list, and its groups', () => {
  assert.equal(median([3, 1, 2]), 2)
  assert.equal(median([4, 1, 2, 3]), 2.5)
  assert.equal(median([]), null)
  assert.deepEqual(grouped(['aa', 'b', 'cc'], (s) => String(s.length)), [['2', ['aa', 'cc']], ['1', ['b']]])
})
