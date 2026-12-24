// The archive: an article as it is read back, the subjects it is about, the
// stories it follows from, and the pages made of all three.

import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { headlineSpot } from '../build/explore-page.js'
import { barsHtml, monthAxisHtml } from '../build/pulse-html.js'
import { storyThreadJson } from '../build/story-thread.js'
import { archiveStory, readArchive } from './archive.js'
import { ROOT } from './paths.js'
import { burst, byWeek, distinct, peakOf, rising, weekStart, weeksBetween, WEEK_MS } from './pulse.js'
import { linkStories, threadOf } from './story-links.js'
import { indexSubjects, nameMatcher, subjectId, subjectLabel } from './subjects.js'

const DAY = 86_400_000

/** A story with only what a test is about. */
const story = (slug, over = {}) => ({
  slug,
  day: slug.slice(0, 10),
  t: Date.parse(slug.slice(0, 10)),
  title: 'A Headline',
  blocks: [],
  category: 'politics',
  location: '',
  lat: null,
  lng: null,
  sources: [],
  concepts: [],
  countries: [],
  corrections: [],
  coverage: 0,
  divergence: null,
  ...over,
})

test('an article is read back as plain paragraphs, its countries and its day', () => {
  const s = archiveStory({
    slug: '2026-04-02-a-river',
    meta: { title: 'A River Rises', date: '2026-04-01T22:10:00Z', category: 'science', location: 'Hanoi', concepts: ['Floods', { label: 'Red River' }] },
    body: 'Hanoi — The river rose **two** metres.\n\nOfficials in [Vietnam](country:vn) and [Laos](country:LA) disagreed.',
  })
  assert.equal(s.day, '2026-04-02', 'the day is the slug’s, which an old link can be answered from')
  assert.equal(new Date(s.t).toISOString().slice(0, 10), '2026-04-01')
  assert.deepEqual(s.blocks[0], 'The river rose two metres.')
  assert.doesNotMatch(s.blocks.join(' '), /country:|\*\*/)
  assert.deepEqual(s.countries, ['VN', 'LA'])
  assert.deepEqual(s.concepts, ['Floods', 'Red River'])
})

test('a count that belongs to no one event is no count', () => {
  const dir = mkdtempSync(join(tmpdir(), 'archive-'))
  try {
    const write = (n, coverage) =>
      writeFileSync(join(dir, `2026-05-01-story-${n}.md`), `---\ntitle: "Story ${n}"\ndate: 2026-05-01T0${n % 10}:00:00Z\ncategory: politics\neventCoverage: ${coverage}\n---\n\nText.\n`)
    for (let n = 10; n < 35; n++) write(n, 268)
    write(40, 157957)
    write(41, 212)
    writeFileSync(join(dir, '2026-05-01-broken.md'), 'no frontmatter at all')
    const { stories, unreadable } = readArchive(dir)
    assert.deepEqual(unreadable, ['2026-05-01-broken.md'], 'one bad file is named and costs nothing else')
    const of = (n) => stories.find((s) => s.slug.endsWith(`story-${n}`)).coverage
    assert.equal(of(10), 0)
    assert.equal(of(40), 0)
    assert.equal(of(41), 212)
  } finally {
    rmSync(dir, { recursive: true })
  }
})

test('one subject has one name and one address', () => {
  assert.equal(subjectLabel('Supreme Court of the United States'), 'US Supreme Court')
  assert.equal(subjectLabel('Solana (blockchain platform)'), 'Solana')
  assert.equal(subjectId('Aleksandar Vučić'), 'aleksandar-vucic')
  assert.equal(subjectId("People's Bank of China"), 'peoples-bank-of-china')
})

test('a name is found by its capital, and a headline’s capitals are not names', () => {
  const find = nameMatcher([['Meta', 'meta'], ['OpenAI', 'openai'], ['Strait of Hormuz', 'hormuz']])
  const found = (title, ...blocks) => [...find(title, blocks)].sort()
  assert.deepEqual(found('Meta Analysis Published', 'A meta analysis.'), [])
  assert.deepEqual(found('A Fine', 'Brussels fined Meta’s ad arm.'), ['meta'])
  assert.deepEqual(found('OpenAI Files', ''), ['openai'])
  assert.deepEqual(found('Strait of Hormuz Reopens', ''), ['hormuz'])
})

test('a subject has a page from the stories asked for, and a country is never one', () => {
  const stories = [1, 2, 3, 4].map((n) => story(`2026-04-0${n}-s`, { concepts: ['Tankers', 'Iran', n < 3 ? 'Rare thing' : 'Tanker'] }))
  const { subjects, countries, byStory } = indexSubjects(stories, {
    countryNames: new Map([['Iran', 'IR']]),
    countryLabel: () => 'Iran',
    hasCountryPage: (iso) => iso === 'IR',
    minStories: 4,
  })
  assert.ok(!subjects.has('iran') && !subjects.has('rare-thing'))
  assert.equal(countries.get('IR').stories.length, 4)
  assert.equal(byStory.get('2026-04-01-s').at(-1).href, '/country/IR', 'countries come after the subjects')
})

test('a thread is steps of one matter, days apart, and no other matter', () => {
  const dam = (day, title, more) =>
    story(`2026-${day}`, {
      title,
      blocks: [`Engineers at the Karun reservoir dam said the spillway ${more}.`, 'Khuzestan farmers downstream lost their orchards.'],
      concepts: ['Karun', 'Dams', 'Khuzestan'],
      countries: ['IR'],
    })
  const noise = Array.from({ length: 60 }, (_, i) =>
    story(`2026-0${4 + (i % 3)}-${String(10 + (i % 18))}-n${i}`, {
      title: `Bank Number ${i} Reports`,
      blocks: [`Quarterly profit at lender ${i} grew while deposits word${i} fell.`],
      concepts: [`Bank ${i}`],
      countries: ['US'],
    }),
  )
  const stories = [
    dam('04-02-crack', 'Karun Dam Cracks', 'cracked'),
    dam('05-10-drain', 'Karun Reservoir Drained', 'was drained'),
    dam('05-10-again', 'Karun Dam Emptied Overnight', 'was emptied'),
    dam('06-20-trial', 'Karun Dam Engineers Tried', 'was their fault'),
    ...noise,
  ].sort((a, b) => a.t - b.t)
  const { neighbours } = linkStories(stories, (slug) =>
    (stories.find((s) => s.slug === slug)?.concepts ?? []).map((label) => ({ id: subjectId(label), label, kind: 'subject' })),
  )
  const now = Date.parse('2026-05-10')
  const { before, since } = threadOf(neighbours('2026-05-10-drain'), now)
  assert.deepEqual(before.map((s) => s.slug), ['2026-04-02-crack'])
  assert.deepEqual(since.map((s) => s.slug), ['2026-06-20-trial'], 'the same day’s second report is not a step')
  for (const s of noise) assert.ok(![...before, ...since].includes(s))
})

test('a thread row has a place only where the map can draw a line to it', () => {
  const story = (slug, location, lng, lat, subject) => ({ slug, title: slug, day: '2026-12-01', t: 0, location, lng, lat, subject })
  const all = [
    story('open', 'Jazan', 42.55, 16.89, 'houthis'),
    story('town', 'Sanaa', 44.2, 15.35, 'houthis'),
    story('country', 'Yemen', 47.5, 15.9, 'houthis'), // the middle of a desert
    story('stranger', 'Leeds', -1.55, 53.8, 'nurses'), // paired by its words alone
    story('nowhere', 'Atlantis', null, null, 'houthis'),
  ]
  const bySlug = new Map(all.map((s) => [s.slug, s]))
  /** Only what a thread asks of an archive. @type {any} */
  const archive = {
    bySlug,
    threadFor: (slug) => ({ before: all.filter((s) => s.slug !== slug), since: [] }),
    subjectsOf: (slug) => [{ id: bySlug.get(slug).subject, label: '', kind: 'subject' }],
    hrefOf: (s) => `/a/${s.slug}`,
    place: (location) => location,
    isCountry: (location) => location === 'Yemen',
  }
  const rows = storyThreadJson(archive, 'open').thread.before
  assert.deepEqual(rows.map((r) => r.slug), ['town', 'country', 'stranger', 'nowhere'], 'every row is still told')
  assert.deepEqual(rows.filter((r) => 'at' in r).map((r) => [r.slug, r.at, r.loc]), [['town', [44.2, 15.35], 'Sanaa']])
})

test('weeks run Monday to Sunday and hold every story once', () => {
  const monday = Date.parse('2026-03-09')
  assert.equal(weekStart(Date.parse('2026-03-15T23:59:00Z')), monday)
  const weeks = weeksBetween(Date.parse('2026-03-10'), Date.parse('2026-04-01'))
  assert.deepEqual(weeks, [0, 1, 2, 3].map((n) => monday + n * WEEK_MS))
  const sets = byWeek([story('2026-03-15-a'), story('2026-03-16-b'), story('2026-04-01-c')], weeks)
  assert.deepEqual(sets.map((s) => s.length), [1, 1, 0, 1])
  // A chart of the last year is asked with stories from before it.
  assert.deepEqual(byWeek([story('2026-03-10-a'), story('2026-03-30-b')], weeks.slice(-1)).map((s) => s.length), [1])
})

test('what came and went, what never left, and what is rising', () => {
  const even = Array(42).fill(5)
  assert.ok(burst(even) < 0.15)
  assert.ok(burst(even.map((_, i) => (i > 10 && i < 15 ? 9 : 0))) === 1)
  assert.equal(peakOf([1, 4, 2, 4]), 3, 'the later of two equal weeks')
  const now = Date.parse('2026-06-30')
  const at = (days) => ({ t: now - days * DAY })
  assert.ok(rising([at(100), at(60), at(3), at(2), at(1)], now).lift > 5)
  assert.ok(rising(Array.from({ length: 100 }, (_, i) => at(100 - i)), now).lift < 1.5)
  const set = (...slugs) => ({ stories: slugs.map((slug) => ({ slug })) })
  const [orban, magyar, ebola] = [set('a', 'b', 'c'), set('a', 'b', 'd'), set('x', 'y')]
  assert.deepEqual(distinct([orban, magyar, ebola], 3), [orban, ebola])
})

test('the busiest week is the marked one and the months stand at their weeks', () => {
  assert.equal((barsHtml([0, 2, 4]).match(/class="peak"/g) ?? []).length, 1)
  assert.match(barsHtml([0, 2, 4]), /^<i><\/i><i style="--h:0\.5"><\/i><i class="peak" style="--h:1"><\/i>$/)
  const axis = monthAxisHtml(weeksBetween(Date.parse('2026-12-07'), Date.parse('2027-02-10')))
  assert.match(axis, />Dec<.*>2027<.*>Feb</, 'January is the year')
})

test('a headline stands on the side it can be read on', () => {
  const quiet = [0, 0, 0, 0, 0, 0]
  assert.deepEqual(headlineSpot([9, 1, ...quiet], 0, 5), { before: false, week: 0, clear: true })
  assert.deepEqual(headlineSpot([...quiet, 1, 9], 7, 5), { before: true, week: 7, clear: true })
  // Past the tall bar beside the peak, never through it.
  assert.deepEqual(headlineSpot([9, 8, ...quiet], 0, 5), { before: false, week: 1, clear: true })
  assert.equal(headlineSpot([5, 0, 5, 9, 5, 0, 5], 3, 3).clear, false)
})

// --- The built pages ---

const DIST = join(ROOT, 'dist')
const built = existsSync(join(DIST, 'explore.html')) && existsSync(join(DIST, 'day'))

test('every address the archive prints is a page, and every anchor is on it', { skip: !built && 'dist not built' }, () => {
  const ids = new Map()
  const idsOf = (file) => {
    if (!ids.has(file)) ids.set(file, new Set([...readFileSync(file, 'utf8').matchAll(/ id="([^"]+)"/g)].map((m) => m[1])))
    return ids.get(file)
  }
  const some = (dir, n) => readdirSync(join(DIST, dir)).filter((f) => f.endsWith('.html')).filter((_, i, all) => i % Math.ceil(all.length / n) === 0).map((f) => join(dir, f))
  const bad = []
  for (const page of ['explore.html', 'subjects.html', ...some('t', 60), ...some('day', 30), ...some('a', 60), ...some('country', 20)]) {
    const html = readFileSync(join(DIST, page), 'utf8')
    for (const [, raw] of html.matchAll(/href="(\/(?:t|day|a|country|explore|subjects)\b[^"]*)"/g)) {
      const [path, hash] = decodeURIComponent(raw).split('#')
      const file = join(DIST, `${path}.html`)
      if (!existsSync(file)) bad.push(`${page} -> ${path}`)
      else if (hash && !idsOf(file).has(hash)) bad.push(`${page} -> ${raw}`)
    }
  }
  assert.deepEqual(bad.slice(0, 10), [])
})

test('an article’s address outlives its page: the day it names has it', { skip: !built && 'dist not built' }, async () => {
  const day = readdirSync(join(DIST, 'day')).sort()[20]
  const html = readFileSync(join(DIST, 'day', day), 'utf8')
  const slug = html.match(/<article class="day-story" id="([^"]+)"/)[1]
  assert.equal(`${slug.slice(0, 10)}.html`, day)

  // The 404 page's script, run as the browser runs it.
  const run = async (pathname, res) => {
    const went = []
    const asked = []
    const location = { pathname, replace: (to) => went.push(to) }
    const fetch = async (url) => {
      asked.push(url)
      return res
    }
    new Function('location', 'fetch', readFileSync(join(ROOT, 'public', 'archive-redirect.js'), 'utf8'))(location, fetch)
    await new Promise((done) => setImmediate(done))
    return { went, asked }
  }
  const found = { ok: true, text: async () => html }
  assert.deepEqual((await run(`/a/${slug}`, found)).went, [`/day/${slug.slice(0, 10)}#${slug}`])
  assert.deepEqual((await run(`/s/${slug}`, found)).went, [`/day/${slug.slice(0, 10)}#${slug}`])
  assert.deepEqual((await run(`/a/${slug.slice(0, 10)}-never-was`, found)).went, [], 'no such story is still a 404')
  assert.deepEqual((await run('/about/nothing', found)).asked, [], 'and any other address asks for nothing')
})
