// One series chart, described once.
//
// ── Why this file exists ───────────────────────────────────────────────────
//
// The repo had three implementations of the same thirty lines of geometry, and
// the header of the one in `_map/chart.ts` argued that this was unavoidable:
// `entity-sheet.ts` returns a Preact VNode, `scripts/build/entity-pages.js`
// emits an HTML string from Node, and `_map/chart.ts` builds DOM imperatively
// inside an island that ships no framework at all. Three runtimes, so three
// copies, so "what is shared is the *shape*".
//
// That reasoning holds for the *renderer* and not for the chart. What differs
// between those three surfaces is only the last step — how a node gets made —
// and that step is about ten lines each. Everything before it (the domain, the
// scales, the axis precision, where the extremes fall, which points are
// finite) is arithmetic with no runtime opinion in it at all. So the arithmetic
// lives here, emits a flat list of SVG nodes as plain data, and each surface
// walks that list with the node constructor it happens to have.
//
// The cost of not doing this was not theoretical. The three copies had drifted
// into three different charts: the map's carried a y-axis, an area fill, a
// reference rule and a direction tint; the other two carried a line and two
// dots. `preserveAspectRatio="none"` was diagnosed and removed twice and is
// still in the third — so `/e/{id}`, the one page on this site whose entire
// subject is a chart, has been drawing its axis labels stretched and its end
// dots as ellipses the whole time.
//
// ── What this is not ──────────────────────────────────────────────────────
//
// Not a chart library and not general. It draws one thing: a single numeric
// series over an ordered axis, optionally against one horizontal reference.
// Every series this site holds is that shape — daily vessel transits, daily
// closes, an FX reciprocal, a Wikipedia pageview count — and a second shape
// should get a second module rather than a `type` field here.

import { priced } from '../currency'

/**
 * One SVG element, as data.
 *
 * Flat rather than a tree: nothing this chart draws nests, and a flat list is
 * something a caller can walk with `for` and a ten-line adapter. Attributes are
 * pre-stringified by the renderers, so numbers may be passed through as
 * numbers.
 */
export interface SceneNode {
  tag: 'line' | 'polyline' | 'polygon' | 'circle' | 'text' | 'rect'
  attrs: Record<string, string | number>
  /** Text content, for `text` nodes. Always plain — never markup. */
  text?: string
}

/** Which two-colour vocabulary `direction` selects between. */
export type ChartPalette = 'straits' | 'signed' | 'neutral'

/**
 * An event to mark on the line: a story the card beside the chart cites.
 *
 * `index` is into `values`, the series as handed over, not into the window the
 * chart ends up drawing, so the caller resolves a date to an observation once
 * and the mark follows the range control on its own. `label` is the number the
 * list beside the chart gives the same story.
 */
export interface SeriesMark {
  index: number
  label: string
}

/** How a row's change from the one above is stated. See `SeriesOptions.change`. */
export type ChangeKind = 'percent' | 'points'

export interface SeriesOptions {
  values: number[]
  /** Labels parallel to `values`. Every one is used by the readout and the
   *  table; only three reach the drawn axis. */
  periods?: string[]
  /**
   * Stories to mark on the line. An annotation on the model's own scale, never
   * a second shape: one that falls outside the drawn window, or on an
   * observation that is not a number, is not drawn, and two on one observation
   * share a mark.
   */
  marks?: readonly SeriesMark[] | undefined
  /**
   * A second series for context, on the first one's scale: the world's median
   * beside a country's own line.
   *
   * Parallel to `values`, index for index, and cut by the same window. It is a
   * line and nothing else: no end dot, no rings, no place in the readout, the
   * axis or the table, all of which describe the series the chart is about.
   * Like `marks` it is an annotation on this model's scale, never a second
   * model laid over it, which is how two lines come to disagree about where a
   * year falls.
   *
   * It widens the vertical domain so both lines fit, unless the caller fixed
   * one (`domain`), and it does so before `reference` is considered: a rule
   * the comparison brings into range is then drawn.
   */
  comparison?: { values: ReadonlyArray<number | null>; label: string } | undefined
  /**
   * An optional horizontal rule, in the same units as `values`.
   *
   * A number is an *external* quantity that does not move when the reader
   * narrows the range: a chokepoint's 90-day baseline is published, and drawing
   * it is the whole point — the sheet can already *say* traffic is running 4.3×
   * normal, but the line is what shows whether that is a step change or the tail
   * of a spike. Ignored when it falls outside the series range, where it would
   * flatten the curve against an edge.
   *
   * `'open'` is the *intrinsic* one — the first value actually drawn — and it is
   * recomputed whenever the window changes. That distinction is the whole reason
   * this is not just a number: a market card whose rule says "the window's open"
   * while sitting at the opening price of a window three months longer than the
   * one on screen is a chart contradicting its own caption, and it does it
   * silently, because a rule that has drifted off the top of the data still
   * looks like a rule.
   */
  reference?: number | 'open' | undefined
  /** What the rule is, in a few words — "the 90-day average", "the window's
   *  open". Read out beside the hovered point's change against it. */
  referenceLabel?: string
  /**
   * `false` where the rule is a threshold to read the line against and not a
   * base to take a percentage of. A fertility of 5.9 is not "+182.6% vs
   * replacement" in anybody's words; the rule at 2.1 says what it has to by
   * being drawn. The rule, its label and the axis are unaffected.
   */
  referenceChange?: boolean | undefined
  /**
   * How the table states a row's change from the row above it.
   *
   * `'percent'` is right for a level: a price, an index of prices, a count.
   * It is wrong for a series that is itself a rate or that crosses zero, and
   * the table printed it anyway: Finland's inflation going 0.0001% to 1.2% was
   * `+129080802.8%`, and Turkey's falling 72.3% to 53.9% was `−25.5%`. Those
   * are differences, and `'points'` states them as one: `−18.4 pts`.
   *
   * Left out, a series whose `unit` is `%` is in points and any other is a
   * percentage. Three callers drew a policy rate without saying, and each
   * printed `+6.7%` in a table under a hero that read `+0.25 pts`.
   */
  change?: ChangeKind | undefined
  /**
   * What the series *is*, and nothing about its size — "Brent crude", "TASI
   * daily closes", "Daily vessel transits at the Suez Canal".
   *
   * The count belongs to the chart, which is the only thing that knows how much
   * of the series the reader is currently looking at. Callers used to append it
   * themselves and the two then appeared side by side: "Brent crude over 59
   * observations. 30 days." — a label contradicting itself in one breath, and
   * only for the readers who cannot see the chart to check.
   */
  label?: string | undefined
  /**
   * Which way the series has moved, as a signed fractional change. Tints the
   * line and the fill, so the chart reads as the thing the reader just clicked
   * rather than a grey line that could belong to anything.
   *
   * `'window'` derives it from what is drawn — last against first — so the tint
   * turns around with the range control rather than reporting the quarter's
   * direction over a fortnight's chart.
   */
  direction?: number | 'window' | undefined
  /**
   * `straits` is the chokepoint vocabulary — gold for traffic falling away,
   * teal for a surge. `signed` is `--chart-pos` / `--chart-neg`, for a series
   * where up is simply up. A market index down 2% drawn in the strait-blockage
   * gold would be borrowing a meaning it does not have. `neutral` is the
   * default: no claim.
   */
  palette?: ChartPalette
  /**
   * How to print a value. Defaults to a compact formatter that groups
   * thousands and keeps decimals only where the number is small enough to need
   * them. Worth overriding when the series has a unit the reader needs.
   */
  formatValue?: (v: number) => string
  /**
   * A unit appended to the readout and the table, never to the axis — the axis
   * has room for a number and not for a number and a noun.
   */
  unit?: string | undefined
  /**
   * What one step along the x-axis is, as a plural noun: `days`, `sessions`,
   * `months`. Used by the range control's accessible names, which is the only
   * place the chart makes a claim about the axis in words.
   */
  step?: string
  /**
   * Draw only the last `window` observations. `0` or absent means all of them.
   *
   * The domain is recomputed over exactly what is drawn, which is the entire
   * value of the control: 86 days of vessel traffic autoscaled over 86 days
   * flattens a fortnight's collapse into a wobble, and the same fortnight
   * scaled to itself is a cliff.
   */
  window?: number
  /**
   * How many of the last drawn observations the chart is *about*.
   *
   * A move over three days is four closes, and four closes on their own are
   * three straight segments: true, and no answer to whether the move is a blip
   * or the shape of a month. So a chart opened from a short range draws more
   * than the range and lights the part it covers, as the scrubber under the
   * map draws a fortnight in grey and lights the days chosen. The line before
   * it is context; `reference: 'open'`, `direction: 'window'`, `windowPct` and
   * the area are all read off the lit part, so the chart states the same move
   * as the figure that opened it.
   *
   * Absent, below two, or as long as what is drawn, the whole line is lit.
   */
  focus?: number | undefined
  /**
   * A fixed vertical domain, in the units of `values`, instead of the one the
   * data would choose for itself.
   *
   * Autoscaling is right almost everywhere and is exactly wrong where the
   * *magnitude* is the fact and there are too few points to carry it. Two
   * observations autoscaled are a full-height diagonal whatever they are: a
   * −0.02% day and a −2.9% day draw the same picture, and only the printed
   * figure separates them. Handed a domain, the same pair draws a slope
   * proportional to the move — which is the one thing a sparkline of a single
   * day's change has to say.
   *
   * It also makes rows comparable *across* renders rather than only within one,
   * for the reason the map's density field is not rescaled to the visible set:
   * a quiet day is allowed to look quiet.
   *
   * Ignored when it is not a finite ascending pair. `reference` may still widen
   * it — a rule drawn outside the box is not a rule — but nothing else will.
   */
  domain?: [number, number] | undefined
}

export interface SeriesPoint {
  /** Index into the *windowed* series — what the readout and keyboard walk. */
  i: number
  value: number
  /** viewBox units. */
  x: number
  y: number
  period: string
}

/**
 * The viewBox is authored at roughly the width the sheet gives it, because the
 * geometry is not stretched to fit.
 *
 * `preserveAspectRatio="none"` against a 300-unit box rendering 704px wide is
 * a 2.35× horizontal stretch. `non-scaling-stroke` hides it on the line, and
 * nothing hides it on the type or on a circle. Scaling uniformly costs nothing
 * here. The height is what gives 86 days of traffic a shape rather than a flat
 * wobble: at 112 the plot was 78 units tall, and a month's swing inside a
 * quarter's range was a few pixels of it.
 */
export const CHART_W = 640
export const CHART_H = 150

/**
 * The right pad is a y-axis gutter, not breathing room: wide enough for a
 * grouped thousands value, "3,319,522" being the worst case in the corpus.
 * The bottom pad carries the date row.
 */
export const CHART_PAD = { l: 3, r: 62, t: 14, b: 22 } as const

/**
 * A value for the axis, at a precision that suits its magnitude.
 *
 * The series this draws span six orders of magnitude — a dollar index near 100,
 * an exchange level at 3.3 million, a currency reciprocal at 0.021 — so a fixed
 * number of decimals is wrong for almost all of them.
 */
export const axisValue = (v: number, decimals: number): string => {
  if (!Number.isFinite(v)) return ''
  if (decimals < 0) return Math.round(v).toLocaleString('en-US')
  return v.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}

/**
 * How many decimals the whole axis uses, decided once from the largest value
 * on it rather than per label.
 *
 * Per-label precision reads as an error: a dollar index spanning 99.78 to 101.1
 * straddles 100, so a magnitude rule gave the top of the axis one decimal and
 * the bottom two, and the pair looked like two different quantities. Small
 * reciprocals go the other way — an FX chart in USD-per-lira needs four
 * decimals or the axis reads 0.02 / 0.02 / 0.02.
 */
export const axisDecimals = (hi: number, lo: number): number => {
  const mag = Math.max(Math.abs(hi), Math.abs(lo))
  if (mag >= 1000) return -1
  if (mag >= 100) return 1
  if (mag >= 1) return 2
  // Enough decimals to separate the ends of the axis, capped so it stays type.
  const span = Math.abs(hi - lo)
  if (span <= 0) return 4
  return Math.min(6, Math.max(2, Math.ceil(-Math.log10(span)) + 2))
}

/**
 * How many decimals the *source* published, so the readout and the table can
 * print the number rather than the axis's rounding of it.
 *
 * The axis has a 62px gutter and three labels in it, so it rounds hard — one
 * decimal above 100. That is right for a scale label and wrong everywhere a
 * reader is being shown an individual observation: Brent peaked at 124.24 the
 * day after closing at 124.16, and at the axis's precision the table printed
 * `124.2` twice and put the word "high" beside the second one. A row marked as
 * the maximum whose number equals the row above it reads as a bug in the chart,
 * which is the worst possible thing for a table whose entire job is to let a
 * reader check the picture.
 *
 * Counting the decimals actually present is the honest rule and cannot collide
 * unless the source itself repeated a value. Capped at six, which is past the
 * point any series here carries meaning.
 */
export const dataDecimals = (values: number[]): number => {
  let most = 0
  for (const v of values) {
    if (!Number.isFinite(v)) continue
    const s = String(v)
    // Exponent form only shows up past 1e21 or below 1e-7, neither of which
    // any series here reaches; treating it as integral is the safe answer.
    if (s.includes('e') || s.includes('E')) continue
    const dot = s.indexOf('.')
    if (dot < 0) continue
    most = Math.max(most, Math.min(6, s.length - dot - 1))
    if (most === 6) break
  }
  return most
}

/** A signed percentage at one decimal, with the sign dropped when it rounds to
 *  nothing — `−0.0%` claims a direction the number explicitly does not have. */
export const signedPct = (pct: number): string => {
  if (!Number.isFinite(pct)) return ''
  const abs = Math.abs(pct).toFixed(1)
  return abs === '0.0' ? '0.0%' : `${pct > 0 ? '+' : '−'}${abs}%`
}

/**
 * The windows the range control offers, given how long the series is.
 *
 * Expressed in observations rather than calendar time, because that is what
 * they are: every series here is a run of consecutive publications, so "the
 * last 30" is exactly true where "the last month" would be an approximation on
 * an exchange that trades five days in seven. The `step` noun in
 * `SeriesOptions` is what turns 30 into "30 sessions" for a screen reader.
 *
 * A window is offered only when it would actually cut something. A 30-point
 * series gets no control at all rather than a row of buttons that all show the
 * same chart.
 */
export const WINDOW_STEPS = [30, 90, 180] as const

export const rangeOptions = (length: number): number[] => {
  // A window has to leave enough points to still have a shape, and has to
  // remove enough to be worth a button. Ten either side is the smallest that
  // satisfies both.
  const usable = WINDOW_STEPS.filter((n) => n >= 10 && n <= length - 10)
  return usable.length ? [...usable, 0] : []
}

export interface SeriesModel {
  /** False when the series is too short to have a shape — one point is a dot
   *  pretending to be a trend, and the caller should render nothing. */
  ok: boolean
  width: number
  height: number
  pad: typeof CHART_PAD
  /** Domain of what is drawn, reference included where it widened it. */
  lo: number
  hi: number
  points: SeriesPoint[]
  /** The highest and lowest *observations* — not the domain ends, which the
   *  reference can push past a value anyone actually reported. */
  peak: SeriesPoint | null
  trough: SeriesPoint | null
  latest: SeriesPoint | null
  /** The marks that landed on a drawn point, merged where two share one. */
  cites: Array<{ point: SeriesPoint; label: string }>
  /** What the second line is, when there is one: `world median`. */
  comparisonLabel: string | null
  reference: number | null
  referenceY: number | null
  referenceLabel: string | null
  /**
   * The observation an `'open'` rule stands at, or null for a rule that is not
   * one of the series' own. The readout names its date: `−7.8% since Dec 18`.
   */
  openPoint: SeriesPoint | null
  /** The first index of the lit part (`SeriesOptions.focus`); 0 when all of it is. */
  focusFrom: number
  /** Whether the readout states a point's change against the rule. */
  referenceChange: boolean
  /** How the table states a row's change from the row above. */
  change: ChangeKind
  /** Last against first, over what is drawn, or over the lit part of it. What `direction: 'window'` uses,
   *  exposed so a caption can state it without recomputing it from a series
   *  the range control may have narrowed. */
  windowPct: number
  /** `is-up` / `is-down` / `is-pos` / `is-neg` / `''`. */
  tone: string
  label: string | null
  unit: string
  step: string
  /** Every observation in the chosen window, for the table — including the
   *  non-finite ones, which are a fact about the data and not a gap to hide. */
  windowValues: number[]
  windowPeriods: string[]
  /** How many observations the source series has, whatever the window. */
  totalLength: number
  /** For the axis: terse, because it has three labels and a 62px gutter. */
  format(v: number): string
  /**
   * For the readout and the table: at the precision the source published.
   *
   * A distinct quantity from `format`, not a nicety — see `dataDecimals`. A
   * caller's own `formatValue` overrides both, since a caller that has gone to
   * the trouble of supplying a formatter has already decided.
   */
  formatExact(v: number): string
  /** The decimals the source published, which a difference is printed in too. */
  places: number
  /** Nearest drawn point to an x in viewBox units. */
  nearest(x: number): SeriesPoint | null
  scene(): SceneNode[]
}

/** Room a tick's label needs from either end of the date row, where the first
 *  and the last date stand. In viewBox units, at the size the type takes on a
 *  phone, which is the widest it is ever drawn. */
const TICK_CLEAR = 78

/** What a date label belongs to: a day's month, a month's year. Null for a
 *  label that is neither (a bare year, a word). */
const tickGroup = (label: string): string | null => {
  const day = /^([A-Z][a-z]{2}) \d{1,2}$/.exec(label)
  if (day?.[1]) return day[1]
  const month = /^[A-Z][a-z]{2} (\d{4})$/.exec(label)
  return month?.[1] ?? null
}

/**
 * The dates between the first and the last, as marks on the axis.
 *
 * Where a month or a year turns, when at least two turns have room for a
 * name: `Oct`, `Nov`, `Dec`. A window too short for that takes its own dates
 * a third and two thirds along, each a day the series has. It named one date
 * halfway, which is where nothing in particular happens.
 */
const dateTicks = (
  periods: readonly string[],
  xAt: (i: number) => number,
): Array<{ i: number; text: string }> => {
  const last = periods.length - 1
  const clear = (i: number) =>
    xAt(i) >= CHART_PAD.l + TICK_CLEAR && xAt(i) <= CHART_W - CHART_PAD.r - TICK_CLEAR
  const turns: Array<{ i: number; text: string }> = []
  for (let i = 1; i <= last; i++) {
    const group = tickGroup(periods[i] ?? '')
    const before = tickGroup(periods[i - 1] ?? '')
    if (!group || !before || group === before) continue
    turns.push({ i, text: clear(i) ? group : '' })
  }
  if (turns.filter((t) => t.text).length >= 2) return turns
  if (last < 3) return []
  const at = last >= 6 ? [Math.round(last / 3), Math.round((last * 2) / 3)] : [Math.round(last / 2)]
  return at.map((i) => ({ i, text: clear(i) ? (periods[i] ?? '') : '' }))
}

/**
 * The area between a line and a level, as the polygons on each side of it.
 *
 * The fill used to stand on the floor of the plot, and the floor is the
 * window's own minimum: a height measured from nowhere, largest where the
 * series was furthest from a value that means nothing. Against the rule it is
 * the distance from the rule, which is what the rule is drawn for, and the two
 * sides are the two answers. Cut where the line crosses, so neither side runs
 * over the other.
 */
const areasAgainst = (
  pts: ReadonlyArray<{ x: number; y: number }>,
  level: number,
): { above: string[]; below: string[] } => {
  const above: string[] = []
  const below: string[] = []
  const r = (n: number) => Number(n.toFixed(1))
  let run: Array<[number, number]> = []
  let side = 0
  const close = (x: number) => {
    if (side !== 0 && run.length > 1) {
      const shape = [...run, [x, level] as [number, number]].map(([a, b]) => `${r(a)},${r(b)}`)
      ;(side < 0 ? above : below).push(shape.join(' '))
    }
    run = [[x, level]]
  }
  pts.forEach((p, i) => {
    // y runs down the page: a smaller y is above the level.
    const here = Math.sign(p.y - level)
    const prev = pts[i - 1]
    if (!prev) {
      run = [[p.x, level]]
    } else if (here !== side && side !== 0) {
      const t = (level - prev.y) / (p.y - prev.y || 1)
      close(prev.x + (p.x - prev.x) * t)
    }
    if (here !== 0) run.push([p.x, p.y])
    side = here
  })
  const last = pts[pts.length - 1]
  if (last) close(last.x)
  return { above, below }
}

const clampWindow = (len: number, window?: number) =>
  !window || window <= 0 || window >= len ? len : Math.max(2, window)

/**
 * The whole chart, as arithmetic.
 *
 * Everything a renderer or an interaction layer needs is on the returned model,
 * so neither has to recompute a scale — which is how the crosshair and the line
 * are guaranteed to agree about where a point is, rather than agreeing by
 * having been written on the same afternoon.
 */
export function seriesModel(opts: SeriesOptions): SeriesModel {
  const {
    values: allValues,
    periods: allPeriods = [],
    referenceLabel,
    label,
    palette = 'neutral',
    unit = '',
    step = 'points',
  } = opts
  const change: ChangeKind = opts.change ?? (unit === '%' ? 'points' : 'percent')

  const total = allValues.length
  const take = clampWindow(total, opts.window)
  const values = take >= total ? allValues : allValues.slice(total - take)
  const periods = take >= total ? allPeriods : allPeriods.slice(Math.max(0, allPeriods.length - take))

  const allComparison = opts.comparison?.values ?? []
  const comparison = take >= total ? allComparison : allComparison.slice(total - take)

  const finite = values.filter((v) => Number.isFinite(v))

  const empty: SeriesModel = {
    ok: false,
    width: CHART_W,
    height: CHART_H,
    pad: CHART_PAD,
    lo: 0,
    hi: 0,
    points: [],
    peak: null,
    trough: null,
    latest: null,
    cites: [],
    comparisonLabel: null,
    reference: null,
    referenceY: null,
    referenceLabel: null,
    openPoint: null,
    focusFrom: 0,
    referenceChange: true,
    change,
    windowPct: 0,
    tone: '',
    label: label ?? null,
    unit,
    step,
    windowValues: values,
    windowPeriods: periods,
    totalLength: total,
    format: (v) => String(v),
    formatExact: (v) => String(v),
    places: 0,
    nearest: () => null,
    scene: () => [],
  }
  if (finite.length < 2) return empty

  // Lifted into locals so the window's ends narrow off `number | undefined`
  // once rather than at every use. `finite.length >= 2` is guaranteed directly
  // above, so the guard cannot fire — it is here to carry that fact into the
  // type, which `mobile/` checks with `noUncheckedIndexedAccess`.
  const firstFinite = finite[0]
  const lastFinite = finite[finite.length - 1]
  if (firstFinite === undefined || lastFinite === undefined) return empty

  let lo = Math.min(...finite)
  let hi = Math.max(...finite)
  const obsLo = lo
  const obsHi = hi

  // A caller-supplied domain replaces the one the data chose, and replaces
  // *only* that: `obsLo`/`obsHi` stay the observations, so the axis still
  // prints numbers somebody reported and the rings still land on the real
  // extremes. Ascending and finite or it is not a domain, and a silent
  // fallback to autoscale is the right failure here — the alternative is a
  // chart that refuses to draw because a constant was fat-fingered.
  const fixed = opts.domain
  if (fixed && Number.isFinite(fixed[0]) && Number.isFinite(fixed[1]) && fixed[0] < fixed[1]) {
    lo = fixed[0]
    hi = fixed[1]
  } else {
    // Room for the comparison too, or the world's line leaves the plot for any
    // country far from it. `obsLo`/`obsHi` stay the series' own: the axis and
    // the rings are about the country.
    for (const v of comparison) {
      if (typeof v !== 'number' || !Number.isFinite(v)) continue
      if (v < lo) lo = v
      if (v > hi) hi = v
    }
  }

  // The lit part: its last `focus` observations, or all of it. Two finite
  // values or there is no move in it to be about.
  const lit = opts.focus && opts.focus >= 2 && opts.focus < values.length ? opts.focus : 0
  const litOpen = lit ? values.findIndex((v, i) => i >= values.length - lit && Number.isFinite(v)) : 0
  const litHolds = values.slice(litOpen).filter((v) => Number.isFinite(v)).length >= 2
  const focusFrom = lit && litOpen > 0 && litHolds ? litOpen : 0
  const openValue = focusFrom ? (values[focusFrom] ?? firstFinite) : firstFinite

  // Resolved against the *drawn* window, not the source series, so both follow
  // the range control. `'open'` is by construction inside the domain and needs
  // none of the widening below.
  const reference = opts.reference === 'open' ? openValue : opts.reference
  const windowPct = openValue !== 0 ? ((lastFinite - openValue) / Math.abs(openValue)) * 100 : 0
  const direction = opts.direction === 'window' ? windowPct : opts.direction

  // The reference only widens the domain when it already sits inside a
  // plausible distance of the data; a baseline far outside the window would
  // squash 86 days of real variation into a flat line to make room for a rule.
  const hasRef = typeof reference === 'number' && Number.isFinite(reference)
  if (hasRef && reference > hi && reference < hi * 1.5) hi = reference
  if (hasRef && reference < lo && reference > lo * 0.5) lo = reference
  const span = hi - lo || 1

  const innerW = CHART_W - CHART_PAD.l - CHART_PAD.r
  const innerH = CHART_H - CHART_PAD.t - CHART_PAD.b
  const denom = Math.max(1, values.length - 1)
  const xAt = (i: number) => CHART_PAD.l + (i / denom) * innerW
  const yAt = (v: number) => CHART_PAD.t + innerH - ((v - lo) / span) * innerH

  const points: SeriesPoint[] = []
  values.forEach((v, i) => {
    if (!Number.isFinite(v)) return
    points.push({ i, value: v, x: xAt(i), y: yAt(v), period: periods[i] ?? '' })
  })

  // The extremes are read off the observations, not off the domain: with a
  // reference outside the data the domain ends belong to the rule, and marking
  // them would put a ring on a value nobody reported.
  // One point is pushed per finite value and `finite.length >= 2` above, so
  // both ends exist; the guard is what says so in the type.
  const firstPoint = points[0]
  const latest = points[points.length - 1]
  if (firstPoint === undefined || latest === undefined) return empty

  let peak = firstPoint
  let trough = firstPoint
  for (const p of points) {
    if (p.value > peak.value) peak = p
    if (p.value < trough.value) trough = p
  }

  // The marks, moved from the source series onto the window. One outside it is
  // dropped rather than pinned to an edge: a dot at the left margin would date
  // a story to a day it did not happen on.
  const offset = total - values.length
  const cites: Array<{ point: SeriesPoint; label: string }> = []
  for (const mark of opts.marks ?? []) {
    const at = points.find((p) => p.i === mark.index - offset)
    if (!at) continue
    const shared = cites.find((c) => c.point === at)
    if (shared) shared.label = `${shared.label} · ${mark.label}`
    else cites.push({ point: at, label: mark.label })
  }

  const [down, up] =
    palette === 'signed'
      ? ['is-neg', 'is-pos']
      : palette === 'straits'
        ? ['is-down', 'is-up']
        : ['', '']
  const tone =
    typeof direction === 'number' && Number.isFinite(direction) && direction !== 0
      ? direction < 0
        ? down
        : up
      : ''

  // Never more decimals than the source has: a market priced in whole cents of a
  // dollar ran from `18.00` to `84.00`, and its readout said `84.00 %`.
  const decimals = Math.min(
    axisDecimals(hi, lo),
    dataDecimals(hasRef ? [...values, reference] : values),
  )
  const format = opts.formatValue ?? ((v: number) => axisValue(v, decimals))
  const exactDecimals = Math.max(decimals, dataDecimals(values))
  const formatExact = opts.formatValue ?? ((v: number) => axisValue(v, exactDecimals))
  const refInDomain = hasRef && reference >= lo && reference <= hi
  const referenceY = refInDomain ? yAt(reference) : null
  const openPoint =
    opts.reference === 'open' ? (points.find((p) => p.i >= focusFrom) ?? firstPoint) : null

  const nearest = (x: number): SeriesPoint | null => {
    let best = firstPoint
    let bestD = Math.abs(best.x - x)
    for (const p of points) {
      const d = Math.abs(p.x - x)
      if (d < bestD) {
        best = p
        bestD = d
      }
    }
    return best
  }

  const scene = (): SceneNode[] => {
    const nodes: SceneNode[] = []
    const round = (n: number) => Number(n.toFixed(1))

    const floor = round(CHART_H - CHART_PAD.b)
    const right = CHART_W - CHART_PAD.r

    // --- The frame --------------------------------------------------------
    // Where each month turned, and the high and the low carried across to the
    // figures that name them: a value is read off the axis along a line, not
    // by eye across 500 units of nothing. Under everything, in the ink of a
    // rule.
    const ticks = dateTicks(periods, xAt)
    for (const t of ticks) {
      nodes.push({
        tag: 'line',
        attrs: { class: 'chart-guide', x1: round(xAt(t.i)), x2: round(xAt(t.i)), y1: CHART_PAD.t, y2: floor },
      })
    }
    for (const v of obsHi === obsLo ? [obsLo] : [obsHi, obsLo]) {
      nodes.push({
        tag: 'line',
        attrs: { class: 'chart-guide', x1: CHART_PAD.l, x2: right, y1: round(yAt(v)), y2: round(yAt(v)) },
      })
    }

    if (referenceY != null) {
      nodes.push({
        tag: 'line',
        attrs: {
          class: 'chart-ref',
          // An open's rule begins at the observation it is the level of. Drawn
          // from the left edge it ran through a month it says nothing about.
          x1: round(openPoint && focusFrom ? openPoint.x : CHART_PAD.l),
          x2: right,
          y1: round(referenceY),
          y2: round(referenceY),
        },
      })
    }

    // The comparison, under everything the series itself draws. Through the
    // observations it has, like the main line; a year it lacks is skipped.
    const compare = comparison
      .map((v, i) =>
        typeof v === 'number' && Number.isFinite(v) ? `${round(xAt(i))},${round(yAt(v))}` : '',
      )
      .filter(Boolean)
    if (compare.length > 1) {
      nodes.push({ tag: 'polyline', attrs: { class: 'chart-compare', points: compare.join(' ') } })
    }

    const pair = (p: SeriesPoint) => `${round(p.x)},${round(p.y)}`
    const litPoints = focusFrom ? points.filter((p) => p.i >= focusFrom) : points
    const litFirst = litPoints[0] ?? firstPoint

    // The area under the line, so the series carries some weight at a glance.
    // A 1px stroke across 640 units is a hairline you have to hunt for. It is
    // the distance from the rule where there is one (`areasAgainst`), each
    // side in its own tone, and stands on the floor where there is none.
    if (referenceY != null) {
      const { above, below } = areasAgainst(litPoints, referenceY)
      for (const [shapes, cls] of [[above, up], [below, down]] as const) {
        for (const shape of shapes) {
          nodes.push({ tag: 'polygon', attrs: { class: `chart-area ${cls}`.trim(), points: shape } })
        }
      }
    } else {
      nodes.push({
        tag: 'polygon',
        attrs: {
          class: 'chart-area is-ground',
          points: `${round(litFirst.x)},${floor} ${litPoints.map(pair).join(' ')} ${round(latest.x)},${floor}`,
        },
      })
    }

    // What came before the lit part, up to and including its first point, so
    // the two lines meet.
    if (focusFrom) {
      const before = points.filter((p) => p.i <= litFirst.i)
      if (before.length > 1) {
        nodes.push({
          tag: 'polyline',
          attrs: { class: 'chart-line is-before', points: before.map(pair).join(' ') },
        })
      }
    }
    nodes.push({ tag: 'polyline', attrs: { class: 'chart-line', points: litPoints.map(pair).join(' ') } })

    // --- The extremes -----------------------------------------------------
    // The axis prints the high and the low; on its own that says how far the
    // series travelled and never says *when*. A hollow ring at each is the
    // cheapest possible answer — two marks, no type — and it turns two numbers
    // in the gutter into two events on the line. Suppressed when they land on
    // the same point (a flat series) or on the latest, where the solid end dot
    // already is.
    const marked = new Set<number>()
    for (const p of [peak, trough]) {
      if (!p || p.i === latest.i || marked.has(p.i)) continue
      if (obsHi === obsLo) continue
      marked.add(p.i)
      nodes.push({
        tag: 'circle',
        attrs: {
          class: `chart-extreme${p.i < focusFrom ? ' is-before' : ''}`,
          cx: round(p.x),
          cy: round(p.y),
          r: 2.6,
        },
      })
    }

    nodes.push({
      tag: 'circle',
      attrs: { class: 'chart-dot', cx: round(latest.x), cy: round(latest.y), r: 3.4 },
    })

    // --- The cited stories ------------------------------------------------
    // A filled mark on the line where a story the card cites was published,
    // and its number: the one the list under the chart gives it. Filled where
    // the extremes are hollow, because this is something that happened and
    // those are only where the line turned. The number sits above its mark and
    // drops below it where the mark is at the top of the plot.
    for (const cite of cites) {
      const { x, y } = cite.point
      const above = y - 7 >= CHART_PAD.t - 6
      nodes.push({
        tag: 'circle',
        attrs: { class: 'chart-cite', cx: round(x), cy: round(y), r: 3 },
      })
      nodes.push({
        tag: 'text',
        attrs: {
          class: 'chart-cite-label',
          x: round(Math.min(CHART_W - CHART_PAD.r - 4, Math.max(CHART_PAD.l + 4, x))),
          y: round(above ? y - 6 : y + 13),
          'text-anchor': 'middle',
        },
        text: cite.label,
      })
    }

    // --- The y-axis -------------------------------------------------------
    // High, low, and the rule if there is one. Three numbers is the most this
    // size can carry, and they are the three that answer "from what, to what,
    // and against what". Placed in priority order, and a label is dropped if it
    // would sit on one already placed — the extremes go first because they
    // define the axis; the rule's value is the one worth losing, since the
    // dashed line still shows where it is and the caption still names it.
    const MIN_GAP = 15
    const placed: number[] = []
    const axisText = (v: number, cls: string) => {
      const at = Math.min(CHART_H - CHART_PAD.b - 1, Math.max(CHART_PAD.t - 3, yAt(v) + 3))
      if (placed.some((p) => Math.abs(p - at) < MIN_GAP)) return
      placed.push(at)
      nodes.push({
        tag: 'text',
        attrs: { class: cls, x: CHART_W - CHART_PAD.r + 6, y: round(at), 'text-anchor': 'start' },
        text: format(v),
      })
    }
    axisText(obsHi, 'chart-axis')
    axisText(obsLo, 'chart-axis')
    if (refInDomain) axisText(reference as number, 'chart-axis is-ref')

    // --- The x-axis -------------------------------------------------------
    // The first date and the last, and the turns between them (`dateTicks`).
    const xLabels: Array<[number, string, string]> = [
      [CHART_PAD.l, periods[0] ?? '', 'start'],
      ...ticks.map((t): [number, string, string] => [xAt(t.i), t.text, 'middle']),
      [right, periods[values.length - 1] ?? '', 'end'],
    ]
    for (const [x, text, anchor] of xLabels) {
      if (!text) continue
      nodes.push({
        tag: 'text',
        attrs: { class: 'chart-date', x: round(x), y: CHART_H - 3, 'text-anchor': anchor },
        text,
      })
    }

    return nodes
  }

  return {
    ok: true,
    width: CHART_W,
    height: CHART_H,
    pad: CHART_PAD,
    lo,
    hi,
    points,
    peak,
    trough,
    latest,
    cites,
    comparisonLabel: opts.comparison && comparison.length ? opts.comparison.label : null,
    reference: hasRef ? (reference as number) : null,
    referenceY,
    referenceLabel: referenceLabel ?? null,
    openPoint,
    focusFrom,
    referenceChange: opts.referenceChange !== false,
    change,
    windowPct,
    tone,
    label: label ?? null,
    unit,
    step,
    windowValues: values,
    windowPeriods: periods,
    totalLength: total,
    format,
    formatExact,
    places: dataDecimals(values),
    nearest,
    scene,
  }
}

/**
 * A value with its unit, as it is read: `$229.28`, `$125.44/bbl`, `4.2%`.
 *
 * Every unit used to follow its figure, and a bare `$` is the one that does
 * not: a company's close read `229.28 $` in its card's readout, its table and
 * its description, beside a rail row that printed `$229.28`.
 */
export const withUnit = (shown: string, unit: string | undefined): string => {
  if (!unit) return shown
  const price = priced(unit)
  // A minus sign stays in front of the currency's.
  if (price) return shown.replace(/^[−-]?/, (minus) => minus + price.sign) + price.per
  // Closed up, as every figure around a chart sets it.
  return unit === '%' ? `${shown}%` : `${shown} ${unit}`
}

/** Two values and their unit: `80 to 135 index`, `$80 to $135/bbl`. */
const pairWithUnit = (low: string, high: string, unit: string | undefined): string =>
  // A unit that follows is said once, after the pair; a sign that leads is
  // said on each, or the pair reads `80 to $135`.
  `${withUnit(low, priced(unit)?.sign)} to ${withUnit(high, unit)}`

/**
 * A difference in points, as printed: `−18.4 pts`. `value` is the signed
 * number a tint reads, and zero wherever the printed figure is.
 */
export const pointsChange = (diff: number, places: number): { value: number; text: string } => {
  const size = Math.abs(diff)
  // By size, and never finer than the readings it is between: two whole per
  // cents are `+7 pts` apart, as the card's own figure says, and not `+7.00`.
  const shown = size.toFixed(Math.min(places, size >= 100 ? 0 : size >= 10 ? 1 : 2))
  // The sign is the rounded figure's: a difference that prints as zero is zero.
  const zero = Number(shown) === 0
  return { value: zero ? 0 : diff, text: zero ? '0 pts' : `${diff > 0 ? '+' : '−'}${shown} pts` }
}

/**
 * What the readout says about one point.
 *
 * Kept here rather than in the browser layer so the static table rows and the
 * live crosshair phrase a value the same way — the table is the crosshair's
 * no-JS equivalent, and the two disagreeing about a number's precision would
 * make them look like two different series.
 */
export const pointReadout = (model: SeriesModel, p: SeriesPoint): string => {
  const parts: string[] = []
  if (p.period) parts.push(p.period)
  parts.push(withUnit(model.formatExact(p.value), model.unit))
  if (model.referenceChange && model.reference != null) {
    // A rule at one of the series' own observations is named by its date, and
    // the change reads the way time runs. `vs the window's open` left the
    // reader to find out when that was.
    const open = model.openPoint
    const against = open?.period
      ? ` ${p.i < open.i ? 'vs' : 'since'} ${open.period}`
      : model.referenceLabel
        ? ` vs ${model.referenceLabel}`
        : ''
    const change = open && p.i === open.i ? null : changeText(model, model.reference, p.value)
    if (change) parts.push(`${change}${against}`)
  }
  return parts.join(' · ')
}

/** How far one value is from another, as this series states a change: a
 *  difference for a rate, a percentage for a level. Null where a percentage
 *  has nothing to be of. */
const changeText = (model: SeriesModel, from: number, to: number): string | null => {
  // As the table states a row: a rate against its rule is a difference. A
  // policy rate read `4.00 % · −20.0% vs the window’s open`.
  if (model.change === 'points') {
    return pointsChange(to - from, Math.max(model.places, dataDecimals([from]))).text
  }
  return from === 0 ? null : signedPct(((to - from) / Math.abs(from)) * 100)
}

/**
 * What the readout says about two points: the move between them.
 *
 * The question a chart raises and a cursor cannot answer: how far did it fall
 * *from there to there*. The change column gives one day's step and the rule
 * gives the distance from one date; this is any two the reader picks.
 */
export const spanReadout = (model: SeriesModel, a: SeriesPoint, b: SeriesPoint): string => {
  const [from, to] = a.i <= b.i ? [a, b] : [b, a]
  const [low, high] = [model.formatExact(from.value), model.formatExact(to.value)]
  const levels = pairWithUnit(low, high, model.unit)
  const dates = [from.period, to.period].filter(Boolean).join(' to ')
  return [dates, levels, changeText(model, from.value, to.value)].filter(Boolean).join(' · ')
}

/**
 * The change from one observation to the one before it, as a signed
 * percentage, or null at the first point and across a gap.
 *
 * The table's third column. A column of levels tells a reader where a series
 * was and never what happened on a given day, which is the question anyone
 * scanning 86 rows is actually asking.
 */
/**
 * The chart in a sentence, for a reader who is not looking at it.
 *
 * One description, so the static figure and the interactive one cannot
 * disagree — and so the sentence is composed where the numbers are, rather than
 * from a caller who knows the series but not the window. It names the subject,
 * the span drawn, the range of values, and the latest point, which between them
 * are what a sighted reader takes from a glance. Then it says where the rest is:
 * a chart that announces itself as an image and stops has told a screen-reader
 * user that there is data here and no way to reach it.
 */
export const chartDescription = (model: SeriesModel, interactive: boolean): string => {
  const low = model.formatExact(model.trough?.value ?? model.lo)
  const high = model.formatExact(model.peak?.value ?? model.hi)
  const range = pairWithUnit(low, high, model.unit)
  const parts = [
    model.label ?? 'Series chart',
    `line chart, ${model.points.length} ${model.step}`,
    `ranging ${range}`,
  ]
  if (model.latest) parts.push(`latest ${pointReadout(model, model.latest)}`)
  // The second line has no row in the table and no place in the readout, so
  // this sentence is the only thing that names it to a reader who cannot see it.
  if (model.comparisonLabel) parts.push(`a thinner line shows the ${model.comparisonLabel}`)
  parts.push(
    interactive
      ? 'use arrow keys to read individual values, or open the table below'
      : 'every value is in the table below',
  )
  return `${parts.join('. ')}.`
}

export const stepChange = (values: number[], i: number): number | null => {
  if (i <= 0) return null
  const now = values[i]
  const prev = values[i - 1]
  // `Number.isFinite` rejects `undefined` at runtime but does not narrow it,
  // so an out-of-range `i` needs saying out loud.
  if (now === undefined || prev === undefined) return null
  if (!Number.isFinite(now) || !Number.isFinite(prev) || prev === 0) return null
  return ((now - prev) / Math.abs(prev)) * 100
}

/**
 * A row's change from the row above, as the model's series states one: a
 * percentage for a level, a difference in points for a rate. `value` is the
 * signed number the tint and a spreadsheet read; `text` is what is printed.
 * Null at the first row and across a gap.
 *
 * One function, so the static table and the browser's cannot state the same
 * change two ways.
 */
export const rowChange = (model: SeriesModel, i: number): { value: number; text: string } | null => {
  if (model.change === 'percent') {
    const pct = stepChange(model.windowValues, i)
    return pct == null ? null : { value: pct, text: signedPct(pct) }
  }
  const now = model.windowValues[i]
  const prev = i > 0 ? model.windowValues[i - 1] : undefined
  if (now === undefined || prev === undefined) return null
  if (!Number.isFinite(now) || !Number.isFinite(prev)) return null
  return pointsChange(now - prev, model.places)
}

// --- The chart with no JavaScript ------------------------------------------

/**
 * An element, as data — the same trick `SceneNode` plays, one level up.
 *
 * `/e/{id}` is a static page whose entire subject is a chart, so that chart has
 * to be complete before any island loads: the line, the axis, the caption, and
 * the numbers behind it. `<details>` and `<table>` need no script, so the only
 * thing a reader without JavaScript loses is the cursor and the range control —
 * and they lose nothing at all that the page ever stated.
 *
 * Defined here rather than in the build so the class vocabulary has one
 * author. The interactive figure in `_chart.ts` is a different figure — it
 * carries controls that are meaningless without a script — and the island
 * replaces this one wholesale rather than trying to graft onto it.
 */
export interface MarkupNode {
  tag: string
  attrs?: Record<string, string | number | boolean | null | undefined> | undefined
  text?: string | undefined
  children?: MarkupNode[]
}

const escapeText = (s: string): string =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')

const escapeAttr = (s: string): string => escapeText(s).replace(/"/g, '&quot;')

/** A node tree into an HTML string. Everything is escaped; nothing is raw.
 *  Null renders as nothing, so `renderMarkup(staticFigure(…))` is safe on a
 *  series with no shape. */
export const renderMarkup = (node: MarkupNode | MarkupNode[] | null | undefined): string => {
  if (node == null) return ''
  if (Array.isArray(node)) return node.map(renderMarkup).join('')
  const attrs = Object.entries(node.attrs ?? {})
    .filter(([, v]) => v != null && v !== false)
    .map(([k, v]) => (v === true ? ` ${k}` : ` ${k}="${escapeAttr(String(v))}"`))
    .join('')
  const inner = node.children?.length
    ? renderMarkup(node.children)
    : node.text != null
      ? escapeText(node.text)
      : ''
  return `<${node.tag}${attrs}>${inner}</${node.tag}>`
}

export interface StaticFigureOptions {
  caption?: string | undefined
}

/**
 * Which of the three rows worth finding this is, in a word.
 *
 * The chart rings the high and the low and fills the latest; a table that
 * marked none of them would make the two look like different series, and would
 * leave "when was the peak" answerable only by reading all 86 rows. A word and
 * not a glyph: Source Sans has no triangle, and a character this family lacks
 * falls back to a system font — a second typeface on a site whose first
 * principle is that the typography is the design.
 */
export const rowMark = (model: SeriesModel, i: number): string => {
  const place =
    model.latest && i === model.latest.i
      ? 'latest'
      : model.peak && i === model.peak.i
        ? 'high'
        : model.trough && i === model.trough.i
          ? 'low'
          : ''
  // A cited story is a row too: the table is the chart for a reader who cannot
  // see it, and a numbered dot with no row would be the one mark it left out.
  const cite = model.cites.find((c) => c.point.i === i)
  return [place, cite ? `story ${cite.label}` : ''].filter(Boolean).join(' · ')
}

/** Every observation as a table row, oldest first — the direction the line
 *  runs, which is also the direction that makes the change column mean
 *  "change from the row above". */
const tableRows = (model: SeriesModel): MarkupNode[] =>
  model.windowValues.map((v, i) => {
    const cls = [
      model.peak && i === model.peak.i ? 'is-peak' : '',
      model.trough && i === model.trough.i ? 'is-trough' : '',
      model.latest && i === model.latest.i ? 'is-latest' : '',
    ]
      .filter(Boolean)
      .join(' ')
    const change = rowChange(model, i)
    const shown = Number.isFinite(v) ? model.formatExact(v) : '—'
    const mark = rowMark(model, i)
    return {
      tag: 'tr',
      attrs: cls ? { class: cls } : undefined,
      children: [
        {
          tag: 'th',
          attrs: { scope: 'row', class: 'is-when' },
          children: [
            { tag: 'span', text: model.windowPeriods[i] ?? String(i + 1) },
            ...(mark ? [{ tag: 'span', attrs: { class: 'chart-mark' }, text: mark } as MarkupNode] : []),
          ],
        },
        {
          tag: 'td',
          attrs: { class: 'is-value' },
          text: Number.isFinite(v) ? withUnit(shown, model.unit) : shown,
        },
        {
          tag: 'td',
          attrs: {
            class: `is-change${change == null ? '' : change.value > 0 ? ' is-pos' : change.value < 0 ? ' is-neg' : ''}`,
          },
          text: change == null ? '' : change.text,
        },
      ],
    }
  })

const heading = (text: string, cls: string): MarkupNode => ({ tag: 'th', attrs: { scope: 'col', class: cls }, text })

/** The numbers under a chart, for the page's markup and for the browser's DOM. */
export const tableMarkup = (model: SeriesModel): MarkupNode => ({
  tag: 'table',
  attrs: { class: 'chart-table' },
  children: [
    {
      tag: 'thead',
      children: [
        { tag: 'tr', children: [heading('when', 'is-when'), heading('value', 'is-value'), heading('change', 'is-change')] },
      ],
    },
    { tag: 'tbody', children: tableRows(model) },
  ],
})

/**
 * Null for a series too short to have a shape, matching `createChart` — one
 * point is a dot pretending to be a trend, and the caller should render nothing
 * rather than an empty box.
 *
 * It used to draw one anyway: an empty `<svg>`, an axis with nothing on it and
 * a `<details>` promising numbers that were not there. Callers checked
 * `model.ok` first and so never saw it, which is precisely the kind of
 * guarantee that holds until someone adds a fourth caller.
 */
export const staticFigure = (
  model: SeriesModel,
  opts: StaticFigureOptions = {},
): MarkupNode | null => {
  if (!model.ok) return null
  const children: MarkupNode[] = []

  // The readout, at rest: the latest observation and its date. On the
  // interactive chart this line tracks a cursor; here it states the one point
  // a reader most wants named, which is more than any of these charts said
  // before whether or not a script ever runs.
  if (model.latest) {
    children.push({
      tag: 'p',
      attrs: { class: 'chart-readout' },
      text: pointReadout(model, model.latest),
    })
  }

  children.push({
    tag: 'div',
    attrs: {
      class: 'chart-plot',
      role: 'img',
      'aria-label': chartDescription(model, false),
    },
    children: [
      {
        tag: 'svg',
        attrs: {
          class: 'chart-svg',
          viewBox: `0 0 ${model.width} ${model.height}`,
          preserveAspectRatio: 'xMidYMid meet',
          'aria-hidden': 'true',
          focusable: 'false',
        },
        children: model.scene().map((n) => ({ tag: n.tag, attrs: n.attrs, text: n.text })),
      },
    ],
  })

  if (opts.caption) {
    children.push({
      tag: 'div',
      attrs: { class: 'chart-controls' },
      children: [{ tag: 'figcaption', attrs: { class: 'chart-caption' }, text: opts.caption }],
    })
  }

  children.push({
    tag: 'details',
    attrs: { class: 'chart-data' },
    children: [
      {
        tag: 'summary',
        attrs: { class: 'chart-data-summary' },
        children: [
          { tag: 'span', attrs: { class: 'chart-data-label' }, text: 'the numbers' },
          { tag: 'span', attrs: { class: 'chart-data-count' }, text: String(model.windowValues.length) },
        ],
      },
      {
        tag: 'div',
        attrs: { class: 'chart-data-body' },
        children: [{ tag: 'div', attrs: { class: 'chart-table-scroll' }, children: [tableMarkup(model)] }],
      },
    ],
  })

  return {
    tag: 'figure',
    attrs: { class: ['chart', model.tone].filter(Boolean).join(' ') },
    children,
  }
}

/** An indicator as its record carries it (`/api/entity/{id}.json`). */
export interface IndicatorSeries {
  values?: Array<number | null> | undefined
  periods?: string[] | undefined
  unit?: string | undefined
  /** `DAILY`, `WEEKLY`, `MONTHLY`: a weekly series is carried as daily and named at build.
   *  `RELEASE`: one reading per model a lab released. `YEARLY`: a record's long view. */
  kind?: string | undefined
  /** How the series states a move, where its unit does not say. */
  change?: ChangeKind | undefined
  /** `plain`: a count of the dead or the sick, whose rise is not green nor its fall red. */
  tone?: 'plain' | undefined
  label?: string | undefined
}

/**
 * How an indicator is charted: its own page at build, that page's island, and
 * the panel an article or a card opens are one chart of one series.
 */
export const indicatorOptions = (record: IndicatorSeries): SeriesOptions => ({
  values: (record.values ?? []).map((v) => (v == null ? Number.NaN : Number(v))),
  periods: record.periods ?? [],
  reference: 'open',
  referenceLabel: 'the window’s open',
  direction: 'window',
  palette: record.tone === 'plain' ? 'neutral' : 'signed',
  unit: record.unit || '',
  step:
    record.kind === 'MONTHLY' ? 'months' : record.kind === 'WEEKLY' ? 'weeks' : record.kind === 'RELEASE' ? 'releases' : record.kind === 'YEARLY' ? 'years' : 'days',
  ...(record.change ? { change: record.change } : {}),
  label: record.label,
})
