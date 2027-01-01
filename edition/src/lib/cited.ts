// Earlier reports of ours that this edition refers to (scripts/cited.mjs).
import data from '../data/edition/cited.json'

interface Cited {
  title: string
  date: string
  location: string
  category: string
  /** Paragraphs, with links to countries and subjects still written as `[name](kind:id)`. */
  text: string[]
  sources: { name: string; url: string; country: string | null }[]
}
export const cited = data as unknown as Record<string, Cited | undefined>
