import { existsSync } from 'node:fs'
import { join } from 'node:path'
import data from '../data/edition/learn.json'
import { made, stories, type Story } from './edition'

export interface Photo {
  file: string
  width: number
  height: number
  caption: string
  alt: string
  subject: string
  taken: string
  /** When the exact day is known. */
  day?: string
  author: string
  license: string
  licenseUrl?: string
  page: string
  /** Whether it shows what the story is about, only where it is, or something merely near it. */
  fit?: 'subject' | 'place' | 'near' | 'none'
}
interface Quiz {
  question: string
  options: string[]
  answer: number
  evidence: string
}
interface Learn {
  terms: { word: string; meaning: string }[]
  quiz: Quiz | null
  photo?: Photo | null
}
const all = data as unknown as Record<string, Learn | undefined>
/** The words, question and picture made for a story by scripts/learn.mjs, if any were. */
const lessons = new Map<string, Learn>()
export const learn = (s: Story) =>
  lessons.getOrInsertComputed(s.slug, (slug) => {
    const found = all[slug] ?? { terms: [], quiz: null }
    // Every picture is marked as a file picture. One with nothing to do with the story is worse than a map or a chart.
    return found.photo && (found.photo.fit === 'none' || !existsSync(join('public/photo', found.photo.file)))
      ? { ...found, photo: null }
      : found
  })

/** Higher than wide: in a wide frame it loses its top or its bottom. */
export const upright = (p: Photo) => p.height > p.width
/** A picture of the thing itself from many years ago is hardly better than one of the place. */
export const aged = (p?: Photo | null) => !!p?.taken && made.getUTCFullYear() - Number(p.taken) > 5

/** Five questions on five stories, from every desk, the most widely reported first. */
export const quiz = (() => {
  const from = stories
    .filter((s) => learn(s).quiz)
    .sort((a, b) => (b.eventCoverage ?? 0) - (a.eventCoverage ?? 0))
  const chosen: Story[] = []
  for (const most of [1, 2, 5])
    for (const s of from)
      if (chosen.length < 5 && !chosen.includes(s) && chosen.filter((c) => c.desk === s.desk).length < most)
        chosen.push(s)
  return chosen.map((s) => ({ s, ...learn(s).quiz! }))
})()
