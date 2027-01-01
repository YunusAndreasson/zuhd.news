// What we printed and had to put right afterwards. A correction is written in the story's own file, and
// scripts/cited.mjs gathers them from the whole archive. Stories in the edition also bring their own.
import data from '../data/edition/corrections.json'
import { stories } from './edition'

interface Correction {
  slug: string
  title: string
  date: string
  note: string
}
const own = stories.flatMap((s) =>
  ((s as { corrections?: { date: string; note: string }[] }).corrections ?? []).map((c) => ({
    ...c,
    slug: s.slug,
    title: s.title,
  })),
)
const kept = (data as { items?: Correction[] }).items ?? []
/** Newest first. */
export const corrections: Correction[] = [
  ...new Map([...kept, ...own].map((c) => [c.slug + c.date + c.note, c])).values(),
].sort((a, b) => b.date.localeCompare(a.date))
