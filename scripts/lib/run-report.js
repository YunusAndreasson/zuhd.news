// One cycle read out for the person who evaluates it: what it chose and from
// what, what each search and each model call gave for what it cost, where the
// minutes went, and what was wrong. Every number beside what it usually is.
//
// Pure. `scripts/cycle/report.js` finds the records, and `record.js` leaves the
// text beside each one.

import { grouped, median } from './supply.js'

/** Earlier cycles that "usually" is taken from: four days of them. */
export const USUAL_OF = 20

const CATEGORIES = ['politics', 'economy', 'tech', 'science']

/** @typedef {import('./schema.js').RunRecord} RunRecord */

/** @param {number | null | undefined} seconds */
const minutes = (seconds) => (seconds == null ? '?' : `${(seconds / 60).toFixed(1)} min`)
/** @param {number} usd */
const dollars = (usd) => `$${usd.toFixed(2)}`
/** @param {unknown} v */
const cell = (v) => (v == null ? '-' : String(v))

/**
 * Rows in columns: the first to the left, the rest to the right.
 *
 * @param {unknown[][]} rows
 */
function table(rows) {
  const text = rows.map((r) => r.map(cell))
  const widths = text[0].map((_, i) => Math.max(...text.map((r) => r[i].length)))
  return text.map((r) => `  ${r.map((c, i) => (i ? c.padStart(widths[i]) : c.padEnd(widths[i]))).join('  ')}`.trimEnd())
}

/** What the model calls of a cycle came to by stage, a retry with its first try. @param {RunRecord} r */
function costs(r) {
  /** @type {Map<string, number>} */
  const sums = new Map()
  for (const m of r.models ?? []) sums.set(m.name, (sums.get(m.name) ?? 0) + m.usd)
  return [...sums].sort((a, b) => b[1] - a[1])
}
/** @param {RunRecord} r */
const spent = (r) => (r.models?.length ? costs(r).reduce((n, [, usd]) => n + usd, 0) : null)

/**
 * @param {object} run
 * @param {RunRecord} run.record
 * @param {RunRecord[]} [run.earlier] the cycles before it, in any order
 * @param {{ commands?: import('./cycle-run.js').TimedCommand[] } | null} [run.timeline]
 * @param {import('./schema.js').StageResult[]} [run.stages] what each stage said of itself
 * @returns {string}
 */
export function runReport({ record: r, earlier = [], timeline = null, stages = [] }) {
  const before = earlier
    .filter((e) => e.id < r.id && (e.funnel.published ?? 0) > 0)
    .sort((a, b) => (a.id < b.id ? 1 : -1))
    .slice(0, USUAL_OF)
  /**
   * ` (usually 18.2 min)`, or nothing when no earlier cycle says.
   *
   * @param {(r: RunRecord) => number | null | undefined} of
   * @param {(n: number) => string} [show]
   */
  const usually = (of, show = (n) => String(Math.round(n * 10) / 10)) => {
    const mid = median(before.map(of).filter((n) => n != null))
    return mid === null ? '' : ` (usually ${show(mid)})`
  }
  /** @type {string[]} */
  const out = [`Cycle ${r.id}: exit ${r.exit ?? '?'}, ${minutes(r.totalSeconds)}${usually((e) => e.totalSeconds, minutes)}`]
  if (r.reach?.app !== undefined) out.push(`Out after ${minutes(r.reach.app)} in the apps${usually((e) => e.reach?.app, minutes)}${r.reach.site === undefined ? '' : ` and ${minutes(r.reach.site)} on the new front page${usually((e) => e.reach?.site, minutes)}`}`)
  if (r.abort) out.push(`Ended early: ${r.abort}`)

  // ── Stories
  const f = r.funnel
  out.push('', `Stories: ${cell(f.target)} asked for, ${cell(f.selected)} chosen, ${cell(f.written)} written, ${cell(f.published)} published${usually((e) => e.funnel.published)}`)
  const picks = r.supply?.picks ?? []
  const count = (/** @type {{ category?: string }[]} */ list, /** @type {string} */ category) => list.filter((x) => x.category === category).length
  const published = r.articles.filter((a) => a.outcome === 'published')
  if (r.supply || published.some((a) => a.category)) {
    out.push(
      ...table([
        ['', 'chosen', 'published', 'usually', 'in the pool', 'several sources', 'middle age'],
        ...CATEGORIES.map((c) => {
          const pool = r.supply?.pool[c]
          const usual = median(before.filter((e) => e.articles.some((a) => a.category)).map((e) => count(e.articles.filter((a) => a.outcome === 'published'), c)))
          return [c, r.supply ? count(picks, c) : null, count(published, c), usual, r.supply ? (pool?.stories ?? 0) : null, pool?.several, pool?.hours == null ? null : `${pool.hours} h`]
        }),
      ]),
    )
  }
  if (picks.length) {
    const ages = picks.map((p) => p.hours ?? Number.NaN).filter(Number.isFinite)
    out.push(`  Chosen at a middle age of ${cell(median(ages))} h, the oldest ${ages.length ? Math.max(...ages) : '-'} h; ${picks.filter((p) => p.sources === 1).length} of ${picks.length} rest on one source`)
  }

  // ── What the searches gave
  if (r.newsApiTokens != null) out.push('', `NewsAPI: ${r.newsApiTokens} tokens${usually((e) => e.newsApiTokens)}${r.newsApiMonth ? `, ${r.newsApiMonth.used} of ${r.newsApiMonth.of} this month` : ''}`)
  if (r.supply && Object.keys(r.supply.queries).length) {
    const sum = (/** @type {string} */ name, /** @type {'tokens' | 'picked' | 'first'} */ key) => [r, ...before].reduce((n, e) => n + (e.supply?.queries[name]?.[key] ?? 0), 0)
    const counted = [r, ...before].filter((e) => e.supply).length
    out.push(
      ...table([
        ['search', 'tokens', 'answers', 'stories', 'in the pool', 'chosen', 'its own', `its own per token, ${counted} cycle${counted === 1 ? '' : 's'}`],
        ...Object.entries(r.supply.queries).map(([name, q]) => [name, q.tokens, q.got, q.stories, q.pool, q.picked, q.first, sum(name, 'tokens') ? (sum(name, 'first') / sum(name, 'tokens')).toFixed(2) : null]),
      ]),
      '  "Its own" are the chosen stories that no search above it had.',
    )
  }

  // ── What was asked of the models
  const own = spent(r)
  const calls = r.edition?.calls
  if (own !== null || calls) {
    out.push('', `Models, at list price: ${[own === null ? '' : `${dollars(own)} for the news${usually(spent, dollars)}`, calls ? `${dollars(calls.usd)} for the front page${usually((e) => e.edition?.calls?.usd, dollars)}` : ''].filter(Boolean).join(', ')}`)
    if (own !== null) out.push(`  The news: ${costs(r).map(([name, usd]) => `${name} ${dollars(usd)}`).join(', ')}`)
    if (calls?.steps) out.push(`  The front page: ${Object.entries(calls.steps).map(([name, usd]) => `${name} ${dollars(usd)}`).join(', ')}`)
  }

  // ── Where the time went
  const slow = (timeline?.commands ?? []).filter((c) => (c.seconds ?? 0) >= 10).sort((a, b) => (b.seconds ?? 0) - (a.seconds ?? 0)).slice(0, 8)
  if (slow.length) out.push('', `Slowest: ${slow.map((c) => `${c.what} ${Math.round(c.seconds ?? 0)} s`).join(', ')}`)
  const cut = (timeline?.commands ?? []).filter((c) => c.seconds === null)
  if (cut.length) out.push(`Still at work when it ended: ${cut.map((c) => c.what).join(', ')}`)

  // ── What was left out, and what went wrong
  const dropped = stages.filter((s) => s.dropped?.length)
  if (dropped.length) {
    out.push('', 'Left out:')
    for (const s of dropped) {
      const reasons = grouped(s.dropped ?? [], (d) => d.reason.split(':')[0]).map(([reason, list]) => `${list.length} ${reason}`)
      out.push(`  ${s.stage}: ${reasons.join(', ')}`)
    }
  }
  const quarantined = r.articles.filter((a) => a.outcome === 'quarantined')
  if (quarantined.length) out.push(`Not fit to publish: ${quarantined.map((a) => `${a.slug} (${a.reason})`).join('; ')}`)
  const bad = r.stages.filter((s) => (s.exit ?? 0) !== 0 || s.retried)
  if (bad.length) out.push(`Stages that failed or were tried twice: ${bad.map((s) => `${s.id} (exit ${s.exit}${s.retried ? ', twice' : ''})`).join(', ')}`)
  if (r.warnings.length) out.push(`Warnings: ${r.warnings.length}`, ...r.warnings.map((w) => `  ${w}`))

  // ── The front page and the live site
  const e = r.edition
  if (e) {
    out.push('', `Front page: ${e.outcome}${e.why ? `, ${e.why}` : ''}${e.seconds ? `, made in ${minutes(e.seconds)}${usually((x) => x.edition?.seconds, minutes)}` : ''}`)
    if (e.front?.lead) out.push(`  Led by ${e.front.lead}`)
    if (e.front) out.push(`  On it: ${Object.entries(e.front.desks).map(([desk, n]) => `${n.front} of ${n.of} ${desk}`).join(', ')}`)
    if (e.made) out.push(`  Made: ${Object.entries(e.made).map(([what, n]) => `${n} ${what}`).join(', ')}`)
    if (e.outcome === 'new') out.push(`  Missing: ${e.missing?.join('; ') || 'nothing'}`)
  }
  if (r.live) out.push(`Live site: ${r.live.outcome}${r.live.why ? `, ${r.live.why}` : ''}, ${Object.values(r.live.seen).reduce((n, x) => n + x, 0)} things asked for`, ...r.live.faults.map((x) => `  ${x.kind}: ${x.what}`))
  if (r.diskFreeMb) out.push(`Disk: ${(r.diskFreeMb / 1000).toFixed(1)} GB free`)
  return `${out.join('\n')}\n`
}
