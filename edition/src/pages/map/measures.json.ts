// Every country on each measure, for the map. Read only when the reader asks for that layer.
import { metrics, titles } from '../../lib/metrics'
import { pages } from '../../lib/world'
import { country } from '../../lib/regions'

const plain = (s: string) => s.replace(/^≤ ?(.*)/, '$1 or less').replace(/^≥ ?(.*)/, '$1 or more')
export interface Shown {
  low: string
  high: string
  source: string
  total: number
  /** Code, name, place from the least (0) to the most (1), figure, year, rank from the highest. */
  rows: [cc: string, name: string, at: number, value: string, year: number | null, rank: number][]
}
export const GET = () =>
  Response.json(
    Object.fromEntries(
      [...metrics]
        .filter(([key]) => titles[key])
        .map(([key, m]): [string, Shown] => {
          // A list that counts from the lowest has its scale the other way round.
          const ends = [plain(m.domain.dark), plain(m.domain.light)]
          const [low, high] = m.ascending ? ends.reverse() : ends
          const rows = Object.entries(
            m.values as Record<string, { p: number; v: string; r: number; y?: number }>,
          )
            .filter(([cc]) => pages.includes(cc))
            .sort(([, a], [, b]) => (m.ascending ? b.r - a.r : a.r - b.r))
            .map(([cc, v]): Shown['rows'][number] => [
              cc,
              country(cc),
              m.ascending ? 1 - v.p : v.p,
              v.v,
              v.y ?? null,
              m.ascending ? m.total - v.r + 1 : v.r,
            ])
          return [
            key,
            { low, high, source: m.source.replace(/^zuhd — derived/, 'Worked out'), total: m.total, rows },
          ]
        }),
    ),
  )
