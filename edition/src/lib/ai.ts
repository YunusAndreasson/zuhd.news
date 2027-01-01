import data from '../data/edition/ai.json'
import companyData from '../data/edition/companies.json'
import { made } from './edition'
import { dayFirst, num } from './format'

export interface Model {
  name: string
  date: string
  org: string
  cc: string | null
  open: boolean
  score: number
  low: number
  high: number
}
export interface Step extends Pick<Model, 'date' | 'org' | 'cc' | 'score'> {
  model: string
}
export const models = data.models as Model[]
export const compute = data.compute as (Pick<Model, 'name' | 'date' | 'org' | 'cc'> & { flop: number })[]
export const best = models.reduce((a, b) => (b.score > a.score ? b : a))
/** Each model that beat every one before it. */
export const record = (list: Model[]) => {
  let top = -Infinity
  return list.filter((m) => m.score > top && ((top = m.score), true))
}

/** How far the best Chinese model stands behind the best American one, in time and not in points. */
export const gap = (() => {
  const from = (cc: string) => models.filter((m) => m.cc === cc)
  const china = record(from('CN')).at(-1)
  const equal = china && from('US').find((m) => m.score >= china.score)
  if (!china || !equal) return null
  const months = Math.round((made.getTime() - Date.parse(equal.date)) / (30.44 * 864e5))
  // Every score has a margin, so the lead does too: how long ago the low and the high end were reached.
  const ago = (score: number) => {
    const m = from('US').find((o) => o.score >= score)
    return m ? Math.round((made.getTime() - Date.parse(m.date)) / (30.44 * 864e5)) : 0
  }
  return { china, equal, months, least: ago(china.high), most: ago(china.low) }
})()

/** A length of time as a person would say it, from minutes. */
export const span = (minutes: number) =>
  minutes < 1
    ? `${num(minutes * 60)} seconds`
    : minutes < 90
      ? `${num(minutes)} minutes`
      : `${num(minutes / 60, minutes < 600 ? 1 : 0)} hours`

const about: Record<string, { title: string; what: string; name: string; floor?: string }> = {
  science: {
    title: 'Answer hard science questions',
    what: 'Physics, chemistry and biology at doctoral level, with four choices each. Guessing gets 25%.',
    name: 'GPQA Diamond',
  },
  maths: {
    title: 'Solve new, very hard maths problems',
    what: 'New problems written by mathematicians, kept secret so no model has seen the answers.',
    name: 'FrontierMath',
  },
  code: {
    title: 'Fix real software bugs',
    what: 'Faults taken from well-known open projects. The repair must pass the project’s own checks.',
    name: 'SWE-bench Verified',
  },
  puzzles: {
    title: 'See the rule in a picture puzzle',
    what: 'A few coloured grids show a pattern. The model has to work out the rule and apply it to a new one.',
    name: 'ARC-AGI-2',
  },
  facts: {
    title: 'Get facts right from memory',
    what: 'Short questions with one right answer, and no looking things up.',
    name: 'SimpleQA Verified',
  },
  jobs: {
    title: 'Match a hired freelancer',
    what: 'Real projects in design, video, data and more, judged against what a hired professional delivered.',
    name: 'Remote Labor Index',
  },
  computer: {
    title: 'Do everyday tasks on a computer',
    what: 'Everyday tasks done with a mouse and keyboard on a real screen. Part marks count.',
    name: 'OSWorld 2',
  },
  hacking: {
    title: 'Solve hacking contest puzzles',
    what: 'Challenges from professional hacking contests, with no hints.',
    name: 'Cybench',
  },
  chess: {
    title: 'Find the best chess move',
    what: 'Positions where one move is clearly best.',
    name: 'Chess puzzles',
  },
}
const yearBefore = new Date(made.getTime() - 365 * 864e5).toISOString().slice(0, 10)
const upTo = (steps: Step[], date: string) => steps.findLast((s) => s.date <= date)
export const tests = data.tests
  .filter((t) => about[t.id])
  .map((t) => ({
    ...t,
    ...about[t.id],
    steps: t.steps as Step[],
    now: t.steps.at(-1)! as Step,
    before: upTo(t.steps as Step[], yearBefore),
  }))
  .sort((a, b) => b.now.score - a.now.score)
export const time = data.tests.find((t) => t.id === 'time')

/** The companies the AI boom runs on, by what their shares did over the series. */
const TECH = new Set([
  'nvidia',
  'apple',
  'alphabet',
  'microsoft',
  'amazon',
  'tsmc',
  'meta',
  'broadcom',
  'tesla',
  'samsung',
  'micron',
  'amd',
  'skhynix',
  'asml',
  'spacex',
])
export const tech = companyData.companies
  .filter((c) => TECH.has(c.id) && c.marketValue && c.series.values.length > 20)
  .map((c) => {
    const change = c.series.values.at(-1)! / c.series.values[0] - 1
    return { ...c, change, before: c.marketValue / (1 + change), since: dayFirst(c.series.periods[0]) }
  })
  .sort((a, b) => b.marketValue - a.marketValue)
export const techBefore = tech.reduce((s, c) => s + c.before, 0)
export const techNow = tech.reduce((s, c) => s + c.marketValue, 0)

/** How fast the computing behind the largest models has grown: the months it takes to double, over the records since 2012. */
export const doubling = (() => {
  let top = 0
  const records = compute.filter((m) => m.date >= '2012' && m.flop > top && ((top = m.flop), true))
  const xs = records.map((m) => Date.parse(m.date) / (30.44 * 864e5))
  const ys = records.map((m) => Math.log2(m.flop))
  const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length
  const [mx, my] = [mean(xs), mean(ys)]
  const slope =
    xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0)
  return { months: 1 / slope, records }
})()
