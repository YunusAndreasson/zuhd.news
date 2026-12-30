// The story's chart on its article page: the line the map's card draws under
// the title, with the same three figures, printed at build.
//
// The card (`storyChart`, `_map/popup.ts`) fetches `/api/entity/{id}.json` and
// draws `sparkline` over the whole record. This reads the same file, as the
// build has just written it, and draws the same geometry from the same module
// (`shared/chart/spark.ts`): the figures cannot disagree because neither
// surface computes them.

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { escHtml } from '../lib/html.js'
import { loadShared } from './shared-ts.js'

const { SPARK_H, SPARK_W, sparkAreaPath, sparkDot, sparkGeometry, sparkLinePoints, sparkMove } =
  await loadShared('chart/spark.ts')

/**
 * The series drawn under a story: the one the chart desk set (`chart:`), and
 * nothing where it set none or this build does not publish it.
 *
 * It fell back to the first series the prose was tagged with, and a tag is a
 * word: the price of rice stood under nineteen people killed at a rice
 * handout, gold under a story about "gold farming" gamers, the Egyptian pound
 * under a 780-pound pump. 188 of 887 pages carried a chart the desk had read
 * the story and left off (2026-12-25).
 *
 * @param {Record<string, any>} meta the article's frontmatter
 * @param {Map<string, unknown>} indicatorMap
 * @param {(id: string) => string} canonical `canonicalIndicatorId`
 * @returns {string | null}
 */
export const storyChartId = (meta, indicatorMap, canonical) => {
  const named = typeof meta.chart === 'string' ? canonical(meta.chart.trim()) : ''
  return named && indicatorMap.has(named) ? named : null
}

const records = new Map()
const recordOf = (distDir, id) => {
  if (records.has(id)) return records.get(id)
  const path = join(distDir, 'api', 'entity', `${id}.json`)
  let record = null
  try {
    if (existsSync(path)) record = JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    record = null
  }
  records.set(id, record)
  return record
}

/**
 * The figure, or `''` where the story has no series or the series has too
 * little to draw: the card drops its block on the same answer.
 *
 * @param {string | null} id
 * @param {string} distDir
 * @returns {string}
 */
export const storyChartHtml = (id, distDir) => {
  if (!id) return ''
  const record = recordOf(distDir, id)
  const values = Array.isArray(record?.values) ? record.values.map((v) => (v == null ? Number.NaN : Number(v))) : []
  const g = values.length ? sparkGeometry({ values, window: values.length }) : null
  if (!g) return ''

  // A record's yardstick stands where a price's move does, and in no tone.
  const move = record.tone === 'plain' ? { delta: 0, text: record.note ?? '' } : sparkMove(g, record.unit, record.change)
  const tone = record.tone === 'plain' ? ' is-record' : move.delta > 0 ? ' is-pos' : move.delta < 0 ? ' is-neg' : ''
  const periods = Array.isArray(record.periods) ? record.periods : []
  const dated = periods.filter((_, i) => Number.isFinite(values[i]))
  const dot = sparkDot(g)
  // One chart a page, so one gradient id is unique.
  const spark =
    `<svg class="spark" viewBox="0 0 ${SPARK_W} ${SPARK_H}" preserveAspectRatio="none" aria-hidden="true" focusable="false">` +
    '<defs><linearGradient id="article-spark-fill" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0" stop-color="currentColor" stop-opacity="0.3"/>' +
    '<stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>' +
    `<path class="spark-area" d="${sparkAreaPath(g)}" fill="url(#article-spark-fill)"/>` +
    `<polyline class="spark-line" points="${sparkLinePoints(g)}"/>` +
    (dot ? `<line class="spark-dot" x1="${dot[0]}" y1="${dot[1]}" x2="${dot[0]}" y2="${dot[1]}"/>` : '') +
    '</svg>'

  const source = typeof record.sourceLabel === 'string' && record.sourceLabel ? record.sourceLabel : ''
  return (
    `<figure class="article-chart${tone}">` +
    `<a class="article-chart-link" href="/e/${encodeURIComponent(id)}">` +
    '<span class="article-chart-head">' +
    `<span class="article-chart-label">${escHtml(record.label || id)}</span>` +
    `<span class="article-chart-reading">${escHtml(record.currentFormatted || '')}</span>` +
    `<span class="article-chart-move">${escHtml(move.text)}</span>` +
    '</span>' +
    spark +
    `<span class="article-chart-span"><span>${escHtml(dated[0] ?? '')}</span><span>${escHtml(dated[dated.length - 1] ?? '')}</span></span>` +
    '</a>' +
    (source ? `<figcaption class="article-chart-source">${escHtml(source)}</figcaption>` : '') +
    '</figure>'
  )
}
