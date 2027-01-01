import { region } from './regions'
import data from '../data/world.json'
import { num } from './format'

export type Key = 'population' | 'income' | 'life' | 'child' | 'births'
export const first = data.first
export const updated = data.updated
export const countries = data.countries as unknown as Record<string, Partial<Record<Key, (number | null)[]>>>
type Series = (number | null)[]
// The comparison line is identical across country pages. Sort each year's readings once.
const medians = new Map<Key, Series>()
export const middle = (key: Key) =>
  medians.getOrInsertComputed(key, () => {
    const values = Object.values(countries).map((c) => c[key] ?? [])
    return Array.from({ length: Math.max(...values.map((v) => v.length)) }, (_, i) => {
      const year = values
        .map((v) => v[i])
        .filter((v) => v != null)
        .sort((a, b) => a - b)
      return year.length > 100 ? year[Math.floor(year.length / 2)] : null
    })
  })
export type BubbleRow = [
  code: string,
  name: string,
  region: string,
  population: Series,
  income: Series,
  life: Series,
  child: Series,
  births: Series,
]
export const bubbleCountries = Object.entries(countries).filter(
  ([cc, c]) => region(cc) && c.income && c.life && c.population,
)
export const population = data.world.population.values.at(-1)![1]
export const peopleIn = (cc: string) => countries[cc]?.population?.findLast((v) => v !== null) ?? 0

const pct = (v: number) => num(v, v < 10 ? 1 : 0) + '%'
type Row = [
  title: string,
  better: 'up' | 'down' | null,
  format: (v: number) => string,
  ask: string,
  scale: [number, number],
]
// What each world series is, which way is better, and how the question is put.
const about: Record<string, Row> = {
  child: [
    'Children who die before the age of five',
    'down',
    (v) => num(v) + ' of 1,000',
    'How many of every 1,000 children die before they turn five?',
    [0, 150],
  ],
  poverty: [
    'People living on less than $3 a day',
    'down',
    pct,
    'What share of people live on less than $3 a day?',
    [0, 70],
  ],
  life: [
    'Life expectancy',
    'up',
    (v) => num(v, 1) + ' years',
    'How long can a child born now expect to live?',
    [40, 90],
  ],
  electricity: [
    'People with electricity',
    'up',
    pct,
    'What share of people have electricity at home?',
    [40, 100],
  ],
  girls: [
    'Girls who finish primary school',
    'up',
    pct,
    'What share of girls finish primary school?',
    [40, 100],
  ],
  measles: [
    'One-year-olds vaccinated against measles',
    'up',
    pct,
    'What share of one-year-olds are vaccinated against measles?',
    [0, 100],
  ],
  water: [
    'People with basic drinking water',
    'up',
    pct,
    'What share of people have basic drinking water?',
    [50, 100],
  ],
  literacy: [
    'Adults who can read and write',
    'up',
    pct,
    'What share of adults can read and write?',
    [40, 100],
  ],
  mothers: [
    'Women who die from pregnancy or birth',
    'down',
    (v) => num(v) + ' per 100,000 births',
    'For every 100,000 births, how many mothers die?',
    [0, 700],
  ],
  hunger: [
    'People who do not get enough to eat',
    'down',
    pct,
    'What share of people do not get enough to eat?',
    [0, 25],
  ],
  parliament: [
    'Seats in parliament held by women',
    'up',
    pct,
    'What share of seats in parliament do women hold?',
    [0, 60],
  ],
  births: [
    'Births per woman',
    null,
    (v) => num(v, 1),
    'How many children does the average woman have?',
    [0, 7],
  ],
  emissions: [
    'Greenhouse gases emitted in a year',
    'down',
    (v) => num(v / 1000, 1) + ' billion tonnes',
    'How much greenhouse gas does the world emit in a year?',
    [10000, 90000],
  ],
  forest: ['Land covered by forest', 'up', pct, 'How much of the world’s land is forest?', [15, 45]],
}
export const trends = Object.entries(about).map(([id, [title, better, format, ask, scale]]) => {
  const { values: every, code } = data.world[id as keyof typeof data.world]
  const values = (every as [number, number][]).filter(([year]) => year >= 1960)
  const [start, end] = [values[0], values.at(-1)!]
  const improved = better === null ? null : better === 'up' ? end[1] > start[1] : end[1] < start[1]
  // A long gain can hide a recent loss. Say so where the last figure is worse than the best of the ten years before it.
  const recent = values.filter(([year]) => year >= end[0] - 10)
  const best = better && recent.reduce((a, b) => ((better === 'up' ? b[1] > a[1] : b[1] < a[1]) ? b : a))
  // Judged on the three years around the best one, so a single odd year in the survey data is not a peak.
  const around = best ? values.filter(([year]) => Math.abs(year - best[0]) <= 1).map(([, v]) => v) : []
  const peak = around.reduce((a, b) => a + b, 0) / around.length
  const lost = better === 'up' ? peak - end[1] : end[1] - peak
  const slipped = improved && best && best[0] < end[0] - 1 && lost / end[1] > 0.015 ? best : null
  return { id, title, better, format, ask, scale, code, values, start, end, improved, slipped }
})
export type Trend = (typeof trends)[number]

/** Countries with a page of their own. */
export const pages = Object.keys(countries).filter((cc) => region(cc) && peopleIn(cc))
