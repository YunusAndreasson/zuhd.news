// The money block's time range: that a line covers the period its control names.
//
// The rail drew a fixed 30 *observations* for as long as it had sparklines, on
// a docblock arguing — correctly — that rows covering different periods are
// incomparable pictures set to one rhythm. The unit was the bug: thirty
// observations is thirty calendar days on the FX basket and about six weeks on
// an exchange trading five days in seven, so the rule the constant existed to
// enforce had never once held. Nothing could notice, because every row drew a
// line of the right shape over the wrong span.
//
// Every assertion below pins either that failure or one of the three the fix
// could introduce: a date reconstructed wrongly across a year boundary, a short
// series stretched to look long, and a two-point day drawn at an amplitude it
// has not got.

import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PbfReader } from 'pbf'
import { ROOT } from './paths.js'
import { bundleIsland, scratchDir } from './island-bundle.js'

const dir = scratchDir('map-markets')
const win = await import(
  await bundleIsland(dir, 'public/islands/_map/series-window.ts', 'window.mjs')
)
const spark = await import(await bundleIsland(dir, 'public/islands/_spark.ts', 'spark.mjs'))
const markets = await import(await bundleIsland(dir, 'public/islands/_map/markets.ts', 'mk.mjs'))

const { seriesDates, windowByDate, windowPoints, coverage, citedMarks, DAY_MS } = win
const { trailingMean, weekMeanSeries } = await import(await bundleIsland(dir, 'shared/chart/smooth.ts', 'smooth.mjs'))
const { seriesRecord, recordLine, TRAFFIC_RECORD } = await import(
  await bundleIsland(dir, 'shared/chart/record.ts', 'record.mjs')
)
const { liveSignals, signalFor, patternLabel, patternLine } = await import(
  await bundleIsland(dir, 'public/islands/_map/signals.ts', 'signals.mjs')
)
const { sparkline, sparkPct } = spark
const {
  sparkInput, litSeries, oddsEntries, attentionEntries, eventEntries, eventCountdown, ribbonPoints,
  createMarketStrip, BLOCK_ROWS, dockedPanelTop, lastTradedDay, straitSeries, readingOf,
  exchangeReading, marketCollection, marketTally, marketDirection, moveCap, straitCollection,
  marketLayout, marketLabelLayout, straitReading, EXCHANGE_DEAD_DAYS, STRAIT_DEAD_DAYS,
} = markets

/** `["Jul 1", "Jul 2", …]` for `n` consecutive days ending on `asOf`. */
const dailyPeriods = (asOf, n) => {
  const end = Date.parse(`${asOf}T00:00:00Z`)
  const fmt = (ms) => {
    const d = new Date(ms)
    return `${d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })} ${d.getUTCDate()}`
  }
  return Array.from({ length: n }, (_, i) => fmt(end - (n - 1 - i) * DAY_MS))
}

const ramp = (n) => Array.from({ length: n }, (_, i) => 100 + i)

/**
 * The instant every fixture is read at, and it has to be stated.
 *
 * These tests used to pass `sparkInput` a series and a number of days and
 * nothing else, because the window's right edge came from the data — so the
 * fixtures were, by construction, always current. That is the bug the suite
 * exists to pin, sitting inside the suite: a series dated July was tested as
 * though it were today's, on any day the tests happened to run.
 *
 * With the edge taken from the rail, a fixture has a *date relative to now* and
 * every assertion about a window has to say what now is or drift into failing
 * the day after it was written.
 */
const NOW = Date.UTC(2026, 6, 30)

/** A DOM for the one assertion that goes through the renderer. */
function withDom(fn) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>')
  const keys = ['window', 'document', 'Node', 'Element', 'HTMLElement', 'SVGElement']
  const saved = Object.fromEntries(keys.map((k) => [k, globalThis[k]]))
  for (const k of keys) globalThis[k] = dom.window[k] ?? dom.window
  globalThis.document = dom.window.document
  try {
    return fn()
  } finally {
    for (const k of keys) globalThis[k] = saved[k]
  }
}

// --- Dates -----------------------------------------------------------------

test('dates are reconstructed backwards from asOf', () => {
  const periods = ['Jul 25', 'Jul 26', 'Jul 27']
  const dates = seriesDates(periods, '2026-07-27')
  assert.deepEqual(dates, [
    Date.UTC(2026, 6, 25),
    Date.UTC(2026, 6, 26),
    Date.UTC(2026, 6, 27),
  ])
})

test('a December→January series keeps both years', () => {
  // The one case a label cannot state, and the reason the walk goes backwards
  // from the only end whose year is known.
  const dates = seriesDates(['Dec 30', 'Dec 31', 'Jan 1', 'Jan 2'], '2026-01-02')
  assert.deepEqual(dates, [
    Date.UTC(2025, 11, 30),
    Date.UTC(2025, 11, 31),
    Date.UTC(2026, 0, 1),
    Date.UTC(2026, 0, 2),
  ])
})

test('an unparseable label or a missing asOf is null, never a guess', () => {
  assert.equal(seriesDates(['Jul 25', 'week 3'], '2026-07-27'), null)
  assert.equal(seriesDates(['Jul 25', 'Jul 26'], undefined), null)
  assert.equal(seriesDates(undefined, '2026-07-27'), null)
})

test('a real dates array wins over the reconstruction', () => {
  const given = [1, 2]
  assert.deepEqual(seriesDates(['Jul 25', 'Jul 26'], '2026-07-27', given), given)
})

// --- Windowing -------------------------------------------------------------

test('a date window keeps exactly the days asked for', () => {
  const dates = seriesDates(dailyPeriods('2026-07-30', 30), '2026-07-30')
  const w = windowByDate(ramp(30), dates, Date.UTC(2026, 6, 30) - 7 * DAY_MS)
  assert.equal(w.values.length, 8, 'seven days back, inclusive of both ends')
  assert.equal(w.from, Date.UTC(2026, 6, 23))
  assert.equal(w.to, Date.UTC(2026, 6, 30))
})

test('a window narrower than the gap between observations still draws', () => {
  // A monthly-ish series asked for a week. Two points is the floor `seriesModel`
  // draws at, and "no data in this window" must not render as "no data".
  const dates = [Date.UTC(2026, 4, 1), Date.UTC(2026, 5, 1), Date.UTC(2026, 6, 1)]
  const w = windowByDate([1, 2, 3], dates, Date.UTC(2026, 6, 1) - 7 * DAY_MS)
  assert.equal(w.values.length, 2)
  assert.deepEqual(w.values, [2, 3])
})

test('windowPoints converts a range in days to the chart’s point count', () => {
  const periods = dailyPeriods('2026-07-30', 60)
  assert.equal(windowPoints(periods, '2026-07-30', 7), 8)
  assert.equal(windowPoints(periods, '2026-07-30', 30), 31)
  // Undateable series fall back to the chart's own word for "all of it".
  assert.equal(windowPoints(['week 1', 'week 2'], '2026-07-30', 7), 0)
})

// --- Coverage: a short series must not look long ---------------------------

test('a series that fills the window spans the whole box', () => {
  const to = Date.UTC(2026, 6, 30)
  assert.deepEqual(coverage(to - 90 * DAY_MS, to, to - 90 * DAY_MS), [0, 1])
})

test('a 30-day series in a 90-day window is drawn short', () => {
  const to = Date.UTC(2026, 6, 30)
  const from = to - 90 * DAY_MS
  const [x0, x1] = coverage(to - 30 * DAY_MS, to, from)
  assert.equal(x1, 1, 'it always ends at today')
  assert.ok(x0 > 0.6 && x0 < 0.7, `starts two thirds in, got ${x0}`)
})

test('the shortfall reaches the drawn polyline, which is the only visible sign', () => {
  const asOf = '2026-07-30'
  const short = { values: ramp(30), periods: dailyPeriods(asOf, 30), asOf, pct: 0.4 }
  const long = { values: ramp(90), periods: dailyPeriods(asOf, 90), asOf, pct: 0.4 }

  // Through the real `sparkline`, because `span` is only worth anything if it
  // survives the renormalisation into the spark's own box — an arithmetic
  // result that never reaches an `x` is the shortfall still being silent.
  const firstX = (member) =>
    withDom(() => {
      const input = sparkInput([member], 90, NOW)
      const s = sparkline({
        values: input.values,
        window: input.values.length,
        span: input.span,
        domain: input.domain,
      })
      const points = s.element.querySelector('polyline').getAttribute('points')
      return Number(points.split(' ')[0].split(',')[0])
    })

  const a = firstX(short)
  const b = firstX(long)
  // Not exactly 0: ninety daily points ending today cover eighty-nine days of a
  // ninety-day window, so the line starts 1.1% in. That is the arithmetic being
  // exact rather than approximately right, and it is a pixel.
  assert.ok(b < 2, `a series covering the window starts at the left edge, got ${b}`)
  assert.ok(a > 60, `a 30-day series in a 90-day window starts two thirds in, got ${a}`)
})

// --- The two marks ---------------------------------------------------------

test('a level draws a line with weight under it and a dot on the latest', () => {
  withDom(() => {
    const s = sparkline({ values: [10, 12, 11, 15], window: 4 })
    const kids = [...s.element.children].map((c) => c.getAttribute('class') ?? c.tagName)
    assert.deepEqual(kids, ['defs', 'spark-area', 'spark-line', 'spark-dot'])
    // The dot is a zero-length stroke, never a <circle>: the box is scaled
    // non-uniformly, so a circle would render as an ellipse whose shape depends
    // on how wide the rail happens to be — the exact failure
    // `preserveAspectRatio: none` is banned for everywhere else.
    const dot = s.element.querySelector('.spark-dot')
    assert.equal(dot.tagName.toLowerCase(), 'line')
    assert.equal(dot.getAttribute('x1'), dot.getAttribute('x2'))
    assert.equal(dot.getAttribute('y1'), dot.getAttribute('y2'))
    assert.equal(s.element.querySelector('circle'), null, 'no circle may enter this box')
  })
})

/**
 * The rail stopped drawing a shape on 2026-08-07 and still prints the change,
 * so the change had to become obtainable without the shape. It is `sparkPct`,
 * and the whole of its correctness is that it is *the same calculation* — not a
 * second one that agrees today.
 *
 * The failure it replaces is worth naming: the alternative to this function was
 * calling `sparkline()` and discarding the `<svg>`, fourteen built-and-thrown
 * documents per range press for one float. The failure it *prevents* is the one
 * `charts.md` calls the `reference: 'open'` trap — a percentage describing a
 * period the chart a press opens does not cover, which no measurement of either
 * one alone can catch.
 *
 * A fixed domain is in the sweep on purpose: the 24h step clamps the drawing to
 * ±3% and must never clamp the figure, so this is the one input where the two
 * could most plausibly part.
 */
test('the change without the shape is the change with it', () => {
  withDom(() => {
    const cases = [
      { values: [10, 12, 11, 15], window: 4 },
      { values: [100, 99.4], window: 2 },
      { values: [100, 140], window: 2, domain: [97, 103] },
      { values: ramp(30), window: 30 },
    ]
    for (const opts of cases) {
      assert.equal(
        sparkPct(opts),
        sparkline(opts).windowPct,
        `sparkPct parted from the drawn line on ${JSON.stringify(opts)}`,
      )
    }
    // And `null` on exactly the input the line returns `null` for, so a caller
    // can treat "no figure" and "no shape" as one answer, because they are.
    assert.equal(sparkPct({ values: [7], window: 1 }), null)
    assert.equal(sparkline({ values: [7], window: 1 }), null)
  })
})

/**
 * A series quoted in percent states its change in points, last minus first,
 * and those have to be the two values the line was drawn between: a gap at
 * either end of the series, or a window narrower than it, moves both.
 */
test('the line reports the two values it was drawn between', () => {
  withDom(() => {
    assert.deepEqual(sparkline({ values: [4.62, 4.9, 5.22], window: 3 }).ends, [4.62, 5.22])
    // The window, not the series.
    assert.deepEqual(sparkline({ values: [1, 2, 3, 4, 5], window: 2 }).ends, [4, 5])
    // The first and last that are numbers, not the first and last slots.
    const gapped = sparkline({ values: [Number.NaN, 10, 12, Number.NaN], window: 4 })
    assert.deepEqual(gapped.ends, [10, 12])
    assert.equal(gapped.windowPct, 20, 'and the percentage is of the same pair')
  })
})

test('a trailing mean starts where its first whole span ends', () => {
  // A day's ship count is noise: 4, 0, 4, 2, 4 is first against last 0% and
  // neighbour against neighbour ±100%, on a strait 42% under its normal.
  const week = trailingMean([10, 12, 8, 10, 11, 9, 10, 5, 1, 9, 5, 6, 4, 5], 7)
  assert.equal(week.length, 14, 'one output per input, so period labels still line up')
  assert.ok(week.slice(0, 6).every(Number.isNaN), 'no mean of fewer days than the span')
  assert.equal(week[6], 10)
  assert.equal(week[13], 5)
  // A missing day is left out of its week, not counted as a day with no ships.
  const gapped = trailingMean([6, Number.NaN, 6], 3)
  assert.equal(gapped[2], 6)
  assert.ok(Number.isNaN(trailingMean([Number.NaN, Number.NaN], 2)[1]))
})

test('each fill gradient gets its own id, or every row wears one hue', () => {
  withDom(() => {
    // An `id` is document-scoped even inside its own `<svg>`, so thirteen
    // sparks sharing one would all resolve to whichever parsed last — and the
    // rail would draw every line's fill in the first row's colour.
    const ids = [1, 2, 3].map(() => {
      const s = sparkline({ values: [1, 2, 3], window: 3 })
      return s.element.querySelector('defs > *').id
    })
    assert.equal(new Set(ids).size, 3, `ids must differ, got ${ids.join()}`)
    for (const id of ids) assert.match(id, /^spark-fill-\d+$/)
  })
})

test('a count draws bars, one per bucket, standing on the floor', () => {
  withDom(() => {
    const counts = [3, 0, 5, 2]
    const s = sparkline({ values: counts, window: 4, shape: 'bars', domain: [0, 5] })
    const bars = [...s.element.querySelectorAll('.spark-bar')]
    assert.equal(bars.length, counts.length, 'one bar per bucket')
    assert.equal(s.element.querySelector('.spark-line'), null, 'a count is not a level')
    // Nothing connects one bucket to the next, so an empty one is still drawn:
    // zero stories in an hour is an observation, and a gap in the run reads as
    // a bucket that was never measured.
    const heights = bars.map((b) => Number(b.getAttribute('height')))
    assert.ok(heights.every((h) => h > 0), 'even an empty bucket marks itself')
    const tops = bars.map((b) => Number(b.getAttribute('y')))
    assert.ok(tops[2] < tops[0] && tops[0] < tops[1], 'taller count, higher bar')
  })
})

// --- The day step ----------------------------------------------------------

test('24h draws the day’s move as a slope, not an autoscaled diagonal', () => {
  const asOf = '2026-07-30'
  const calm = sparkInput(
    [{ values: ramp(30), periods: dailyPeriods(asOf, 30), asOf, pct: -0.02 }],
    1,
    NOW,
  )
  const violent = sparkInput(
    [{ values: ramp(30), periods: dailyPeriods(asOf, 30), asOf, pct: -2.9 }],
    1,
    NOW,
  )
  // Same fixed domain for both — which is the whole point. Autoscaled, these
  // two would be the same picture.
  assert.deepEqual(calm.domain, violent.domain)
  assert.ok(Math.abs(calm.values[1]) < Math.abs(violent.values[1]))
  assert.equal(calm.pct, -0.02, 'the printed figure is the real move')
})

test('24h clamps the drawing and never the figure', () => {
  const asOf = '2026-07-30'
  const huge = sparkInput(
    [{ values: ramp(30), periods: dailyPeriods(asOf, 30), asOf, pct: 41.2 }],
    1,
    NOW,
  )
  assert.equal(huge.pct, 41.2, 'the row still prints what happened')
  assert.equal(huge.values[1], huge.domain[1], 'the slope stops at the scale')
})

test('a group’s day move is the mean of its members', () => {
  const asOf = '2026-07-30'
  const member = (pct) => ({
    values: ramp(30),
    periods: dailyPeriods(asOf, 30),
    asOf,
    pct,
  })
  const input = sparkInput([member(1), member(-1), member(3)], 1, NOW)
  assert.equal(input.pct, 1)
})

test('a member past the block’s edge is read up to the edge', () => {
  // The companies' edge is the day half the list has closed on, so the other
  // half can be a session past it. Taipei's Friday was averaged with New
  // York's Thursday as one day, and the calendar steps had no right edge.
  const edge = NOW - DAY_MS
  const onEdge = { values: [100, 101], periods: dailyPeriods('2026-07-29', 2), asOf: '2026-07-29', pct: 1 }
  const past = { values: [100, 101, 95.95], periods: dailyPeriods('2026-07-30', 3), asOf: '2026-07-30', pct: -5 }
  const day = sparkInput([onEdge, past], 1, NOW, edge)
  assert.equal(day.pct, 1, 'both members’ move into the edge, not one of each session')
  assert.deepEqual(day.members, { drawn: 2, total: 2 })
  // Alone, its pair of closes is the pair that ends on the edge.
  assert.deepEqual(sparkInput([past], 1, NOW, edge).ends, [100, 101])
  // And a calendar window ends there too.
  const long = { values: [...ramp(9), 50], periods: dailyPeriods('2026-07-30', 10), asOf: '2026-07-30', pct: -50 }
  assert.equal(sparkInput([long], 7, NOW, edge).ends[1], 108, 'the close on the edge, not the one after it')
})

// --- The invariant the old constant claimed and could not keep -------------

test('every row covers the same calendar window, whatever its cadence', () => {
  const asOf = '2026-07-30'
  // A daily calendar series (FX) and a five-in-seven session series (an
  // exchange). Thirty observations of these two are thirty days and six weeks;
  // thirty *days* of them is thirty days of both.
  const sessions = []
  for (let i = 0; sessions.length < 60; i++) {
    const d = new Date(Date.UTC(2026, 6, 30) - i * DAY_MS)
    const day = d.getUTCDay()
    if (day !== 0 && day !== 6) sessions.unshift(d.getTime())
  }
  const label = (ms) => {
    const d = new Date(ms)
    return `${d.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })} ${d.getUTCDate()}`
  }

  const fx = seriesDates(dailyPeriods(asOf, 60), asOf)
  const ex = seriesDates(sessions.map(label), asOf)

  const from = Date.UTC(2026, 6, 30) - 30 * DAY_MS
  const wFx = windowByDate(ramp(60), fx, from)
  const wEx = windowByDate(ramp(sessions.length), ex, from)

  assert.notEqual(wFx.values.length, wEx.values.length, 'different point counts…')
  assert.ok(wFx.from >= from && wEx.from >= from, '…over the same window')
  assert.ok(
    Math.abs(wFx.from - wEx.from) <= 3 * DAY_MS,
    'both start within a weekend of the window edge',
  )
})

test('one gappy member does not decide the shape of thirty', () => {
  // Measured, not hypothetical: Tadawul, DFM, SET and PSE publish series with
  // multi-week holes, so inside a 7-day window they hold one observation
  // against a median of six — and `meanIndex` takes the *shortest* member. The
  // world's thirty equity indices drew as a two-point straight line: a clean
  // trend sourced from the one member least able to support it.
  const asOf = '2026-07-30'
  const full = () => ({ values: ramp(40), periods: dailyPeriods(asOf, 40), asOf, pct: 0.1 })
  const gappy = {
    // Ends today, but its previous observation is three weeks back.
    values: [10, 11],
    periods: ['Jul 9', 'Jul 30'],
    asOf,
    pct: 0.1,
  }

  const withGap = sparkInput([full(), full(), full(), gappy], 7, NOW)
  assert.ok(withGap.values.length > 2, `the gappy member is set aside, got ${withGap.values.length}`)
  assert.deepEqual(withGap.members, { drawn: 3, total: 4 }, 'and the row can say so')

  // Two members holding one observation each inside a seven-day window, and the
  // answer changed when the window gained a right edge.
  //
  // The completeness filter's own rule is unchanged and still right — it must
  // never empty its own input, so a row where every member is *relatively* gappy
  // draws from all of them. What runs before it now is a different question:
  // does the window contain a **segment** of this series at all. One point is
  // not a segment, and `windowByDate`'s two-point floor would answer it by
  // reaching back to Jul 9 — three weeks outside a seven-day window — and
  // labelling that as the week. That is the `brent`-at-7d bug measured on the
  // real payload, so the honest reply is no line, and the row prints its age
  // instead.
  assert.equal(sparkInput([gappy, { ...gappy }], 7, NOW), null)
  // …and the same two members over a window wide enough to hold them do draw,
  // which is what keeps the rule above about coverage rather than about gaps.
  assert.deepEqual(sparkInput([gappy, { ...gappy }], 30, NOW).members, { drawn: 2, total: 2 })
})

test('a full membership reports itself as one, so the label stays quiet', () => {
  const asOf = '2026-07-30'
  const member = () => ({ values: ramp(40), periods: dailyPeriods(asOf, 40), asOf, pct: 0.1 })
  const input = sparkInput([member(), member()], 30, NOW)
  assert.deepEqual(input.members, { drawn: 2, total: 2 })
})

test('a member with unreadable dates falls the whole row back, never half of it', () => {
  const asOf = '2026-07-30'
  const good = { values: ramp(40), periods: dailyPeriods(asOf, 40), asOf, pct: 0.1 }
  const bad = { values: ramp(40), periods: Array(40).fill('week 3'), asOf, pct: 0.1 }
  const mixed = sparkInput([good, bad], 30, NOW)
  assert.deepEqual(mixed.span, [0, 1], 'the count window spans the box')
  assert.equal(mixed.pct, null, 'and the figure comes off the drawn line')
})

// --- The other edge: one window end for the whole column -------------------
//
// The calendar window fixed rows of different *lengths* and left rows of
// different *ends*, because `sparkInput` took the right edge from the data:
// every row ran to its own last observation and every line therefore finished
// flush against the same column whatever period it covered. Measured on the
// 2026-08-03 payload, `brent` was seven days stale and `vix` four beside a
// currency basket published that morning, in one column under one control.

test('the window ends where the rail is, not where the data stops', () => {
  const stale = {
    values: ramp(60),
    periods: dailyPeriods('2026-07-23', 60),
    asOf: '2026-07-23',
    pct: 0.1,
  }
  const current = {
    values: ramp(60),
    periods: dailyPeriods('2026-07-30', 60),
    asOf: '2026-07-30',
    pct: 0.1,
  }
  const a = sparkInput([stale], 30, NOW)
  const b = sparkInput([current], 30, NOW)
  assert.equal(b.span[1], 1, 'a current series reaches the right edge')
  assert.ok(a.span[1] < 0.8, `a week-old series stops short of it, got ${a.span[1]}`)
  // The bug in one line: taken from the data, both of these ended at 1.
  assert.notEqual(a.span[1], b.span[1])
})

test('a series with no observation in the window draws nothing at all', () => {
  // Not a line squeezed against the boundary. `brent` at the 7d step held one
  // point exactly on the window's left edge, `windowByDate`'s two-point floor
  // pulled in the one before it, and the row drew a 3px line in a 61px box
  // captioned −8.5% — the Jul 24→27 move, labelled as the week.
  const brentish = {
    values: ramp(60),
    periods: dailyPeriods('2026-07-23', 60),
    asOf: '2026-07-23',
    pct: -8.46,
  }
  assert.equal(sparkInput([brentish], 7, NOW), null)
  assert.equal(sparkInput([brentish], 1, NOW), null, 'and it has no answer for today')
  assert.ok(sparkInput([brentish], 30, NOW), 'but a month is a window it can speak to')
})

test('a weekend does not disqualify a Friday close from being today’s move', () => {
  // The day step's gate has to tolerate the calendar or, on a Monday, every
  // exchange on earth is dropped for being shut — the freshest close that
  // exists is Friday's, and a row that empties because the market was closed is
  // a row punishing the reader for the weekend.
  const monday = Date.UTC(2026, 7, 3)
  const friday = {
    values: ramp(40),
    periods: dailyPeriods('2026-07-31', 40),
    asOf: '2026-07-31',
    pct: 0.42,
  }
  const input = sparkInput([friday], 1, monday)
  assert.ok(input, 'the Friday close still answers')
  assert.equal(input.pct, 0.42)
})

test('coverage stops short at whichever end the data does', () => {
  const to = Date.UTC(2026, 6, 30)
  const from = to - 90 * DAY_MS
  // Ends a fortnight ago: the line occupies neither the left nor the right end.
  const [x0, x1] = coverage(to - 45 * DAY_MS, to - 14 * DAY_MS, from, to)
  assert.ok(x0 > 0.4 && x0 < 0.6, `starts about half way, got ${x0}`)
  assert.ok(x1 > 0.8 && x1 < 0.9, `and stops before the edge, got ${x1}`)
  // The floor: an end clamped below its own start would hand `_spark.ts` a
  // zero-width box, which renders as nothing and reads as no data.
  const [y0, y1] = coverage(to, to, from, to + 1000 * DAY_MS)
  assert.ok(y1 > y0, 'a degenerate window still leaves a sliver to draw in')
})

// --- Units: a percentage of a percentage is an error of kind ---------------

test('a percent-quoted series reports its change in points', () => {
  const asOf = '2026-07-30'
  // A probability going 20 → 25 moved five points. `+25.0%` beside a level
  // reading 25% is two numbers that cannot both be about the same thing — and
  // `us-10y` was already making the smaller version of the same mistake, a
  // yield moving eight basis points printed as +1.7%.
  const market = {
    values: [20, 21, 22, 23, 24, 25],
    periods: dailyPeriods(asOf, 6),
    asOf,
    pct: 4.2,
  }
  const input = sparkInput([market], 7, NOW)
  assert.deepEqual(input.ends, [20, 25], 'the raw ends of exactly what is drawn')
  assert.equal(ribbonPoints(input.ends[1] - input.ends[0]), '+5 pts')
  assert.equal(ribbonPoints(0.08), '+0.08 pts', 'and a yield keeps its precision')
  assert.equal(ribbonPoints(0.001), '0 pts', 'a move that rounds to nothing claims no direction')
})

test('a composite has no ends, because “its units” is not a thing that exists', () => {
  const asOf = '2026-07-30'
  const member = () => ({ values: ramp(40), periods: dailyPeriods(asOf, 40), asOf, pct: 0.1 })
  // `meanIndex` rebases to 100, so a difference across `values` would be a
  // percentage wearing the units of an index.
  assert.equal(sparkInput([member(), member()], 30, NOW).ends, undefined)
})

// --- The lit range ---------------------------------------------------------

test('a line’s lit part is the figure beside it, whatever stands before it', () => {
  const asOf = '2026-07-30'
  const wave = (k) => Array.from({ length: 80 }, (_, i) => 100 + k * i + 9 * Math.sin(i / 3 + k))
  const member = (k) => {
    const values = wave(k)
    return { values, periods: dailyPeriods(asOf, 80), asOf, pct: (values[79] / values[78] - 1) * 100 }
  }
  for (const members of [[member(0.4)], [member(0.2), member(-0.5), member(1.1)]]) {
    for (const days of [1, 3, 7, 30]) {
      const figure = readingOf(sparkInput(members, days, NOW)).pct
      const lit = litSeries(members, days, NOW)
      const open = lit.values[lit.values.length - lit.focus]
      assert.ok(Math.abs(open - 100) < 1e-9, 'measured from where the range opens')
      const drawn = (lit.values.at(-1) / open - 1) * 100
      assert.ok(Math.abs(drawn - figure) < 1e-6, `${members.length} members at ${days}d: ${drawn} against ${figure}`)
      // A month at least, or three times the range, and the range at its end.
      assert.equal(lit.values.length, Math.min(80, Math.max(30, days * 3) + 1))
      assert.equal(lit.focus, days <= 1 ? 2 : days + 1)
      assert.equal(lit.to, NOW)
    }
  }
  // No figure, no line; no dates, no telling the range from what came before.
  assert.equal(litSeries([], 3, NOW), null)
  assert.equal(litSeries([{ values: ramp(9), periods: ramp(9).map((_, i) => `w${i}`), pct: 1 }], 3, NOW), null)
})

test('an odds row states where the question stands and how far it came', () => {
  withDom(() => {
    const strip = createMarketStrip({ rangeDays: 7, onSelect() {}, onQuote() {}, onStrait() {}, onEvent() {} })
    const today = new Date().toISOString().slice(0, 10)
    const odds = (id, label, values) => ({
      ...poly(id, label, values), periods: dailyPeriods(today, values.length), asOf: today,
    })
    strip.setTrends([
      odds('poly-up', 'Will the truce hold through 2026?', [...Array(20).fill(40), ...steady(8, 40, 62)]),
      odds('poly-down', 'Will the vote pass?', [...Array(20).fill(30), ...steady(8, 30, 12)]),
    ])
    const rows = [...strip.signals.querySelectorAll('.map-markets-odds .map-markets-summary')]
    const read = (row) => ({
      level: row.querySelector('.map-markets-level').textContent,
      move: row.querySelector('.map-markets-window').textContent,
      held: Number.parseFloat(row.querySelector('.map-markets-odds-held').style.width),
      from: Number.parseFloat(row.querySelector('.map-markets-odds-moved').style.left),
      size: Number.parseFloat(row.querySelector('.map-markets-odds-moved').style.width),
      lost: row.querySelector('.map-markets-odds-moved').classList.contains('is-lost'),
    })
    // The bar is the two figures on one scale: what is held, and the ground
    // between the open and now, gained inside it or lost beyond it.
    assert.deepEqual(read(rows[0]), { level: '62%', move: '+22 pts', held: 40, from: 40, size: 22, lost: false })
    assert.deepEqual(read(rows[1]), { level: '12%', move: '−18 pts', held: 12, from: 12, size: 18, lost: true })
    strip.destroy()
  })
})

test('a group’s members are read over the range its own figure is', () => {
  withDom(() => {
    globalThis.window.HTMLDialogElement.prototype.show = function show() { this.open = true }
    globalThis.window.HTMLDialogElement.prototype.close = function close() { this.open = false }
    const strip = createMarketStrip({ rangeDays: 7, onSelect() {}, onQuote() {}, onStrait() {}, onEvent() {} })
    const today = new Date().toISOString().slice(0, 10)
    // Up a tenth over the week and down on the last day: the list printed the
    // day, unlabelled, under a composite of the week.
    const values = [...Array(33).fill(100), 104, 106, 108, 110, 112, 111, 110]
    const metal = (id, label) => ({
      id, label, source: 'yahoo', cadence: 'daily', unit: '$/oz', values,
      periods: dailyPeriods(today, values.length), asOf: today,
    })
    strip.setTrends([metal('paxg', 'Gold'), metal('xag', 'Silver')])
    const row = [...strip.element.querySelectorAll('.map-markets-summary')].find((r) => /metals/.test(r.textContent))
    assert.equal(row.querySelector('.map-markets-window').textContent, '+10.0%')
    assert.ok(row.querySelector('.map-markets-line .spark-line.is-before'), 'a basket draws where it has been')
    row.click()
    const panel = globalThis.document.querySelector('.map-markets-panel')
    assert.equal(panel.querySelector('.map-markets-panel-change').textContent, '+10.0%')
    const members = [...panel.querySelectorAll('.map-markets-row-item')]
    assert.deepEqual(members.map((m) => m.querySelector('.map-markets-row-pct').textContent), ['+10.0%', '+10.0%'])
    assert.ok(members.every((m) => m.querySelector('.map-markets-row-line .spark-line')))
    strip.destroy()
  })
})

// --- Selection: a rule over the payload, not a table of ids ----------------
//
// `trends-sources/polymarket.js` fetches the top twenty markets by 24-hour
// volume and emits `poly-<slug>` with no registry entry, so the ids rotate as
// attention does. A `WORLD`-style catalog would have gone quietly blank the
// first week a question closed.

const poly = (id, label, values) => ({
  id,
  label,
  source: 'polymarket',
  cadence: 'daily',
  unit: '%',
  values,
  periods: dailyPeriods('2026-07-30', values.length),
  asOf: '2026-07-30',
  sourceLabel: 'Polymarket',
})

const steady = (n, from, to) =>
  Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1))

test('the odds block takes the biggest movers, by points, up to the cap', () => {
  const rows = oddsEntries(
    [
      poly('poly-a', 'Will the A happen?', steady(20, 10, 40)),
      poly('poly-b', 'Will the B happen?', steady(20, 50, 51)),
      poly('poly-c', 'Will the C happen?', steady(20, 80, 60)),
      poly('poly-d', 'Will the D happen?', steady(20, 30, 35)),
    ],
    30,
    NOW,
  )
  // Ranked by |change| over the window: a +30, c −20, d +5, b +1. The cap is
  // `BLOCK_ROWS`, five since the categories and the layers left the rail, so all
  // four fit here and the ordering is the whole of what this pins.
  assert.deepEqual(
    rows.map((r) => r.id),
    ['poly-a', 'poly-c', 'poly-d', 'poly-b'],
    'ranked on the size of the move, not the level',
  )
  assert.ok(rows.length <= 5, 'and capped, so the rail keeps its controls on screen')
})

/**
 * A young market never *displaces* one with a history, and fills a gap when
 * there is one.
 *
 * Polymarket publishes a question from the day it opens, so the payload carries
 * a seven-point series beside a thirty-two-point one, and ranked on change a
 * market whose whole history *is* the move that created it wins almost by
 * construction. That is what `MIN_SELECT_POINTS` is for and it is unchanged.
 *
 * What changed (2026-08-07) is that the floor used to drop such a market from
 * the payload entirely, and the argument for it is about **selection** — which
 * stops applying when there is nothing to select. `odds` draws on six live
 * markets against a cap of twelve, so the floor was not protecting an order, it
 * was deleting a row: measured, five of six rendered and the missing one was an
 * Israel–Iran ceasefire market. It sorts below every qualified series now and
 * takes what is left.
 *
 * Both halves are asserted, because either alone passes for the wrong reason: a
 * test that only checks the order would pass if the floor were removed outright,
 * and one that only counts rows would pass if it were still excluding.
 */
test('a young market ranks last, and only fills what is left', () => {
  const young = poly('poly-new', 'Will the new thing happen?', steady(7, 5, 95))
  const old = poly('poly-old', 'Will the old thing happen?', steady(20, 40, 50))

  // It moved 90 points against the other's 10 and must still come second.
  assert.deepEqual(
    oddsEntries([young, old], 30, NOW).map((r) => r.id),
    ['poly-old', 'poly-new'],
    'a history outranks a bigger move made without one',
  )

  // And it must not be able to push a qualified series out. `BLOCK_ROWS` is the
  // cap, so the test builds one more qualified market than there are slots and
  // asserts the young one is the row that goes.
  const many = Array.from({ length: BLOCK_ROWS }, (_, i) =>
    poly(`poly-${i}`, `Will ${i} happen?`, steady(20, 40, 41 + i)),
  )
  const withYoung = oddsEntries([young, ...many], 30, NOW).map((r) => r.id)
  assert.equal(withYoung.length, BLOCK_ROWS)
  assert.equal(withYoung.includes('poly-new'), false, 'a full block has no room for it')
})

test('selection is deterministic, so a redraw cannot reshuffle the block', () => {
  const tie = [
    poly('poly-z', 'Will Z happen?', steady(20, 10, 20)),
    poly('poly-a', 'Will A happen?', steady(20, 40, 50)),
  ]
  const once = oddsEntries(tie, 30, NOW).map((r) => r.id)
  const twice = oddsEntries([...tie].reverse(), 30, NOW).map((r) => r.id)
  assert.deepEqual(once, twice, 'ties break on id, not on payload order')
})

test('the question keeps its horizon and loses only what carries nothing', () => {
  const rows = oddsEntries(
    [
      poly('poly-1', 'Will the U.S. invade Iran before 2027?', steady(20, 10, 30)),
      poly('poly-2', 'US-Iran Nuclear Deal by Aug 31, 2026?', steady(20, 40, 10)),
      poly('poly-3', 'Fed raises rates 25 bps after Sept 2026?', steady(20, 20, 60)),
    ],
    30,
    NOW,
  )
  const byId = Object.fromEntries(rows.map((r) => [r.id, r.label]))
  // A probability without a date is not a shorter statement of the same claim,
  // it is a different and unanswerable one.
  assert.equal(byId['poly-1'], 'U.S. invade Iran before 2027')
  assert.equal(byId['poly-2'], 'US-Iran Nuclear Deal by Aug 31')
  assert.equal(byId['poly-3'], 'Fed raises rates 25 bps after Sept 2026')
  // The provenance disclosure moved from `note` to `caveat` (2026-08-08), when
  // `narrate-indicators.js` took over `note` to write a per-market description.
  // The invariant is unchanged and is the reason the field was split: a
  // generated sentence must never be able to drop the statement that this
  // number is a price rather than a forecast.
  assert.ok(
    rows.every((r) => r.caveat?.includes('not a forecast')),
    'and every row says what it is',
  )
})

/**
 * The dispatch writes the description and can never write over the disclosure.
 *
 * `narrate-indicators.js` puts a `standing` sentence on each indicator in
 * `/api/trends.json`, and the row prefers it — that is the whole point, since
 * before it twelve attention rows shared one paragraph about what a pageview
 * is. The risk that came with it is that the odds block's provenance line was
 * living in the same field, so a model that wrote a good description would have
 * silently deleted the statement that a prediction market is a bet. Two fields,
 * and this is the test that says why there are two.
 */
test('generated prose replaces the description and never the provenance', () => {
  const withStanding = {
    ...poly('poly-1', 'Will the thing happen?', steady(20, 10, 30)),
    standing: 'A market on whether the thing happens by the deadline.',
  }
  const [row] = oddsEntries([withStanding], 30, NOW)
  assert.equal(row.note, 'A market on whether the thing happens by the deadline.')
  assert.ok(row.caveat?.includes('not a forecast'), 'the disclosure survives a written description')

  // And with no `standing` the row still says something rather than nothing.
  const [bare] = oddsEntries([poly('poly-2', 'Will it?', steady(20, 10, 30))], 30, NOW)
  assert.ok(bare.note && bare.note.length > 0, 'a payload without the stage still describes the row')
  assert.ok(bare.caveat?.includes('not a forecast'))
})

test('attention has no answer at the day step', () => {
  // Pageviews are strongly day-of-week seasonal, so yesterday against the day
  // before is mostly the calendar — a real number measuring the weekend.
  const wiki = (id, values) => ({
    id,
    label: `${id} — Wikipedia views`,
    source: 'wikipedia',
    cadence: 'daily',
    unit: 'views/day',
    values,
    periods: dailyPeriods('2026-07-30', values.length),
    asOf: '2026-07-30',
    sourceLabel: 'Wikipedia pageviews',
  })
  // Scaled ×50 from the shapes this fixture used to carry (100→400 and
  // 900→300), for one reason and it is not the metric: both series have to clear
  // `MIN_ATTENTION_LEVEL` or the floor culls them and `week` is empty, which
  // would have this test reporting green about the *day step* while measuring
  // the floor. The ratios are untouched, so what it pins is untouched.
  const feed = [wiki('Iran', steady(20, 5000, 20000)), wiki('Ukraine', steady(20, 45000, 15000))]
  assert.deepEqual(attentionEntries(feed, 1, NOW), [])
  const week = attentionEntries(feed, 7, NOW)
  assert.equal(week.length, 2)
  // Ukraine either way — it moves further in both views and proportion — so this
  // line pins the day-step rule above it and says nothing about the metric. It
  // used to claim it was pinning "ranked as a percentage", which it never was.
  // The metric is pinned by the test below.
  assert.equal(week[0].label, 'Ukraine', 'and the block ranks by how far a series moved')
})

/**
 * Attention ranks on percentage **above a readership floor**, and the floor is
 * the whole of it.
 *
 * Two failures are pinned here, and they are mirror images. Ranked on a bare
 * percentage, **Wildfire** at 1,132 views moved 219 and outranked **Donald
 * Trump** at 34,427 moving 2,365 — a move eleven times smaller winning on a base
 * thirty times smaller. Ranked on views moved instead, the articles with the
 * most views to move are the same articles every day, and the block printed
 * `United States · India · Artificial intelligence` on Monday and again on
 * Tuesday: a membership that is a constant, which a reader reported.
 *
 * The floor is what lets a percentage do the job it is good at — finding the
 * article that moved unusually rather than the one that is merely large — and
 * the two cases below are constructed so that each metric fails one of them.
 */
test('attention needs a readership before a percentage can rank it', () => {
  const wiki = (id, values) => ({
    id,
    label: `${id} — Wikipedia views`,
    source: 'wikipedia',
    cadence: 'daily',
    unit: 'views/day',
    values,
    periods: dailyPeriods('2026-07-30', values.length),
    asOf: '2026-07-30',
    sourceLabel: 'Wikipedia pageviews',
  })
  const flatThen = (base, last) => [...Array(19).fill(base), last]

  // (1) Small denominators are excluded rather than out-ranked. Wildfire's
  // median is 1,000 — under the floor — so it never reaches the comparison that
  // a bare percentage would have let it win.
  const small = attentionEntries(
    [wiki('Wildfire', flatThen(1000, 1200)), wiki('Trump', flatThen(30000, 27000))],
    7,
    NOW,
  )
  assert.deepEqual(small.map((r) => r.label), ['Trump'], 'the noise floor never ranks')

  // (2) Above the floor, the *proportional* move wins — which is what stops the
  // block being the same three large articles every day. `Quiet` moves 6,000
  // views against `Huge`'s 9,000 and must still lead, because 20% is the unusual
  // thing here and 9% is a large article having an ordinary week.
  const both = attentionEntries(
    [wiki('Huge', flatThen(100000, 91000)), wiki('Quiet', flatThen(30000, 36000))],
    7,
    NOW,
  )
  assert.deepEqual(
    both.map((r) => r.label),
    ['Quiet', 'Huge'],
    'ranked on how far it moved, not on how large it already was',
  )
  // The figure is the percentage the ranking used, so the ordering is derivable
  // from the row rather than from a number that is nowhere on screen.
  assert.ok(Math.abs(both[0].pct - 20) < 0.01, 'printed as its own percentage')
})

// --- The events calendar ----------------------------------------------------

const event = (id, date, extra = {}) => ({
  id,
  title: id,
  institution: 'Test Institution',
  kind: 'central-bank',
  date,
  ...extra,
})

test('events sort soonest first, and a past one drops off entirely', () => {
  const events = [
    event('fomc', '2026-09-16'),
    event('ecb', '2026-08-07'), // already past on the reference instant below
    event('boe', '2026-08-20'),
  ]
  const entries = eventEntries(events, Date.UTC(2026, 7, 8))
  assert.deepEqual(
    entries.map((e) => e.id),
    ['boe', 'fomc'],
    'nearest first, and the past ECB date is gone rather than sorted last',
  )
  assert.equal(entries[0].daysUntil, 12, 'whole days at day granularity')
})

test('an event scheduled for today still counts as next, not overdue', () => {
  const entries = eventEntries([event('boe', '2026-08-08')], Date.UTC(2026, 7, 8, 18))
  assert.equal(entries.length, 1)
  assert.equal(entries[0].daysUntil, 0)
})

test('the countdown hands off from a phrase to a bare date', () => {
  assert.equal(eventCountdown(0, '2026-08-08'), 'today')
  assert.equal(eventCountdown(1, '2026-08-09'), 'tomorrow')
  assert.equal(eventCountdown(13, '2026-08-21'), 'in 13d')
  // Past the point a countdown is a useful picture, the date itself —
  // `shortDate` drops the year, since this map's events are all near-term.
  assert.equal(eventCountdown(14, '2026-08-22'), '22 Aug')
})

// --- One exchange, over the range --------------------------------------------

/** An exchange with a daily series ending on `asOf`, last close `last`. */
const exchangeOf = (id, values, asOf, over = {}) => {
  const prev = values[values.length - 2]
  const last = values[values.length - 1]
  return {
    id,
    name: `${id} exchange`,
    indexName: id.toUpperCase(),
    city: id,
    iso2: 'XX',
    lat: 0,
    lng: 0,
    level: last,
    changePct: ((last - prev) / prev) * 100,
    currency: 'USD',
    tz: 'UTC',
    sessionStart: '09:00',
    sessionEnd: '17:00',
    days: [1, 2, 3, 4, 5],
    series: { periods: dailyPeriods(asOf, values.length), values },
    asOf,
    sourceLabel: 'test',
    blurb: '',
    ...over,
  }
}

/**
 * A mark, a panel row and a card's hero are one exchange's move over the range
 * the timeline is set to. Two things have to hold for that to be safe: at the
 * day step it is still the day's move the mark always drew, and one exchange is
 * windowed on its own calendar, not on the block's.
 */
test('one exchange reads the range on its own last session', () => {
  // Saturday. Riyadh's week ended on Thursday; New York's on Friday.
  const now = Date.parse('2026-10-10T12:00:00Z')
  const riyadh = exchangeOf('tadawul', [100, 101, 102, 103, 104, 105, 106, 104.94], '2026-10-08')
  const newYork = exchangeOf('nyse', [200, 200, 200, 200, 200, 200, 200, 202], '2026-10-09')

  // The day step is `changePct`, to the digit.
  assert.equal(exchangeReading(riyadh, 1, now).pct, riyadh.changePct)
  assert.equal(exchangeReading(newYork, 1, now).pct, newYork.changePct)

  // Under one edge for both (Friday, the block's) Riyadh has no day at all:
  // this is the four blank exchanges of 2026-10-10.
  const blockEdge = lastTradedDay([riyadh, newYork].map((m) => ({ periods: m.series.periods, asOf: m.asOf })))
  const underBlock = sparkInput(
    [{ values: riyadh.series.values, periods: riyadh.series.periods, asOf: riyadh.asOf, pct: riyadh.changePct }],
    1,
    now,
    blockEdge,
  )
  assert.equal(underBlock ? readingOf(underBlock) : null, null)

  // Over three days it is last against first of its own three days.
  const three = exchangeReading(riyadh, 3, now)
  assert.ok(Math.abs(three.pct - ((104.94 - 104) / 104) * 100) < 1e-9, `three days read ${three.figure}`)
  assert.equal(three.figure, '+0.9%')

  // A series that has stopped is no reading, at any range.
  const dead = exchangeOf('gone', [50, 60], '2026-09-20')
  for (const days of [1, 7, 30, 90]) assert.equal(exchangeReading(dead, days, now), null)

  // A long weekend is not a stopped series. Tokyo closes on Friday the 9th, is
  // shut on Monday the 12th, and on Tuesday morning its last close is four
  // days old: under the rail's three-day age rule its mark, its row and its
  // card all went blank until Tuesday's close was published.
  const tuesday = Date.parse('2026-10-13T02:00:00Z')
  const tokyo = exchangeOf('tse', Array.from({ length: 40 }, (_, i) => 100 + i), '2026-10-09')
  for (const days of [1, 7, 30]) {
    assert.ok(exchangeReading(tokyo, days, tuesday), `a reading at ${days}d, four days after the last close`)
  }
  assert.equal(exchangeReading(tokyo, 1, tuesday).pct, tokyo.changePct, 'the last session’s move')
  // Through a week's public holiday too, and not much past it.
  const day = 86_400_000
  const close = Date.parse('2026-10-09T00:00:00Z')
  assert.ok(exchangeReading(tokyo, 7, close + EXCHANGE_DEAD_DAYS * day))
  assert.equal(exchangeReading(tokyo, 7, close + (EXCHANGE_DEAD_DAYS + 1) * day), null)

  // No series at all: the day's move rides the payload, and nothing longer does.
  const bare = { ...exchangeOf('bare', [10, 11], '2026-10-09'), series: undefined }
  assert.equal(exchangeReading(bare, 1, now).pct, bare.changePct)
  assert.equal(exchangeReading(bare, 7, now), null)
})

test('the marks, the counts and the reading agree at every range', () => {
  const now = Date.parse('2026-10-10T12:00:00Z')
  const up = Array.from({ length: 40 }, (_, i) => 100 + i)
  const down = Array.from({ length: 40 }, (_, i) => 200 - i * 2)
  // Up over every range and down on the day: the case a tick and a label
  // could disagree on if they were two calculations.
  const mixed = [...up.slice(0, 39), up[38] - 1]
  const markets = [
    exchangeOf('rise', up, '2026-10-09'),
    exchangeOf('fall', down, '2026-10-09'),
    exchangeOf('mixed', mixed, '2026-10-09'),
    exchangeOf('level', Array.from({ length: 40 }, () => 100), '2026-10-09'),
    exchangeOf('gone', [50, 60], '2026-09-01'),
  ]
  for (const days of [1, 3, 7, 30, 90]) {
    const { features } = marketCollection(markets, days, now)
    const tally = marketTally(markets, days, now)
    const dirs = features.map((f) => f.properties.dir)
    assert.equal(tally.up, dirs.filter((d) => d > 0).length, `${days}d: the count of risers is the count of up ticks`)
    assert.equal(tally.down, dirs.filter((d) => d < 0).length, `${days}d: fallers`)
    assert.equal(tally.up + tally.down + tally.flat, markets.length)
    for (const f of features) {
      const p = f.properties
      const reading = exchangeReading(markets.find((m) => m.id === p.id), days, now)
      assert.equal(p.dir, reading ? marketDirection(reading.pct) : 0, `${days}d ${p.id}: the tick is the reading’s direction`)
      // Unsigned, and the same digits the reading prints.
      assert.equal(p.label, reading ? reading.figure.replace(/^[+−]/, '') : '', `${days}d ${p.id}: the numeral is the reading`)
      assert.ok(p.mag >= 0 && p.mag <= 1)
      assert.ok(Math.abs(p.mag - Math.min(1, p.abs / moveCap(days))) < 1e-12)
      // The counts were made from these, and hand them back: a caller that
      // orders the rows does not compute thirty readings again per comparison.
      assert.equal(tally.moves.get(markets.find((m) => m.id === p.id)), p.change)
    }
    // No reading is a flat tick with no numeral, and is counted flat.
    const gone = features.find((f) => f.properties.id === 'gone').properties
    assert.equal(gone.dir, 0)
    assert.equal(gone.label, '')
  }
  // The mixed case, said outright: down on the day, up over the week.
  const day = marketCollection(markets, 1, now).features.find((f) => f.properties.id === 'mixed').properties
  const week = marketCollection(markets, 7, now).features.find((f) => f.properties.id === 'mixed').properties
  assert.equal(day.dir, -1)
  assert.equal(week.dir, 1)
  // A 3% day is as large as a mark gets; so is 16% over a month, not 3%.
  assert.equal(moveCap(1), 3)
  assert.ok(Math.abs(moveCap(30) - 3 * Math.sqrt(30)) < 1e-12)
})

// --- A story on a chart --------------------------------------------------------

test('a story is placed on the observation of its own day, or nowhere', () => {
  // Weekday closes, Monday 5 October to Friday 9 October.
  const dates = seriesDates(['Oct 5', 'Oct 6', 'Oct 7', 'Oct 8', 'Oct 9'], '2026-10-09')
  assert.deepEqual(
    citedMarks(dates, [
      { date: '2026-10-07T16:20:00Z' },
      { date: '2026-10-09' },
      // A Saturday: Friday's close came before it. Unmarked, not moved back.
      { date: '2026-10-10T08:00:00Z' },
      { date: 'not a date' },
      {},
    ]),
    [2, 4, null, null, null],
  )
  // A series whose dates could not be rebuilt places nothing.
  assert.deepEqual(citedMarks(null, [{ date: '2026-10-07' }]), [null])
})

// --- A record -----------------------------------------------------------------

test('a record is said only when it has stood, and only as far back as the chart goes', () => {
  const labels = (n) => Array.from({ length: n }, (_, i) => `d${i}`)
  // Thirty observations under 100, then 101: nothing on the chart is as high.
  const high = [...Array.from({ length: 30 }, (_, i) => 90 + (i % 5)), 101]
  assert.deepEqual(seriesRecord(high, labels(31)), { extreme: 'high', since: null, run: 30 })
  // The chart's span is the claim's limit: `in a month`, never `ever`.
  assert.equal(recordLine(high, labels(31), undefined, { spanDays: 31 }), 'Highest in a month.')
  assert.equal(recordLine(high, labels(31), undefined, { spanDays: 92 }), 'Highest in three months.')
  assert.equal(recordLine(high, labels(31)), undefined, 'no span, no sentence about it')

  // A higher reading 25 observations back: the record has stood since then.
  const since = [...high.slice(0, 5), 120, ...Array.from({ length: 25 }, () => 95), 101]
  assert.equal(recordLine(since, labels(since.length)), 'Highest since d5.')
  assert.equal(recordLine(since.map((v) => -v), labels(since.length), TRAFFIC_RECORD), 'Fewest ships since d5.')

  // A five-day high is most weeks: not a line.
  const brief = [...Array.from({ length: 30 }, () => 100), 99, 98, 97, 96, 99.5]
  assert.equal(seriesRecord(brief, labels(brief.length)).run, 4)
  assert.equal(recordLine(brief, labels(brief.length)), undefined)
  // A tie has not passed anything, and a gap makes "since" unanswerable.
  assert.equal(seriesRecord([100, 100], labels(2)), null)
  assert.equal(seriesRecord([100, Number.NaN, 101], labels(3)), null)
  assert.equal(seriesRecord([100, 101], ['only-one-label']), null)
})

test('a missing record date suppresses the caption without erasing the record', () => {
  const values = [5, 1, 2, 3]
  const opts = { min: 2, spanDays: 31 }
  for (const label of [undefined, '', '  ']) {
    const periods = [label, 'b', 'c', 'd']
    assert.deepEqual(seriesRecord(values, periods), { extreme: 'high', since: label ?? null, run: 2 })
    assert.equal(recordLine(values, periods, undefined, opts), undefined)
  }
  for (const spanDays of [NaN, Infinity, -Infinity, 0, -31]) {
    const dates = ['a', 'b', 'c', 'd']
    assert.equal(recordLine([0, 1, 2, 3], dates, undefined, { ...opts, spanDays }), undefined)
    assert.equal(recordLine(values, dates, undefined, { ...opts, spanDays }), 'Highest since a.')
  }
})

// --- Flagged markets ---------------------------------------------------------

/** One signal as `/api/market-signals.json` publishes it, valid to the shared guard. */
const signalOf = (id, pattern, over = {}) => ({
  id,
  eventId: `${id}:2026-10-09`,
  revision: 'r1',
  title: 'BIST 100',
  exchange: 'Borsa Istanbul',
  city: 'Istanbul',
  sourceLabel: 'Yahoo Finance',
  asOf: '2026-10-09',
  pattern: { sessions: 20, changePct: -15.2, direction: -1, score: 3, startDate: '2026-09-11', endDate: '2026-10-09', ...pattern },
  series: { values: [100, 84.8], dates: ['2026-09-11', '2026-10-09'] },
  facts: 'BIST 100 fell 15.2% over 20 sessions.',
  commentary: '',
  citations: [],
  ...over,
})
const snapshotOf = (signals, generatedAt = '2026-10-10T08:00:00Z') => ({ version: 1, generatedAt, signals })

test('a flag is live for a week, belongs to one exchange, and says what it is in words', () => {
  const now = Date.parse('2026-10-10T12:00:00Z')
  const bist = signalOf('mkt:bist', { kind: 'monthly' })
  const sp = signalOf('sp500', { kind: 'sharp', sessions: 1, changePct: 2.4, direction: 1 })
  const live = liveSignals(snapshotOf([bist, sp]), now)
  assert.equal(live.length, 2)

  // Joined on `mkt:<exchange id>` and nothing looser: an index from the trends
  // feed has no mark on this map.
  assert.equal(signalFor('bist', live), live[0])
  assert.equal(signalFor('nyse', live), undefined)
  assert.equal(signalFor('sp500', live), undefined)

  // The app's gate, on both dates. A pipeline that stopped must not leave last
  // month's streak marked for good.
  assert.deepEqual(liveSignals(snapshotOf([bist], '2026-10-01T08:00:00Z'), now), [], 'an old snapshot')
  const stale = signalOf('mkt:bist', { kind: 'monthly', startDate: '2026-09-01', endDate: '2026-09-30' }, {
    asOf: '2026-09-30',
    series: { values: [100, 84.8], dates: ['2026-09-01', '2026-09-30'] },
  })
  assert.deepEqual(liveSignals(snapshotOf([stale]), now), [], 'an old run in a fresh snapshot')
  // Anything the shared guard refuses is no flags, never a throw.
  for (const bad of [null, undefined, {}, { version: 2, generatedAt: 'x', signals: [] }, snapshotOf([{ id: 'mkt:x' }])]) {
    assert.deepEqual(liveSignals(bad, now), [])
  }

  // The words carry the direction: there is no coloured chip beside a caption.
  assert.equal(patternLine(bist.pattern), 'Month-long fall, 15.2% over 20 sessions')
  assert.equal(patternLine(sp.pattern), 'Sharp rise, 2.4% over 1 session')
  assert.equal(patternLabel({ ...bist.pattern, kind: 'streak', direction: 1 }), 'Rising streak')
  assert.equal(patternLabel({ ...bist.pattern, kind: 'weekly' }), 'Week-long fall')
  assert.equal(patternLabel({ ...bist.pattern, kind: 'reversal' }), 'Reversal')
  assert.equal(patternLabel({ ...bist.pattern, kind: 'divergence' }), 'Apart from its peers')
  // Those two name a shape and not a direction, so their figure carries the sign.
  assert.equal(patternLine({ ...bist.pattern, kind: 'reversal' }), 'Reversal, −15.2% over 20 sessions')
  assert.equal(patternLine({ ...sp.pattern, kind: 'divergence' }), 'Apart from its peers, +2.4% over 1 session')
})

test('a flagged market is a doubled tick with its name first, on the map and in the panel', () => {
  const now = Date.parse('2026-10-10T12:00:00Z')
  const fall = Array.from({ length: 40 }, (_, i) => 200 - i * 2)
  const rise = Array.from({ length: 40 }, (_, i) => 100 + i)
  const markets = [exchangeOf('bist', fall, '2026-10-09'), exchangeOf('nyse', rise, '2026-10-09')]
  const flagged = liveSignals(snapshotOf([signalOf('mkt:bist', { kind: 'monthly' })]), now)

  const props = Object.fromEntries(
    marketCollection(markets, 7, now, flagged).features.map((f) => [f.properties.id, f.properties]),
  )
  assert.equal(props.bist.flag, 1)
  assert.equal(props.nyse.flag, 0)
  assert.equal(marketCollection(markets, 7, now).features[0].properties.flag, 0, 'no signals, no flags')

  // Every doubled glyph is reachable from the mark's `icon-image`, or the image
  // is registered and never drawn. The level one too: a run flagged over a
  // month is often flat on the day, and it fell back to the plain bar and
  // stopped being marked at all.
  const icon = marketLayout()['icon-image']
  const text = JSON.stringify(icon)
  assert.ok(['tick-up-flag', 'tick-down-flag', 'tick-flat-flag'].every((id) => text.includes(id)))
  // The flag is asked before the flat band, or a level flagged market is `tick-flat`.
  assert.ok(text.indexOf('"flag"') < text.indexOf('tick-flat"'))
  // And the name asks before a larger, unflagged move does: lower sorts first.
  const key = JSON.stringify(marketLabelLayout()['symbol-sort-key'])
  assert.ok(key.includes('"flag"') && key.includes('"abs"'))

  withDom(() => {
    // jsdom has the element and not its methods; the panel is a `<dialog>`.
    const dialog = globalThis.window.HTMLDialogElement.prototype
    dialog.show = function show() { this.setAttribute('open', '') }
    dialog.close = function close() { this.removeAttribute('open') }
    const strip = createMarketStrip({ rangeDays: 7, onSelect() {}, onQuote() {}, onStrait() {} })
    const realNow = Date.now
    Date.now = () => now
    try {
      strip.update(markets, now)
      strip.setFlags(flagged)
      // The panel is built on a press.
      strip.element.querySelector('.map-markets-group, .map-markets-summary').dispatchEvent(
        new globalThis.window.MouseEvent('click', { bubbles: true }),
      )
    } finally {
      Date.now = realNow
    }
    const rows = [...globalThis.document.querySelectorAll('.map-markets-row-item')]
    const bist = rows.find((r) => r.textContent.includes('BIST'))
    const nyse = rows.find((r) => r.textContent.includes('NYSE'))
    assert.ok(bist && nyse, 'the panel lists both exchanges')
    assert.equal(bist.querySelector('.map-markets-row-note').textContent, 'Month-long fall, 15.2% over 20 sessions')
    assert.equal(nyse.querySelector('.map-markets-row-note'), null)
    assert.match(globalThis.document.querySelector('.map-markets-panel').textContent, /1 flagged/)
    strip.destroy()
  })
})

test('the exchanges’ panel covers the days their row printed', () => {
  // On a Sunday the last session anywhere was Friday. The row windows on that
  // session (`lastTradedDay`) and the panel it opens windowed on the wall
  // clock, so one press apart the same thirty exchanges read −0.9% and +0.8%
  // "over the past 3 days". Here the two windows are made to disagree in sign:
  // Tuesday to Friday is a fall, Thursday to Friday a rise.
  const now = Date.parse('2026-10-11T12:00:00Z')
  const shape = (base) => [...Array.from({ length: 37 }, () => base), base, base * 0.9, base * 0.95]
  const markets = [exchangeOf('bist', shape(100), '2026-10-09'), exchangeOf('nyse', shape(200), '2026-10-09')]

  withDom(() => {
    const dialog = globalThis.window.HTMLDialogElement.prototype
    dialog.show = function show() { this.setAttribute('open', '') }
    dialog.close = function close() { this.removeAttribute('open') }
    const strip = createMarketStrip({ rangeDays: 3, onSelect() {}, onQuote() {}, onStrait() {} })
    const realNow = Date.now
    Date.now = () => now
    let row
    try {
      strip.update(markets, now)
      row = strip.element.querySelector('.map-markets-group, .map-markets-summary')
      row.dispatchEvent(new globalThis.window.MouseEvent('click', { bubbles: true }))
    } finally {
      Date.now = realNow
    }
    const printed = row.querySelector('.map-markets-window').textContent
    assert.match(printed, /^−5\.0%/, 'the row is the fall since Tuesday’s close')
    const figure = globalThis.document.querySelector('.map-markets-panel-figure')
    assert.equal(figure.hasAttribute('hidden'), false, 'the panel draws the group')
    assert.equal(
      figure.querySelector('.map-markets-panel-change').textContent,
      printed,
      'and states the move its row states',
    )
    strip.destroy()
  })
})

/**
 * The map's own font is four files a face, generated from Source Sans 3
 * (`scripts/build/glyphs.mjs`). A character outside their ranges is a request
 * for a range file that does not exist, and the label it is in never draws; one
 * inside a range the font lacks draws as a gap. `ribbonPct` prints a minus sign
 * (U+2212), which is outside both, so a strait's move is signed with a plus and
 * an en dash and a market's is not signed at all.
 */
test('every character a map label prints is a glyph the site ships', () => {
  const glyphs = new Set()
  for (const face of ['Regular', 'Bold']) {
    const dir = join(ROOT, 'public/basemap/fonts', `Source Sans 3 ${face}`)
    for (const file of readdirSync(dir)) {
      new PbfReader(readFileSync(join(dir, file))).readFields((tag, _, pbf) => {
        if (tag !== 1) return
        pbf.readMessage((t, __, stack) => {
          if (t !== 3) return
          stack.readMessage((g, ___, glyph) => {
            if (g === 1) glyphs.add(glyph.readVarint())
          }, null)
        }, null)
      }, null)
    }
  }
  assert.ok(glyphs.has(0x2013) && glyphs.has(0xe3), 'the en dash and ã are in the font')
  const shipped = (text) => [...text].every((ch) => glyphs.has(/** @type {number} */ (ch.codePointAt(0))))
  const now = Date.parse('2026-10-10T12:00:00Z')
  const asOf = '2026-10-09'
  const fall = Array.from({ length: 40 }, (_, i) => 200 - i * 2)
  const rise = Array.from({ length: 40 }, (_, i) => 100 + i)
  const markets = [
    exchangeOf('fall', fall, asOf, { city: 'São Paulo' }),
    exchangeOf('rise', rise, asOf, { city: 'Yafa' }),
  ]
  const strait = (id, name, total) => ({
    id,
    name,
    lat: 0,
    lng: 0,
    primaryField: 'n_total',
    delta7vs90: { n_total: -0.4 },
    series: { periods: dailyPeriods(asOf, total.length), total },
    asOf,
  })
  const straits = [
    strait('hormuz', 'Strait of Hormuz', fall),
    strait('suez', 'Suez Canal', rise),
    strait('elsewhere', 'Some Other Strait', rise),
  ]
  for (const days of [1, 3, 7, 30]) {
    for (const f of marketCollection(markets, days, now).features) {
      assert.ok(shipped(`${f.properties.city} ${f.properties.label}`), `market label: ${f.properties.city} ${f.properties.label}`)
      assert.doesNotMatch(f.properties.label, /^[+−–-]/, 'a market’s figure is unsigned: its tick is the sign')
    }
    const props = straitCollection(straits, days, now).features.map((f) => f.properties)
    for (const p of props) {
      assert.ok(shipped(`${p.short} ${p.move}`), `strait label: ${p.short} ${p.move}`)
    }
    // No glyph on a strait says which way the range went, so the label does.
    assert.match(props[0].move, /^–\d/, `a falling strait is signed with an en dash: ${props[0].move}`)
    assert.match(props[1].move, /^\+\d/, `a rising one with a plus: ${props[1].move}`)
  }
  const [hormuz, suez, other] = straitCollection(straits, 7, now).features.map((f) => f.properties)
  assert.equal(hormuz.short, 'Hormuz', 'the name, cut to what tells it apart')
  assert.equal(suez.short, 'Suez')
  assert.equal(other.short, 'Some Other Strait', 'a strait the table does not know keeps its name')
  // The glyph is still the week against the 90-day average, whatever the range.
  assert.equal(hormuz.disrupted, 1)
  assert.equal(hormuz.direction, -1)
})

/**
 * A strait reads its week's mean, and the block ends where PortWatch does.
 *
 * Two failures, both off the live payload of 2026-10-10. A strait's row fed the
 * raw daily count to the window, so Hormuz, 42% under its 90-day average and
 * ending `4, 0, 4, 2, 4`, printed +100% at the 7d step. And the window ended at
 * the wall clock while PortWatch runs six days behind, so at the default 3d
 * step every strait printed a dotted rule and `6d`.
 */
test('a strait row reads the week’s mean, and has a reading at the default range', () => {
  // Twenty days at forty ships, then a collapse that ends on the Hormuz tail.
  const total = [...Array.from({ length: 20 }, () => 40), 30, 22, 14, 8, 5, 4, 0, 4, 2, 4]
  const asOf = '2026-10-04'
  const hormuz = {
    id: 'hormuz',
    name: 'Strait of Hormuz',
    lat: 26.3,
    lng: 56.9,
    primaryField: 'n_total',
    delta7vs90: { n_total: -0.42 },
    series: { periods: dailyPeriods(asOf, total.length), total },
    asOf,
  }

  const week = straitSeries(hormuz)
  assert.equal(week.values.length, total.length - 6, 'from the first day with a week behind it')
  assert.equal(week.periods.length, week.values.length)
  assert.equal(week.periods.at(-1), hormuz.series.periods.at(-1), 'still ending on the last day counted')
  // To one decimal, as the build publishes the same series.
  assert.equal(week.values.at(-1), Math.round(((8 + 5 + 4 + 0 + 4 + 2 + 4) / 7) * 10) / 10)
  assert.equal(straitSeries({ series: { periods: [], total: [1, 2, 3] }, asOf }), null, 'under a week and a day is no line')
  // The cut is the shared one the build publishes the strait's indicator series
  // with: the row, the label, the card and `/e/cp:hormuz` read one series.
  assert.deepEqual(
    { values: week.values, periods: week.periods },
    weekMeanSeries(hormuz.series.total, hormuz.series.periods),
  )

  // A lag is not a stop. Six days behind, the card states its moves; three
  // weeks without a count, PortWatch has stopped and there is no move to state.
  const day = 86_400_000
  const last = Date.parse(`${asOf}T00:00:00Z`)
  assert.ok(straitReading(hormuz, 7, last + 6 * day))
  assert.ok(straitReading(hormuz, 7, last + STRAIT_DEAD_DAYS * day))
  assert.equal(straitReading(hormuz, 7, last + (STRAIT_DEAD_DAYS + 1) * day), null)
  const stopped = straitCollection([hormuz], 7, last + (STRAIT_DEAD_DAYS + 1) * day).features[0].properties
  assert.equal(stopped.move, '', 'the label names a stopped strait and gives it no move')
  assert.equal(stopped.short, 'Hormuz')

  // Six days after the last count, which is where PortWatch usually is.
  const now = Date.parse('2026-10-10T12:00:00Z')
  const edge = lastTradedDay([{ periods: week.periods, asOf }])
  const member = [{ values: week.values, periods: week.periods, asOf, pct: 0 }]
  for (const days of [3, 7, 30]) {
    const reading = readingOf(sparkInput(member, days, now, edge))
    assert.ok(reading, `a reading at the ${days}d step`)
    assert.ok(reading.pct < 0, `Hormuz is down over ${days} days, not ${reading.figure}`)
  }
  // Against the wall clock there is nothing inside three days, which is the
  // dotted rule the block's own edge exists to end.
  assert.equal(sparkInput(member, 3, now), null)

  withDom(() => {
    const strip = createMarketStrip({ rangeDays: 3, onSelect() {}, onQuote() {}, onStrait() {} })
    const realNow = Date.now
    Date.now = () => now
    try {
      strip.setStraits([hormuz])
    } finally {
      Date.now = realNow
    }
    const row = strip.element.querySelector('.map-markets-straits .map-markets-summary')
    assert.equal(row.querySelector('.map-markets-nil'), null, 'a figure, not a dotted rule')
    assert.match(row.querySelector('.map-markets-window').textContent, /^−\d/, 'and it is a fall')
    assert.equal(row.querySelector('.map-markets-age').textContent, '6d', 'still said to be six days old')
    strip.destroy()
  })
})

/**
 * Chokepoint rows are rebuilt whole on every `setStraits`, not a persistent
 * node `trigger` is rewired onto.
 *
 * This block used to be one composite "straits" row, created once and reused,
 * with a click-through panel behind it — and `trigger` ran repeatedly on that
 * *persistent* node, once per `setStraits`, which on a range press (`redraw`)
 * added another `click` listener each time and made the panel toggle once per
 * accumulated listener. Replaced (2026-08-08) with rows built the same way
 * `world`/`odds`/`attention` already are: `fillInstruments` replaces the
 * block's children wholesale every call, so there is no persistent node left
 * for a listener to accumulate on — a redraw cannot leak here by
 * construction, which this test pins rather than assumes.
 */
test('a redrawn chokepoint block has exactly one row per strait, ranked by delta7vs90', () => {
  withDom(() => {
    const clicked = []
    const strip = createMarketStrip({
      rangeDays: 90,
      onSelect() {},
      onQuote() {},
      onStrait(id) {
        clicked.push(id)
      },
    })
    const points = [
      {
        id: 'hormuz',
        name: 'Strait of Hormuz',
        lat: 26.3,
        lng: 56.9,
        primaryField: 'n_total',
        delta7vs90: { n_total: -0.05 },
        series: { periods: dailyPeriods('2026-08-03', 30), total: ramp(30) },
        asOf: '2026-08-03',
      },
      {
        id: 'malacca',
        name: 'Strait of Malacca',
        lat: 2.8,
        lng: 101.4,
        primaryField: 'n_total',
        delta7vs90: { n_total: 0.2 },
        series: { periods: dailyPeriods('2026-08-03', 30), total: ramp(30) },
        asOf: '2026-08-03',
      },
    ]
    // Twice, which is exactly what one range press already costs.
    strip.setStraits(points)
    strip.setStraits(points)

    const rows = strip.element.querySelectorAll('.map-markets-straits .map-markets-summary')
    assert.equal(rows.length, 2, 'one row per strait, not one accumulated per redraw')
    // Ranked by |delta7vs90.n_total| descending: Malacca (0.2) before Hormuz (0.05).
    assert.ok(rows[0].textContent.includes('Malacca'), 'the bigger mover leads')

    rows[0].dispatchEvent(new globalThis.window.MouseEvent('click', { bubbles: true }))
    assert.deepEqual(clicked, ['malacca'], 'a press flies straight to the strait, once')
    strip.destroy()
  })
})

/**
 * The detail panel opens over the map, and the map has furniture up there.
 *
 * `placePanel` anchors the panel's right edge to the rail's inner edge and its
 * top to the row that was pressed. `.map-mapctl.is-right` — the ground picker,
 * its ramp and the `key` disclosure — stands in the canvas's top-right corner,
 * which is the *same* corner: the two always overlap horizontally, so whether
 * they collide is decided entirely by the pressed row's height. Measured on the
 * built map at 1896×913, the money block's first row opened a panel at y=65
 * over a control box running 16→107, covering the whole 190×24 `key` button and
 * slicing the ramp through the middle. Two of thirty rows can reach it, which is
 * why it survived: nobody presses `markets` while reading the legend.
 *
 * The side is not what gives. Four panels opened from four rows have to start on
 * one column — the argument `placePanel`'s own docblock makes at length — so the
 * top moves instead, and only as far as the window's foot still allows.
 */
test('a panel opened from the top of the rail clears the map’s own controls', () => {
  // The measured geometry: control box 16→107, the money block's first row at
  // 65, a 384px panel (the `max-height` cap a fifteen-exchange list hits).
  const top = dockedPanelTop({ rowTop: 65, clearBottom: 107, panelH: 384, viewportH: 913 })
  assert.equal(top, 117, 'pushed below the control box, not left over it')
  assert.ok(top >= 107 + 10, 'and clear of it by the same gap every other edge uses')
})

test('a row already below the controls is not moved at all', () => {
  // `attention`, mid-rail. The push is a `max`, so it is a no-op wherever the
  // row is already lower — the row still decides the top for 28 of 30 rows.
  assert.equal(
    dockedPanelTop({ rowTop: 430, clearBottom: 107, panelH: 384, viewportH: 913 }),
    430,
  )
})

test('the window’s foot outranks the controls, so a panel is never below the fold', () => {
  // A short viewport that cannot hold the control box and the panel together.
  // Overlapping the controls again is the right failure: a covered control is
  // one press from being uncovered, and a panel hanging off the screen is not.
  const top = dockedPanelTop({ rowTop: 300, clearBottom: 107, panelH: 384, viewportH: 460 })
  assert.equal(top, 66, 'clamped to the foot')
  assert.ok(top + 384 <= 460 - 10, 'the panel ends inside the window')
})

test('with no control box the term drops out entirely', () => {
  // The layout below `NARROW_PX`, where the controls are back in the panel the
  // phone opens and there is no floating cluster to clear.
  assert.equal(
    dockedPanelTop({ rowTop: 20, clearBottom: null, panelH: 200, viewportH: 913 }),
    20,
  )
  // And the top edge is still a floor, so a row scrolled above the viewport
  // cannot drag the panel off it.
  assert.equal(
    dockedPanelTop({ rowTop: -40, clearBottom: null, panelH: 200, viewportH: 913 }),
    10,
  )
})

/**
 * The exchange tally is windowed against the market's week, not the calendar's.
 *
 * `blockEdge` was added on 2026-08-03 for the `world` block, on an argument
 * written entirely about weekday instruments: a three-day window ending on a
 * Monday is `[Fri, Mon]` — one close and two days on which nothing traded — so
 * `covered` finds a single observation and every row in the block draws a
 * dotted rule. It reached `worldEntries` and **not the exchange tally**, which
 * is a composite of thirty stock exchanges and therefore the most weekday-bound
 * row on the rail.
 *
 * Measured live on Monday 2026-08-10 at the map's own default range, the row
 * printed `24h +0.2%, 3d nothing, 7d +0.5%, 30d +1.7%, 90d +3.6%` — a control
 * whose middle rung is emptier than the rungs either side, which this suite's
 * own record calls unreadable, sitting beside `metals`, `crypto` and
 * `currencies` which all printed. Only the 24h step escaped, and only because
 * `FRESH_DAYS` tolerates three days back when no edge is supplied.
 */
test('a Monday does not empty the exchange composite', () => {
  // Three exchanges, closing Mon–Fri, last printing Friday 7 August.
  const members = ['a', 'b', 'c'].map(() => ({
    values: [100, 101, 102, 103, 104],
    periods: ['Aug 3', 'Aug 4', 'Aug 5', 'Aug 6', 'Aug 7'],
    asOf: '2026-08-07',
    pct: 0.5,
  }))
  const monday = Date.UTC(2026, 7, 10, 12)

  // The bug: windowed against the wall clock, a 3d window is [Aug 7, Aug 10]
  // and holds one close, so there is no segment to measure and no figure.
  assert.equal(
    sparkInput(members, 3, monday),
    null,
    'against the clock, a Monday leaves the block with one observation',
  )

  // The fix: the block's own last traded day is the right edge, so the window
  // is [Aug 4, Aug 7] and holds four closes.
  const edge = lastTradedDay(members)
  assert.equal(edge, Date.UTC(2026, 7, 7), 'the edge is Friday, from the labels')
  const withEdge = sparkInput(members, 3, monday, edge)
  assert.ok(withEdge, 'with the market’s own edge the composite draws')
  assert.ok(withEdge.values.length >= 2, 'and it is a segment, not a dot')
})

test('the block edge is the newest close any member reached', () => {
  // Tadawul trades Sun–Thu, so it legitimately prints on a day the Mon–Fri
  // exchanges do not — and the edge is the block's, so it takes the later one.
  const gulf = { values: [1, 2], periods: ['Aug 6', 'Aug 9'], asOf: '2026-08-09', pct: 0 }
  const west = { values: [1, 2], periods: ['Aug 6', 'Aug 7'], asOf: '2026-08-07', pct: 0 }
  assert.equal(lastTradedDay([west, gulf]), Date.UTC(2026, 7, 9))
  // A member with no usable dates cannot drag the edge anywhere.
  assert.equal(lastTradedDay([west, { values: [1, 2], pct: 0 }]), Date.UTC(2026, 7, 7))
  assert.equal(lastTradedDay([{ values: [1, 2], pct: 0 }]), undefined, 'no dates, no edge')
})

test('Escape on a group panel shuts the panel and stops there', () => {
  // The panel, the card under it and the camera all listen on `document`, where
  // `stopPropagation` stops nothing: the key shut the story card too.
  const fall = Array.from({ length: 40 }, (_, i) => 200 - i * 2)
  withDom(() => {
    const dialog = globalThis.window.HTMLDialogElement.prototype
    dialog.show = function show() { this.setAttribute('open', '') }
    dialog.close = function close() { this.removeAttribute('open') }
    const strip = createMarketStrip({ rangeDays: 7, onSelect() {}, onQuote() {}, onStrait() {} })
    strip.update([exchangeOf('bist', fall, '2026-10-09')], Date.parse('2026-10-10T12:00:00Z'))
    strip.element.querySelector('.map-markets-group, .map-markets-summary').dispatchEvent(
      new globalThis.window.MouseEvent('click', { bubbles: true }),
    )
    const panel = globalThis.document.querySelector('.map-markets-panel')
    assert.ok(panel.hasAttribute('open'))
    let heard = 0
    const later = () => heard++
    globalThis.document.addEventListener('keydown', later)
    globalThis.document.body.dispatchEvent(
      new globalThis.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
    assert.equal(panel.hasAttribute('open'), false, 'the panel shuts')
    assert.equal(heard, 0, 'and the key stops there')
    globalThis.document.removeEventListener('keydown', later)
    strip.destroy()
  })
})
