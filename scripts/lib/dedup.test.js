// Run: node --test scripts/lib/dedup.test.js
//
// Pins the recap-detection layer added 2026-05-02 after the audit found
// 31 niche-only articles that recapped events covered 2-10 days earlier
// by major outlets — a pattern the slug-fuzzy layer kept missing because
// niche outlets reword headlines and slug truncation drops endings.
import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RSS_SOURCES } from './rss-sources.js'
import {
  loadRecentArticles,
  normalizeUrl,
  titleWords,
  buildTitleSets,
  recapMatch,
  fuzzyMatch,
  buildWordSets,
  wouldDedup,
  dedupSelection,
  coveredLabels,
  isThin,
  NICHE_SOURCES,
  THIN_BODY,
} from './dedup.js'

// Helper: build a story object the way merge-feeds.js produces them.
function story(title, sources, suggestedSlug = '') {
  return { title, suggestedSlug, sources: sources.map(name => ({ name })) }
}

// --- titleWords sanity ---
test('titleWords filters short words and stop-list', () => {
  const w = titleWords('Israel Encircles Bint Jbeil, Stalls in Lebanon')
  assert.ok(w.has('israel'))
  assert.ok(w.has('encircles'))
  assert.ok(w.has('bint'))
  assert.ok(w.has('jbeil'))
  assert.ok(w.has('stalls'))
  assert.ok(w.has('lebanon'))
  assert.ok(!w.has('in'))   // length 2, dropped
  assert.ok(!w.has('with')) // stop-list
})

// --- recap pin: known-recap pairs from 2026-05-02 audit ---
// Each pair is a real niche-source article we shipped 2-10 days after
// covering (or seeing) the same event from a major outlet. The recap
// layer must catch every one of these.
const KNOWN_RECAPS = [
  ['Disney Kills $1B OpenAI Deal',                    'OpenAI Kills Sora, Disney Exits'],
  ['Meta Drops Instagram DM Encryption',              'Meta Strips Instagram Encryption'],
  ['Israel Kills 3 Journalists in Lebanon',           'Israel Kills 3 Lebanese Journalists'],
  ['Iran Rejects Trump Ceasefire Deadline',           'Iran Rejects US Ceasefire Framework'],
  ['Iran Rejects US Ceasefire Framework',             'Iran Rejects US Ceasefire Plan'],
  ['Iran Rejects Temporary Ceasefire Offer',          'Iran Rejects US Ceasefire Framework'],
  ['Israel Encircles Bint Jbeil, Stalls',             'Israel Encircles Bint Jbeil'],
  ['FAA Drops Drone Penalties Near ICE',              'FAA Drops ICE Drone Penalties'],
  ['Syria Arrests Tadamon Massacre Perpetrator',      'Syria Arrests Tadamon Ringleader'],
  ['Tinder Plans AI Camera Roll Scan',                'Tinder Plans AI Camera Scan'],
  ['Anti-Porn App Exposed Users',                     'Anti-Porn App Left Users Exposed'],
  ['Democrats Delay Iran War Vote',                   'Democrats Force Iran War Vote'],
  ['Japan Deploys Missiles Near China',               'Japan Missiles Reach China Coast'],
  ['Israel Kills 88 Lebanon Medics',                  'Israel Kills 13 Lebanon Security'],
]

test('recapMatch catches niche-source recaps from 2026-05-02 audit', () => {
  const misses = []
  for (const [niche, prior] of KNOWN_RECAPS) {
    const sets = buildTitleSets([{ slug: 'prior', title: prior }])
    if (!recapMatch(niche, sets)) misses.push(`"${niche}" vs "${prior}"`)
  }
  assert.deepEqual(misses, [], `recap pairs not caught:\n  ${misses.join('\n  ')}`)
})

// --- counter-examples: must NOT match (different events, theme overlap only) ---
const SHOULD_NOT_MATCH = [
  // Place + topic only — different events.
  ['Iran Parliament Speaker Quits',          'Iran Nuclear Talks Resume'],
  ['Russia Drone Strike Kyiv',               'Ukraine Refinery Hit'],
  ['Egypt Detains 5 Activists',              'Egypt Power Grid Outage'],
  // Real audit-period false-positive guards: themes share 'iran'/'lebanon'
  // but the events are distinct.
  ['Lebanon Currency Slumps Again',          'Lebanon Election Postponed'],
  ['Gaza Aid Convoy Reaches Border',         'Gaza Hospital Strike Kills 12'],
]

test('recapMatch does not conflate different events sharing a region', () => {
  const flagged = []
  for (const [a, b] of SHOULD_NOT_MATCH) {
    const sets = buildTitleSets([{ slug: 'b', title: b }])
    const m = recapMatch(a, sets)
    if (m) flagged.push(`"${a}" ~ "${b}"`)
  }
  assert.deepEqual(flagged, [], `false-positive recap matches:\n  ${flagged.join('\n  ')}`)
})

// --- wouldDedup wiring: recap layer fires only for niche-only stories ---
test('wouldDedup recap layer fires only when sources are all niche', () => {
  const ctx = {
    recentSlugs: [],
    ledgerEventUris: new Map(),
    recentWordSets: [],
    recentTitleSets: buildTitleSets([{ slug: 'prior-art', title: 'Israel Encircles Bint Jbeil' }]),
    ledgerLabelSets: [],
  }
  // Niche-only → recap fires.
  const niche = story('Israel Encircles Bint Jbeil, Stalls', ['Mada Masr'], 'foo')
  const r1 = wouldDedup(niche, ctx)
  assert.equal(r1.deduped, true)
  assert.equal(r1.reason, 'recap')

  // Multi-source against an *undated* title set → no match: the all-outlet
  // check below only counts titles it can place inside its 72h window.
  const multi = story('Israel Encircles Bint Jbeil, Stalls', ['Reuters', 'BBC'], 'foo')
  const r2 = wouldDedup(multi, ctx)
  assert.equal(r2.deduped, false)
})

// Changed 2026-09-25. Multi-source stories were exempt from the title layer on
// the theory that major outlets confirm timeliness; in practice the same event
// came back under a new eventUri and ran again ("Xi Visits Washington" twice).
test('wouldDedup title layer covers every outlet, but only over 72h', () => {
  const hoursAgo = (h) => Date.now() - h * 3600 * 1000
  const ctxAt = (h) => ({
    recentSlugs: [],
    ledgerEventUris: new Map(),
    recentWordSets: [],
    recentTitleSets: buildTitleSets([{ slug: 'prior', title: 'Israel Encircles Bint Jbeil', date: hoursAgo(h) }]),
    ledgerLabelSets: [],
  })
  const multi = story('Israel Encircles Bint Jbeil, Stalls', ['Reuters', 'BBC'], 'foo')
  const recent = wouldDedup(multi, ctxAt(20))
  assert.equal(recent.deduped, true)
  assert.equal(recent.reason, 'recap')
  // Five days on, the same words are a running story's next development.
  assert.equal(wouldDedup(multi, ctxAt(120)).deduped, false)
})

// Changed 2026-11-20. The 14:00 cycle wrote Huawei's OSTA launch a second time
// off Zhidx's Chinese headline, 55 hours after TechNode's: the title gave
// `titleWords` nothing and the slug window is 48 hours.
test('a headline in another script is matched by the selector slug, over 72h only', () => {
  const hoursAgo = (h) => Date.now() - h * 3600 * 1000
  const ctxAt = (h) => ({
    recentSlugs: [],
    ledgerEventUris: new Map(),
    recentWordSets: [],
    recentTitleSets: buildTitleSets([{ slug: '2026-11-18-huawei-osta-ai-phone-kirin-9030s', title: 'Huawei Launches OSTA Brand', date: hoursAgo(h) }]),
    ledgerLabelSets: [],
  })
  const zhidx = story('AI时代，华为要再造一个“荣耀”！首款鸿蒙AI手机来了', ['Zhidx'], '2099-01-01-huawei-osta-sub-brand-harmonyos-ai-phone')
  assert.deepEqual(wouldDedup(zhidx, ctxAt(55)), { deduped: true, reason: 'recap', match: '2026-11-18-huawei-osta-ai-phone-kirin-9030s' })
  assert.equal(wouldDedup(zhidx, ctxAt(100)).deduped, false, 'past 72h a slug match is a running story')
  // A headline with words of its own is matched on them, never on its slug.
  const english = story('Huawei shows a foldable at MWC', ['Zhidx'], '2099-01-01-huawei-osta-sub-brand-harmonyos-ai-phone')
  assert.equal(wouldDedup(english, ctxAt(55)).deduped, false)
})

// --- ledger labels, changed 2026-10-09 --------------------------------------
// The three ledger stories whose labels removed a feed story between 09-30 and
// 10-09, as the ledger held them. Only the third had an article: the writer
// skipped the first and the validator moved the second aside.
const LEDGER = [
  {
    id: 'outer-solar-system-terminal-instability-sun-death-study',
    label: 'Our Solar System Is Terminally Unstable and Will Be Completely Destroyed, Study Finds',
    firstSeen: '2026-10-03T14:05:21.467Z',
    articles: ['2026-10-03-outer-solar-system-terminal-instability-sun-death-study'],
  },
  {
    id: 'sharing-ai-progress-in-mathematics',
    label: 'Sharing AI progress in mathematics',
    firstSeen: '2026-10-07T05:03:50.109Z',
    articles: ['2026-10-06-sharing-ai-progress-in-mathematics'],
  },
  {
    id: 'trump-bars-microsoft-from-us-green-card-scheme',
    label: 'Trump bars Microsoft from US green card scheme',
    firstSeen: '2026-10-08T18:08:56.751Z',
    articles: ['2026-10-08-trump-bars-microsoft-from-us-green-card-scheme'],
  },
]
// The feed stories they removed, under slugs no article has: layer 1 looks on disk.
const SOLAR = story('Our Solar System Is Terminally Unstable and Will Be Completely Destroyed, Study Finds', ['404 Media'], '2099-01-01-fixture-solar-system')
const MATHS = story('Sharing AI progress in mathematics', ['Hacker News'], '2099-01-01-fixture-mathematics')
const MICROSOFT = story('Trump administration is suspending Microsoft from a green card program', ['Hacker News'], '2099-01-01-fixture-green-card')
const ctxWithLabels = (published) => ({
  recentSlugs: [],
  ledgerEventUris: new Map(),
  recentWordSets: [],
  recentTitleSets: [],
  ledgerLabelSets: buildTitleSets(coveredLabels(LEDGER, new Set(published), Date.parse('2026-09-25T00:00:00Z'))),
})

test('a pick that never became an article does not block its story by its ledger label', () => {
  const ctx = ctxWithLabels(['2026-10-08-trump-bars-microsoft-from-us-green-card-scheme'])
  assert.equal(wouldDedup(SOLAR, ctx).deduped, false, 'the writer skipped it: nothing was published')
  assert.equal(wouldDedup(MATHS, ctx).deduped, false, 'the validator moved it aside: nothing was published')
  assert.deepEqual(wouldDedup(MICROSOFT, ctx), { deduped: true, reason: 'recap', match: 'trump-bars-microsoft-from-us-green-card-scheme' })
})

test('a ledger label still blocks its story once the article is on disk', () => {
  const ctx = ctxWithLabels(LEDGER.flatMap((s) => s.articles))
  assert.deepEqual(wouldDedup(SOLAR, ctx), { deduped: true, reason: 'recap', match: 'outer-solar-system-terminal-instability-sun-death-study' })
  assert.deepEqual(wouldDedup(MATHS, ctx), { deduped: true, reason: 'recap', match: 'sharing-ai-progress-in-mathematics' })
})

test('coveredLabels keeps the window and drops a story with no label', () => {
  const all = new Set(LEDGER.flatMap((s) => s.articles))
  assert.deepEqual(
    coveredLabels(LEDGER, all, Date.parse('2026-10-05T00:00:00Z')).map((l) => l.slug),
    ['sharing-ai-progress-in-mathematics', 'trump-bars-microsoft-from-us-green-card-scheme'],
  )
  assert.deepEqual(coveredLabels([{ id: 'x', firstSeen: '2026-10-08T00:00:00Z', articles: ['a'] }, { id: 'y', label: 'Y', firstSeen: '2026-10-08T00:00:00Z' }], new Set(['a']), 0), [])
})

// --- the corpus the layers match against, changed 2026-10-09 ----------------
test('a corpus that cannot be read is an error, not an empty one', (t) => {
  // It returned [], and with nothing published to match against the prefilter
  // called every story new.
  t.mock.method(console, 'error', () => {})
  assert.throws(() => loadRecentArticles(48 * 3600 * 1000, join(tmpdir(), 'no-articles-directory-here')), /ENOENT/)
})

test('one article that cannot be read is left out, and the rest still match', (t) => {
  const said = t.mock.method(console, 'error', () => {})
  const dir = mkdtempSync(join(tmpdir(), 'dedup-corpus-'))
  try {
    const today = new Date().toISOString()
    writeFileSync(join(dir, `${today.slice(0, 10)}-kramatorsk-bus-attack.md`), `---\ntitle: "Kramatorsk Bus Attack"\ndate: "${today}"\nsources:\n  - name: "Example"\n    url: "https://example.org/kramatorsk/"\n---\n\nBody.\n`)
    mkdirSync(join(dir, `${today.slice(0, 10)}-a-directory-not-an-article.md`))
    const articles = loadRecentArticles(48 * 3600 * 1000, dir)
    assert.deepEqual(articles.map((a) => [a.slug, a.title, a.urls]), [[`${today.slice(0, 10)}-kramatorsk-bus-attack`, 'Kramatorsk Bus Attack', ['example.org/kramatorsk']]])
    assert.equal(said.mock.callCount(), 1)
    assert.match(said.mock.calls[0].arguments[0], /a-directory-not-an-article\.md cannot be read/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('NICHE_SOURCES list is non-empty and matches RSS source names', () => {
  // Sanity: the list is the gating mechanism; if it's empty, recap is
  // effectively disabled.
  assert.ok(NICHE_SOURCES.size >= 20, 'expected ≥20 niche sources')
  assert.ok(NICHE_SOURCES.has('Drop Site News'))
  assert.ok(NICHE_SOURCES.has('404 Media'))
  assert.ok(NICHE_SOURCES.has('Mada Masr'))
  // Major wires must NOT be in the niche set, otherwise we'd dedup
  // legitimate breaking news.
  assert.ok(!NICHE_SOURCES.has('Reuters'))
  assert.ok(!NICHE_SOURCES.has('BBC'))
  assert.ok(!NICHE_SOURCES.has('Al Jazeera'))
})

// `NICHE_SOURCES` said it "must mirror SOURCES in scripts/fetch-news.js", and
// this test held it there by reading that script as text, which ran when
// imported. It is made from the table the fetcher polls now. A feed in one and
// not the other was a source whose recaps are never checked, or a wire treated
// as niche. Hacker News is fetched through Algolia, not from the list.
test('NICHE_SOURCES is exactly the RSS feeds fetch-news.js polls, plus Hacker News', () => {
  const polled = RSS_SOURCES.map((s) => s.name)
  assert.ok(polled.length >= 20)
  assert.deepEqual([...NICHE_SOURCES].sort(), [...polled, 'Hacker News'].sort())
})

// --- regression guard: existing slug-fuzzy behavior unchanged ---
test('slug-fuzzy thresholds are unchanged (no regression)', () => {
  const sets = buildWordSets([
    '2026-04-17-india-tapentadol-west-africa-opioid-pipeline',
  ])
  // Existing pin from corpus.test.js — must still match.
  assert.equal(
    fuzzyMatch('2026-04-19-bellingcat-tapentadol-india-west-africa-opioid-pipeline', sets),
    '2026-04-17-india-tapentadol-west-africa-opioid-pipeline'
  )
})

// --- arc words, added 2026-09-26 ---------------------------------------------
// The 14:04 cycle dropped "Trump rejects Iran's 7-day plan", the selector's
// lead politics pick, as a copy of the previous day's proposal story: the two
// slugs shared iran/day/hormuz and nothing else. `iran` was in 7 of that
// window's slugs, so it is not evidence. A rewrite of the same story keeps
// matching on the words the arc does not share.
test('slug-fuzzy does not match a follow-up on running-story words alone', () => {
  const sets = buildWordSets([
    '2026-09-25-iran-7-day-ceasefire-proposal-hormuz',
    '2026-09-25-araghchi-un-gulf-states-bases-responsibility-iran-war',
    '2026-09-24-iran-drone-strike-kuwait-refinery',
    '2026-09-24-iraq-iran-gas-waiver-lapses',
    '2026-09-23-iran-rial-record-low-sanctions',
    '2026-09-23-pezeshkian-iran-iaea-inspectors-offer',
  ])
  assert.equal(fuzzyMatch('2026-09-26-trump-rejects-iran-seven-day-hormuz-plan-strikes-after-midterms', sets), null)
  assert.equal(fuzzyMatch('2026-09-25-brent-whipsaw-houthi-missiles-iran-hormuz-proposal', sets), null)
  assert.equal(
    fuzzyMatch('2026-09-26-iran-seven-day-ceasefire-proposal-hormuz-reopening', sets),
    '2026-09-25-iran-7-day-ceasefire-proposal-hormuz',
  )
})

test('a story is thin when no source carries THIN_BODY characters', () => {
  assert.equal(isThin({ sources: [{ body: 'x'.repeat(307) }] }), true)
  assert.equal(isThin({ sources: [{ body: 'x'.repeat(307) }, { body: 'x'.repeat(THIN_BODY) }] }), false)
  assert.equal(isThin({ sources: [] }), true)
  assert.equal(isThin({}), true)
})

// --- URL layer, added 2026-08-30 -------------------------------------------
// The slug, title and eventUri layers all compare *descriptions* of a story, so
// the same wire piece written up twice under different headlines slipped all of
// them. Running this layer over the live 14-day corpus found 28 such pairs
// already published — e.g. one Rest of World piece filed as both
// "china-robotics-component-ban-substitution-assumption" and
// "us-china-robotics-parts-ban-actuator-lead-times-startup-cost".
test('same source URL is caught even when slug and title share nothing', () => {
  const ctx = {
    recentSlugs: [],
    ledgerEventUris: new Map(),
    recentWordSets: [],
    recentTitleSets: [],
    ledgerLabelSets: [],
    recentUrls: new Map([
      ['restofworld.org/2026/china-robot-ban-silicon-valley', '2026-08-17-china-robotics-component-ban-substitution-assumption'],
    ]),
  }
  const dupe = {
    suggestedSlug: '2099-01-01-fixture-robotics-parts-ban-actuator-lead-times',
    title: 'Actuator lead times reprice startup hardware',
    sources: [{ name: 'Rest of World', url: 'https://restofworld.org/2026/china-robot-ban-silicon-valley/' }],
  }
  const r = wouldDedup(dupe, ctx)
  assert.equal(r.deduped, true)
  assert.equal(r.reason, 'url')

  const distinct = { ...dupe, sources: [{ name: 'Rest of World', url: 'https://restofworld.org/2026/some-other-piece' }] }
  assert.equal(wouldDedup(distinct, ctx).deduped, false)
})

test('a bare index path identifies a site, not a story, and never keys the layer', () => {
  // Two unrelated articles were both filed against bankingnews.gr/index.php.
  // Keying on it would have suppressed the second.
  assert.equal(normalizeUrl('https://bankingnews.gr/index.php'), '')
  assert.equal(normalizeUrl('https://example.com'), '')
  assert.equal(normalizeUrl('https://example.com/news'), '')
  const ctx = {
    recentSlugs: [], ledgerEventUris: new Map(), recentWordSets: [],
    recentTitleSets: [], ledgerLabelSets: [],
    recentUrls: new Map([['bankingnews.gr/index.php', '2026-08-19-iran-europe-basing-targets-host-state-exposure']]),
  }
  const other = {
    suggestedSlug: '2099-01-01-fixture-flamingo-plant-strikes-production',
    title: 'Flamingo plant strikes cut production',
    sources: [{ name: 'BankingNews', url: 'https://bankingnews.gr/index.php' }],
  }
  assert.equal(wouldDedup(other, ctx).deduped, false)
})

test('normalizeUrl compares identity, not decoration', () => {
  const canonical = 'rte.ie/news/world/2026/0830/1589694-iceland-eu'
  assert.equal(normalizeUrl('https://www.rte.ie/news/world/2026/0830/1589694-iceland-eu/'), canonical)
  assert.equal(normalizeUrl('http://rte.ie/news/world/2026/0830/1589694-iceland-eu?utm_source=x#top'), canonical)
  assert.equal(normalizeUrl('not a url'), '')
  assert.equal(normalizeUrl(null), '')
})

// Path-only matching looked conservative and was the reverse: dropping the query
// makes unlike things compare equal. Measured over the 8,894-article corpus it
// produced 19 false-positive pairs — every Hacker News item keys to
// `news.ycombinator.com/item`, so 5 of the 6 HN-sourced articles would each have
// been suppressed as a duplicate of the previous one.
test('a publisher that puts the article id in the query keeps its identity', () => {
  const distinct = [
    ['https://news.ycombinator.com/item?id=41234567', 'https://news.ycombinator.com/item?id=99999999'],
    ['https://www.bernama.com/en/news.php?id=2345', 'https://www.bernama.com/en/news.php?id=9876'],
    ['https://www.haaretz.com/x/ty-article-live/?liveBlogItemId=1', 'https://www.haaretz.com/x/ty-article-live/?liveBlogItemId=2'],
    ['https://world.kbs.co.kr/service/news_view.htm?Seq_Code=1', 'https://world.kbs.co.kr/service/news_view.htm?Seq_Code=2'],
  ]
  for (const [a, b] of distinct) {
    assert.notEqual(normalizeUrl(a), normalizeUrl(b), `${a} must not key the same as ${b}`)
    assert.ok(normalizeUrl(a), 'an id-in-query URL must still produce a key')
  }
})

test('tracking noise and param order are not identity', () => {
  assert.equal(
    normalizeUrl('https://restofworld.org/2026/x/?utm_source=rss&utm_medium=feed'),
    normalizeUrl('https://restofworld.org/2026/x'),
  )
  assert.equal(normalizeUrl('https://ex.com/a?b=2&a=1'), normalizeUrl('https://ex.com/a?a=1&b=2'))
  assert.equal(normalizeUrl('https://ex.com/a?fbclid=zz'), normalizeUrl('https://ex.com/a'))
})

// --- the selection as a whole ---

const emptyCtx = () => ({
  recentSlugs: [],
  ledgerEventUris: new Map(),
  recentWordSets: [],
  recentTitleSets: [],
  ledgerLabelSets: [],
  recentUrls: new Map(),
})
const pick = (slug, category = 'politics') => ({ suggestedSlug: slug, category, title: slug, sources: [{ name: 'Reuters' }, { name: 'BBC' }] })

// The shape of corpus.test.js's same-day pair (two Skyroot launch stories on
// 2026-07-18), under names no article has: layer 1 looks on disk.
test('two picks of one event are one story, and the first is the one kept', () => {
  const out = dedupSelection(
    [
      pick('2026-07-18-zorbia-vikram-9-first-private-orbital-launch', 'science'),
      pick('2026-07-18-zorbia-vikram-9-private-orbital-rocket', 'science'),
      pick('2026-07-18-quasicrystal-nephology-wombat-theorem', 'economy'),
    ],
    emptyCtx(),
  )
  assert.deepEqual(out.kept.map((s) => s.suggestedSlug), ['2026-07-18-zorbia-vikram-9-first-private-orbital-launch', '2026-07-18-quasicrystal-nephology-wombat-theorem'])
  assert.deepEqual(out.removed, [
    { slug: '2026-07-18-zorbia-vikram-9-private-orbital-rocket', reason: 'intra-batch', match: '2026-07-18-zorbia-vikram-9-first-private-orbital-launch' },
  ])
})

test('a pick already published is removed for the layer that caught it', () => {
  const ctx = { ...emptyCtx(), recentUrls: new Map([[normalizeUrl('https://example.org/kramatorsk'), '2026-10-07-kramatorsk-bus-attack']]) }
  const out = dedupSelection([{ ...pick('2026-10-08-a-new-headline-on-the-same-wire-copy'), link: 'https://example.org/kramatorsk' }], ctx)
  assert.deepEqual(out.kept, [])
  assert.deepEqual(out.removed, [{ slug: '2026-10-08-a-new-headline-on-the-same-wire-copy', reason: 'url', match: '2026-10-07-kramatorsk-bus-attack' }])
})

test('every category the result leaves short is named, and whether that is allowed', () => {
  const { floors } = dedupSelection([pick('2026-10-08-zebrafish-quorum-paradox', 'science'), pick('2026-10-08-quasicrystal-nephology-wombat', 'economy')], emptyCtx())
  assert.deepEqual(floors, [
    { category: 'politics', count: 0, min: 3, allowed: false },
    { category: 'economy', count: 1, min: 3, allowed: false },
    { category: 'science', count: 1, min: 2, allowed: true },
    { category: 'tech', count: 0, min: 3, allowed: false },
  ])
})

// --- past a day, words alone only name the article ---
// 2026-12-12 to 2027-01-01: 29 of the 41 stories hidden this way were other events.
test('a headline like one from before yesterday is kept, and names it', () => {
  const day = (/** @type {string} */ d) => Date.parse(`${d}T12:00:00Z`)
  const published = [
    { slug: '2026-12-24-irgc-three-tankers-hit-mines-strait-of-hormuz-thursday', title: 'Mines Hit Three Hormuz Tankers', date: day('2026-12-24') },
    { slug: '2026-12-13-india-canada-cepa-trade-deal-reset', title: 'India, Canada Announce Trade Deal', date: day('2026-12-13') },
  ]
  const ctx = {
    recentSlugs: published.map((p) => p.slug),
    ledgerEventUris: new Map(),
    recentWordSets: buildWordSets(published.map((p) => p.slug)),
    recentTitleSets: buildTitleSets(published),
    ledgerLabelSets: [],
    recentUrls: new Map([['dawn.example/tankers', published[0].slug]]),
  }
  const story = (/** @type {string} */ title, /** @type {string} */ slug, /** @type {string} */ pubDate, url = 'https://x.example/1') => ({ title, suggestedSlug: slug, pubDate, link: url, sources: [{ name: 'Reuters', url }] })
  const tankers = (/** @type {string} */ at, url = 'https://x.example/1') => story('Four tankers hit mines in Strait of Hormuz overnight', '2026-12-30-four-tankers-hit-mines-in-strait-of-hormuz-overnight-iranian', at, url)

  assert.deepEqual(wouldDedup(tankers('2026-12-30T08:00:00Z'), ctx), { deduped: false, seenBefore: published[0].slug }, 'six days on it is another four')
  assert.deepEqual(wouldDedup(tankers('2026-12-25T08:00:00Z'), ctx), { deduped: true, reason: 'fuzzy', match: published[0].slug }, 'the next morning it is the same report')
  assert.deepEqual(wouldDedup(tankers('2026-12-30T08:00:00Z', 'https://dawn.example/tankers'), ctx), { deduped: true, reason: 'url', match: published[0].slug }, 'an address is not a likeness')
  const deal = story('US and India announce trade deal at G20 summit', '2026-12-15-us-and-india-announce-trade-deal-at-g20-summit', '2026-12-15T03:00:00Z')
  assert.equal(wouldDedup(deal, ctx).deduped, false)
})
