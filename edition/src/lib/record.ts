// What was said would happen beside what did (scripts/record.mjs), and what the last reader of each edition
// put right before it was printed (scripts/proof.mjs).
import said from '../data/edition/record.json'
import mended from '../data/edition/mended.json'
import { issue, made, whole } from './edition'

import type { Report } from './edition'
export interface Entry {
  who: string
  said: string
  came: string
  verdict: 'happened' | 'partly' | 'did not happen'
  worth: number
  from: Report
  then: Report
  added: string
}
/** The newest first, and of one day those worth most. */
export const record = ((said as unknown as { items?: Entry[] }).items ?? [])
  .filter((e) => e.worth > 2)
  .map((e) => ({ ...e, said: whole(e.said), came: whole(e.came) }))
  .sort((a, b) => b.added.localeCompare(a.added) || b.worth - a.worth)

const recent = record.filter((e) => Date.parse(e.added) > made.getTime() - 8 * 864e5)
/** Six for the front page, of both kinds where there are both. */
export const settled = (() => {
  const right = recent.filter((e) => e.verdict === 'happened')
  const wrong = recent.filter((e) => e.verdict !== 'happened')
  const share = Math.min(wrong.length, Math.max(3, 6 - right.length))
  const chosen = [...wrong.slice(0, share), ...right.slice(0, 6 - share)]
  // Turn about, so that neither kind is told first and the other after.
  return chosen
    .map((e, i) => ({ e, at: i < share ? i * 2 : (i - share) * 2 + 1 }))
    .sort((a, b) => a.at - b.at)
    .map(({ e }) => e)
})()
/** Three for the front page: what was settled since yesterday, then the others in turn, so that five editions
 * a day do not open on the same three. */
export const told = (() => {
  const all = [...settled, ...recent.filter((e) => !settled.includes(e))]
  const age = (e: Entry) => made.getTime() - Date.parse(e.then.date)
  const news = all.filter((e) => age(e) < 30 * 36e5)
  const old = all.filter((e) => !news.includes(e)).toSorted((a, b) => b.then.date.localeCompare(a.then.date))
  // What was settled weeks ago only fills a page that has nothing newer.
  const near = old.filter((e) => age(e) < 10 * 864e5)
  const others = near.length + news.length >= 3 ? near : old.slice(0, 3)
  const from = others.length ? (issue.serial * 3) % others.length : 0
  return [...news, ...others.slice(from), ...others.slice(0, from)].slice(0, 3)
})()

interface Mend {
  slug: string
  kind: string
  was: string
  fault: string
  now: string
  at: string
}
export const mends = (mended as unknown as { items?: Mend[] }).items ?? []
