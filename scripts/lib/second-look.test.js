// Run: node --test scripts/lib/second-look.test.js
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PANEL_CALLS, SECOND_LOOK_CALLS, alsoReported, loneStories, sameCopy, secondLook } from './second-look.js'

const NOW = Date.parse('2027-01-01T14:00:00Z')
const TITLE = 'Two tankers burn off Hormuz as three sailors go missing'
const words = (/** @type {string} */ seed, n = 120) => Array.from({ length: n }, (_, i) => `${seed}${i}`).join(' ')

/** An article as NewsAPI returns one. */
const article = (outlet, { title = TITLE, country = 'India', at = '2027-01-01T09:00:00Z', body = `Tankers burn off Hormuz, and sailors are missing. ${words(outlet)}` } = {}) => ({
  uri: outlet, title, body, url: `https://${outlet.toLowerCase()}.example/hormuz`, dateTimePub: at, sentiment: -0.4,
  source: { title: outlet, location: { type: 'country', label: { eng: country } }, ranking: { importanceRank: 5000 } },
})
/** @param {any} [more] @returns {any} */
const pick = (more = {}) => ({
  title: TITLE, suggestedSlug: '2027-01-01-hormuz-tankers', eventUri: 'eng-1', eventCoverage: null,
  sources: [{ name: 'The National', url: 'https://thenational.example/hormuz', country: 'AE', body: `Tankers burn off Hormuz. ${words('national')}`, sentiment: 0.1 }], ...more,
})

test('the calls after the selection come out of the cycle\'s own, never on top', () => {
  assert.equal(PANEL_CALLS, 5)
  assert.ok(SECOND_LOOK_CALLS > 0 && SECOND_LOOK_CALLS < PANEL_CALLS)
})

test('a call goes to a pick with one source and a known event, the most widely reported first', () => {
  const many = { ...pick(), sources: [{}, {}] }
  const picks = [pick({ title: 'a' }), pick({ title: 'b', eventCoverage: 89 }), pick({ title: 'c', eventUri: null }), many, pick({ title: 'd', eventCoverage: 73 })]
  assert.deepEqual(loneStories(picks, 2).map((e) => e.title), ['b', 'd'])
  assert.deepEqual(loneStories(picks, 9).map((e) => e.title), ['b', 'd', 'a'])
})

test('only today\'s reports of the same thing, in their own words, one an outlet', () => {
  const agency = article('Mint')
  const added = alsoReported(pick(), [
    article('The National'),
    article('Dawn', { country: 'Pakistan' }),
    agency,
    { ...agency, uri: 'copy', url: 'https://copy.example/x', source: { ...agency.source, title: 'Copy' } },
    article('Economic Times', { title: 'Sensex ends the year higher', body: `Shares rose in Mumbai. ${words('shares')}` }),
    article('Old', { at: '2026-12-30T09:00:00Z' }),
    article('Teaser', { body: 'Two tankers burn off Hormuz.' }),
  ], NOW)
  assert.deepEqual(added.map((s) => s.name).sort(), ['Dawn', 'Mint'])
  assert.ok(added.every((s) => s.url && s.body.length > 400 && s.country))
})

test('a story ends with five outlets at most, its own first', async () => {
  const entry = pick()
  const names = ['Dawn', 'Mint', 'Rappler', 'Haaretz', 'Caixin', 'Folha']
  const out = await secondLook([entry], async () => names.map((n, i) => article(n, { country: ['Pakistan', 'India', 'Philippines', 'Israel', 'China', 'Brazil'][i] })), NOW)
  assert.equal(entry.sources.length, 5)
  assert.equal(entry.sources[0].name, 'The National')
  assert.equal(entry.sentimentDivergence, 0.5)
  assert.equal(out[0].added.length, 4)
})

test('a call that fails costs that story its other outlets and nothing else', async () => {
  const [a, b] = [pick({ eventUri: 'bad' }), pick({ eventUri: 'good' })]
  const out = await secondLook([a, b], async (uri) => {
    if (uri === 'bad') throw new Error('NewsAPI.ai event/getEvent 429')
    return [article('Dawn', { country: 'Pakistan' })]
  }, NOW)
  assert.deepEqual(out.map((l) => [l.added.length, l.error]), [[0, 'NewsAPI.ai event/getEvent 429'], [1, undefined]])
  assert.equal(a.sources.length, 1)
  assert.equal(b.sources.length, 2)
})

test('one agency\'s copy is one report, whoever carries it', () => {
  const copy = words('reuters')
  assert.ok(sameCopy(copy, `LONDON, Reuters. ${copy} More at the site.`))
  assert.ok(!sameCopy(copy, words('afp')))
  assert.ok(!sameCopy('', ''))
})
