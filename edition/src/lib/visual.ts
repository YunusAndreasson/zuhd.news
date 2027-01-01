// Which picture stands with a story: one rule for the card that draws it and the page that leaves room for it.
import { chartOf, fits, leading, type Chart } from './charts'
import type { Story } from './edition'
import { aged, learn } from './learn'
import { mapped, placed } from './map'
import { measure } from './measures'

interface Place {
  /** The leading story's, across its column. */
  large?: boolean
  /** The small one beside a headline. */
  thumb?: boolean
  /** False where the page already shows the story's chart. */
  chart?: boolean
}
export type Visual = { kind: 'plate'; plate: Chart } | { kind: 'photo' | 'map' | 'tile' } | null

export const visual = (s: Story, { large, thumb, chart = true }: Place = {}): Visual => {
  const photo = learn(s).photo
  const own = chart && !thumb ? chartOf(s) : null
  // The leading story keeps its picture, for the chart stands beneath it.
  const loose = !large && aged(photo) && !!own
  // A chart that tells the story well comes before a picture that only comes near it.
  const telling = thumb || (photo && !loose) ? null : large ? leading(s) : own
  if (telling && (large || telling.worth > (photo ? 3 : 2)) && fits(telling, large))
    return { kind: 'plate', plate: telling }
  if (photo) return { kind: 'photo' }
  if (mapped(s)) return { kind: 'map' }
  // The leading story is not left without a picture while it has any chart at all.
  if (large && own && fits(own, true)) return { kind: 'plate', plate: own }
  // Nor while it happened anywhere: even a capital says where.
  if (large && placed(s)) return { kind: 'map' }
  const m = measure(s.chart)
  return m && !large && (!thumb || (m.label.length < 19 && !m.sum)) ? { kind: 'tile' } : null
}
