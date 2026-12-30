// Run: node --test scripts/lib/promises.test.js
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { attachToldBefore } from '../attach-indicators.js'
import { MAX_ASKED, answerPrompt, answersFrom, checkPromise, comingUp, couldAnswer, distinctMatters, offerLine, owed, promisesFrom, prune, sameMatter, toldBefore } from './promises.js'

const story = {
  slug: '2026-12-05-gambia-election-barrow-third-term-limits',
  title: 'Gambians Vote on Barrow',
  body: 'Banjul — [Gambia](country:GM) votes on Saturday 5 December.\n\nThe commission will declare a winner by Sunday, and the court sits on 14 January. Trade talks end before year-end.',
}
const raw = (over = {}) => ({ quote: 'will declare a winner by Sunday', due: '2026-12-06', precision: 'day', event: 'Gambia declares its president.', question: 'Did Barrow win a third term?', weight: 3, ...over })
/** @returns {import('./promises.js').Promise_} */
const promise = (over = {}) => ({ id: 'a#1', slug: story.slug, title: story.title, day: '2026-12-05', due: '2026-12-06', precision: 'day', event: 'Gambia declares its president', question: 'Did Adama Barrow win a third term in Gambia?', weight: 3, ...over })
const at = (iso) => Date.parse(`${iso}T12:00:00Z`)

test('a commitment is kept with the day its words name', () => {
  const kept = checkPromise(raw(), story)
  assert.deepEqual('promise' in kept && [kept.promise.due, kept.promise.precision, kept.promise.event], ['2026-12-06', 'day', 'Gambia declares its president'])
  assert.ok('promise' in checkPromise(raw({ quote: 'the court sits on 14 January', due: '2027-01-14' }), story))
})

test('words that are not the story’s, or that name another day, are refused', () => {
  const why = (over) => {
    const out = checkPromise(raw(over), story)
    return 'why' in out ? out.why : 'kept'
  }
  assert.match(why({ quote: 'will declare a winner by Monday', due: '2026-12-07' }), /not the story/)
  assert.match(why({ due: '2026-12-07' }), /another weekday/)
  assert.match(why({ quote: 'the court sits on 14 January', due: '2027-01-15' }), /another day/)
  assert.match(why({ due: '2026-12-05' }), /not ahead/)
  assert.match(why({ due: '2026-02-30' }), /no such day/)
  assert.match(why({ due: '2029-01-01', quote: 'the court sits on' }), /too far/)
  assert.match(why({ weight: 1 }), /few/)
  assert.match(why({ question: '' }), /incomplete/)
})

test('a day the words do not fix is kept as a month, so no page prints it as a date', () => {
  const kept = checkPromise(raw({ quote: 'Trade talks end before year-end', due: '2026-12-31' }), story)
  assert.equal('promise' in kept && kept.promise.precision, 'month')
  const week = checkPromise(raw({ quote: 'A war powers vote comes next week', due: '2026-12-11' }), { ...story, body: 'Washington — A war powers vote comes next week.' })
  assert.equal('promise' in week && week.promise.precision, 'month')
})

test('what the story hangs on something else is followed up, and never printed as settled', () => {
  const agoa = { ...story, body: 'Pretoria — South Africa loses duty-free access on 1 January unless talks succeed. The court sits on 14 January.' }
  const one = (over) => {
    const out = checkPromise(raw({ quote: 'loses duty-free access on 1 January', due: '2027-01-01', event: 'South Africa loses duty-free access', ...over }), agoa)
    return 'promise' in out ? out.promise : assert.fail(out.why)
  }
  assert.equal(one({}).unsure, true)
  assert.equal(one({ event: 'Deadline for South Africa trade talks' }).unsure, undefined)
  // The next sentence is not in doubt.
  assert.equal(one({ quote: 'The court sits on 14 January', due: '2027-01-14', event: 'Court sits' }).unsure, undefined)
  assert.deepEqual(comingUp([promise({ due: '2027-01-01', unsure: true })], at('2026-12-30')), [])
})

test('an answer with no such story, or none at all, notes nothing', () => {
  assert.deepEqual(promisesFrom({ items: [{ ...raw(), story: 9 }] }, [story]), { kept: [], dropped: [] })
  assert.deepEqual(promisesFrom(null, [story]), { kept: [], dropped: [] })
  assert.deepEqual(promisesFrom({ items: [{ ...raw(), story: 0 }, { ...raw(), story: 0 }] }, [story]).kept.map((p) => p.id), [`${story.slug}#1`, `${story.slug}#2`])
})

test('a commitment is owed from a week before its day to three after, until it is answered', () => {
  const p = promise()
  assert.deepEqual(['2026-11-28', '2026-11-30', '2026-12-27', '2026-12-29'].map((d) => owed([p], at(d)).length), [0, 1, 1, 0])
  assert.equal(owed([{ ...p, answered: 'x' }], at('2026-12-07')).length, 0)
  assert.equal(prune([p], at('2027-03-01')).length, 0)
  assert.equal(prune([p], at('2027-01-01')).length, 1)
})

test('one matter said twice is asked once; two on one day are two', () => {
  const again = promise({ id: 'b#1', day: '2026-12-04', event: 'Gambia declares its next president' })
  const other = promise({ id: 'c#1', event: 'OPEC ministers meet', question: 'Did OPEC cut output?' })
  assert.ok(sameMatter(promise(), again))
  assert.deepEqual(distinctMatters([again, promise(), other]).map((p) => p.id), ['a#1', 'c#1'])
  assert.ok(!sameMatter(promise(), promise({ due: '2027-01-06' })))
})

const texts = [
  { key: 'https://x/1', title: 'Barrow wins third term', day: '2026-12-06', text: 'Adama Barrow wins third term in Gambia, commission says' },
  { key: 'https://x/2', title: 'Barrow', day: '2026-12-01', text: 'Adama Barrow campaigns in Gambia for a third term' },
  ...Array.from({ length: 20 }, (_, i) => ({ key: `https://y/${i}`, title: 'other', day: '2026-12-06', text: `Parliament debates budget number ${i}` })),
]

test('only a text since the story, sharing two uncommon words, could answer', () => {
  const [found] = couldAnswer([promise()], texts)
  assert.deepEqual(found.texts.map((t) => t.key), ['https://x/1'])
  assert.deepEqual(couldAnswer([promise({ event: 'Norway tunnel opens', question: 'Did the tunnel open?', title: 'Tunnel' })], texts), [])
  // Its own story is not its answer.
  assert.deepEqual(couldAnswer([promise()], [{ ...texts[0], key: story.slug }]), [])
})

test('one call is asked about so many at most, the closest first', () => {
  const many = Array.from({ length: 60 }, (_, i) => promise({ id: `p${i}`, question: i === 59 ? 'Did Adama Barrow win a third term in Gambia, commission says?' : 'Did Adama Barrow win?' }))
  const asked = couldAnswer(many, texts)
  assert.equal(asked.length, MAX_ASKED)
  assert.equal(asked[0].promise.id, 'p59')
  assert.ok(Buffer.byteLength(answerPrompt(asked)) < 100_000)
})

test('an answer is one of the reports it was shown, once', () => {
  const asked = couldAnswer([promise()], texts)
  const out = { answers: [{ item: 0, report: 0, outcome: 'Barrow re-elected' }, { item: 0, report: 0 }, { item: 4, report: 0 }, { item: 0, report: 7 }] }
  const found = answersFrom(out, asked)
  assert.equal(found.length, 1)
  assert.equal(offerLine(found[0]), '- Reported 5 December ("Gambians Vote on Barrow"): Gambia declares its president, due 6 December. In the feed: "Barrow wins third term" (Barrow re-elected)')
  assert.deepEqual(answersFrom({}, asked), [])
})

test('the writer is told what was said on the pick that reports the outcome, and on no other', () => {
  const selection = [{ link: 'https://x/1?utm_source=a', toldBefore: 'old' }, { link: 'https://z', sources: [{ url: 'https://x/3' }], toldBefore: 'old' }]
  assert.equal(attachToldBefore(selection, [{ link: 'https://x/1', promise: promise() }]), 1)
  assert.deepEqual(selection[0].toldBefore, toldBefore(promise()))
  assert.ok(!('toldBefore' in selection[1]))
})

test('what is coming up is exact days only, in order, and stops', () => {
  const list = [
    promise({ id: '1', due: '2027-01-16', event: 'Nigeria votes for president', question: 'Who won in Nigeria?' }),
    promise({ id: '2', due: '2027-01-01', event: 'Tariff truce expires', question: 'Was the truce extended?' }),
    promise({ id: '3', due: '2026-12-31', precision: 'month', event: 'Launch', question: 'Did it launch?' }),
    promise({ id: '4', due: '2027-03-01', event: 'Far off', question: 'Did it?' }),
    promise({ id: '5', due: '2027-01-02', event: 'Done already', question: 'Was it?', answered: 'x' }),
  ]
  assert.deepEqual(comingUp(list, at('2026-12-30')).map((p) => p.id), ['2', '1'])
  assert.equal(comingUp(list, at('2026-12-30'), { limit: 1 }).length, 1)
  // The day two stories named leads, and the page prints it once.
  const twice = [...list, promise({ id: '6', due: '2027-01-16', day: '2026-12-01', event: 'Tinubu faces Nigeria’s voters', question: 'Was he re-elected?' })]
  assert.deepEqual(comingUp(twice, at('2026-12-30'), { limit: 1 }).map((p) => p.id), ['1'])
})
