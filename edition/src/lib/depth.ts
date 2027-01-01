import data from '../data/edition/depth.json'
import type { Report, Story } from './edition'
import type { From } from './charts'
export interface Depth {
  /** What the outlets add to the story, in our words. */
  more: { text: string; from: { title: string; url: string } }[]
  /** What is borne out, what rests on one party's word, and what is not known. */
  standing: { known: string | null; said: string | null; unknown: string | null }
  /** The same in a few words, for a front page. */
  claim: string | null
  before: ({ text: string } & Report)[]
  figures: { value: string; label: string; from: From }[]
  next: { text: string; date: string | null; from: From } | null
}
const all = data as unknown as Record<string, Partial<Depth> | undefined>
/** The background scripts/depth.mjs found in our own archive, if there was any. */
export const depth = (s: Story): Depth => ({
  more: [],
  standing: { known: null, said: null, unknown: null },
  claim: null,

  before: [],
  figures: [],
  next: null,
  ...all[s.slug],
})

/** Its figures that stand by themselves. One of ours from more than a month before belongs to another turn of the
 * story, and a label that leans on words printed elsewhere does not say what its number is of. */
export const figures = (s: Story) =>
  depth(s).figures.filter(
    ({ from, label }) =>
      (!from || !('date' in from) || Date.parse(s.date) - Date.parse(from.date) < 30 * 864e5) &&
      !/\b(those|these)\b/i.test(label),
  )
