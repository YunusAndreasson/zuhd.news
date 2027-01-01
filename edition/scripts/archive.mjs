// What this newsroom has already published, and a search over it.
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { page } from './pages.mjs'

const flag = process.argv.indexOf('--archive')
export const ARCHIVE =
  flag > 0
    ? resolve(process.argv[flag + 1])
    : process.env.EDITION_ARCHIVE || fileURLToPath(new URL('../../content/articles', import.meta.url))
/** Text without its links. */
export const plain = (s) => s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')

const COMMON = new Set(
  'the a an and or but of in on at to for from by with as is are was were be been it its he she they their his her that this which who said says say will would could after before over under more than not no new one two three first last year years day days week month people country government also has have had about into out up down against between during since until while'.split(
    ' ',
  ),
)
const terms = (s) =>
  (
    s
      .toLowerCase()
      .normalize('NFD')
      .match(/[\p{L}\p{N}]{3,}/gu) ?? []
  )
    .filter((w) => !COMMON.has(w))
    .map((w) => w.replace(/(ies|es|s|ing|ed)$/, ''))

/** Every report in the folder: title, date, words. */
export const read = (ARCHIVE) => {
  const reports = []
  for (const file of readdirSync(ARCHIVE)) {
    if (!file.endsWith('.md')) continue
    const raw = readFileSync(join(ARCHIVE, file), 'utf8')
    const end = raw.indexOf('\n---', 4)
    const head = raw.slice(0, end)
    const title = head.match(/^title: "?(.*?)"?$/m)?.[1]?.replace(/\\"/g, '"')
    const date = head.match(/^date: "?([^"\n]+)/m)?.[1]
    if (!title || !date) continue
    const names = [
      ...(head.match(/^concepts:\n((?: +- .*\n?)*)/m)?.[1] ?? '').matchAll(/- "?(.*?)"?$/gm),
    ].map((m) => m[1])
    const text = plain(raw.slice(end + 4))
      .replace(/\s+/g, ' ')
      .trim()
    reports.push({ slug: file.slice(0, -3), title, date, text, names })
  }
  return reports
}

/** The reports nearest to each story by the rare words and names they share (BM25). */
export const search = (reports) => {
  const index = new Map()
  let total = 0
  for (const [i, r] of reports.entries()) {
    const count = new Map()
    const all = [...terms(r.text), ...terms(r.title), ...terms(r.title), ...r.names.flatMap(terms)]
    r.size = all.length
    total += r.size
    for (const w of all) count.set(w, (count.get(w) ?? 0) + 1)
    for (const [w, n] of count) {
      if (!index.has(w)) index.set(w, [])
      index.get(w).push([i, n])
    }
  }
  const mean = total / reports.length
  /** With `days`, only what is that recent, and no more than six. */
  return (story, days) => {
    const score = new Map()
    const weight = new Map()
    for (const w of terms(story.text)) weight.set(w, 1)
    for (const w of terms(story.title)) weight.set(w, 1.6)
    for (const w of (story.concepts ?? []).flatMap(terms)) weight.set(w, 2.2)
    for (const [w, k] of weight) {
      const found = index.get(w) ?? []
      const rare = Math.log(1 + (reports.length - found.length + 0.5) / (found.length + 0.5))
      for (const [i, n] of found)
        score.set(
          i,
          (score.get(i) ?? 0) + (k * rare * n * 2.2) / (n + 1.2 * (0.25 + (0.75 * reports[i].size) / mean)),
        )
    }
    const since = days ? new Date(Date.parse(story.date) - days * 864e5).toISOString() : ''
    const best = [...score]
      .sort((a, b) => b[1] - a[1])
      .map(([i]) => reports[i])
      .filter((r) => r.slug !== story.slug && r.date < story.date && r.date > since)
      .slice(0, 120)
    if (days) return best.slice(0, 6)
    // Mostly the nearest, and some of the nearest from longer ago, so that the start is there too.
    const old = new Date(Date.parse(story.date) - 30 * 864e5).toISOString()
    const near = best.slice(0, 10)
    return [...near, ...best.filter((r) => r.date < old && !near.includes(r)).slice(0, 6)].sort((a, b) =>
      a.date.localeCompare(b.date),
    )
  }
}

/** The outlets a story rests on, as far as their pages can be read. */
export const outlets = async (story) => {
  const pages = await Promise.all(
    story.sources
      .filter((o) => o.url)
      .slice(0, 4)
      .map(async (o) => ({
        title: o.name,
        url: o.url,
        country: o.country,
        names: [o.name],
        text: await page(o.url),
      })),
  )
  return pages.filter((o) => o.text).slice(0, 3)
}
