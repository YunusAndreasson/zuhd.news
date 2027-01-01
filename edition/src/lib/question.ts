// The question scripts/question.mjs looked into, and what happened in the last fortnight from scripts/since.mjs.
import asked from '../data/edition/question.json'
import fortnight from '../data/edition/since.json'
import { list, word } from './format'
import { measure } from './measures'

import type { Report } from './edition'
const found = asked as unknown as {
  question?: string | null
  answer?: string
  sure?: 'well supported' | 'likely' | 'open'
  steps?: {
    head: string
    text: string
    from: Report
    kind?: 'count' | 'report' | 'view' | null
    whose?: string | null
    series: string | null
  }[]
  against?: string | null
  watch?: string | null
  /** The edition it was written for, when it still stands in a later one. */
  written?: string
}
export const question =
  found.question && found.answer && (found.steps?.length ?? 0) > 1
    ? {
        ...found,
        question: found.question,
        answer: found.answer,
        steps: found.steps!.map((p) => ({ ...p, m: measure(p.series ?? undefined) })),
      }
    : null

export interface Item {
  slug: string
  date: string
  weight: number
  about: string
  text: string
  now: { text: string; slug: string } | null
}
/** The most important first. */
export const items = [...((fortnight as unknown as { items?: Item[] }).items ?? [])].sort(
  (a, b) => a.weight - b.weight,
)

/** What the answer rests on, counted: `two reported events, one measurement and one person’s view`. */
export const rests = (() => {
  const kinds = question?.steps.map((p) => p.kind) ?? []
  const of = (kind: string, one: string, many: string) => {
    const n = kinds.filter((k) => k === kind).length
    return n ? [`${word(n).toLowerCase()} ${n === 1 ? one : many}`] : []
  }
  return kinds.length && kinds.every(Boolean)
    ? list([
        ...of('count', 'measurement', 'measurements'),
        ...of('report', 'reported event', 'reported events'),
        ...of('view', 'person’s view', 'people’s views'),
      ])
    : ''
})()
