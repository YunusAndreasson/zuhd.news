// What the steps that write share: the edition's data, which story matters most before anyone has ranked them,
// and which of them may lead.
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { plain } from './archive.mjs'

const ROOT = process.env.EDITION_ROOT || fileURLToPath(new URL('..', import.meta.url))
const at = (name) => join(ROOT, 'src/data/edition', name + '.json')
export const json = (name, or) => {
  try {
    return JSON.parse(readFileSync(at(name), 'utf8'))
  } catch {
    return or
  }
}
export const save = (name, data) => {
  writeFileSync(at(name) + '.tmp', JSON.stringify(data))
  renameSync(at(name) + '.tmp', at(name))
}
export const split = (list, size) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))

/** As much of an outlet's page as a question may carry. What is written from it is checked against the same words. */
export const sheet = (text) => (text ?? '').slice(0, 3500)

/** The stories of a feed, each with its desk and its words without links. */
export const storiesOf = (feed) =>
  Object.entries(feed.categories ?? {}).flatMap(([desk, list]) =>
    list.map((s) => ({ ...s, desk, text: (s.sentences ?? []).map(plain).join(' ') })),
  )

const WEIGHT = { politics: 1.6, economy: 1.2, science: 0.5, tech: 0.2 }
/**
 * The stories, the one that matters most first: the order given for this edition if there is one, then the sum the
 * site uses when it has none (`score` in src/lib/edition.ts).
 */
export const first = (feed, rank = []) => {
  const now = Date.parse(feed.generated)
  const score = (s) =>
    (WEIGHT[s.desk] ?? 0) +
    Math.min(2.4, Math.log2(1 + (s.eventCoverage ?? 0) / 60)) * (WEIGHT[s.desk] > 1 ? 1 : 0.5) +
    (s.chart ? 0.6 : 0) +
    (new Set((s.sources ?? []).map((x) => x.country).filter(Boolean)).size > 1 ? 0.4 : 0) -
    Math.max(0, now - Date.parse(s.date)) / 3.6e6 / 9
  const place = new Map(rank.map((slug, i) => [slug, i]))
  return storiesOf(feed)
    .map((s) => ({ s, i: s.slug === feed.lead ? -1 : (place.get(s.slug) ?? Infinity), n: score(s) }))
    .sort((a, b) => (a.i === b.i ? b.n - a.n : a.i - b.i))
    .map(({ s }) => s)
}

/** Whether a story has all that a lead is printed with. */
export const whole = (slug, edit, depth) => {
  const d = depth[slug]
  return Boolean(
    edit.headlines?.[slug] &&
    edit.deks?.[slug] &&
    (d?.more?.length || d?.before?.length || d?.figures?.length),
  )
}
/** The order with the first story that is whole at its head, if there is one. */
export const led = (rank, edit, depth) => {
  const i = rank.findIndex((slug) => whole(slug, edit, depth))
  return i > 0 ? [rank[i], ...rank.slice(0, i), ...rank.slice(i + 1)] : rank
}
