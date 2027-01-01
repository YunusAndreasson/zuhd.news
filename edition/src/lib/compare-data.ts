// What the comparison on the data page is built from: a series with its days, and our reports that name it.
import { cited } from './cited'
import { days, timeAxis } from './charts'
import type { Report, Side } from './compare'
import { bare, fortnight, stories, url } from './edition'
import { closed, isSet, measure, measures, say, type Measure } from './measures'

const dayOf = (t: number | string) => Math.floor(new Date(t).getTime() / 864e5)
const scales: [RegExp, string][] = [
  [/^%$/, 'per cent'],
  [/^ships\/day$/, 'tracked ships a day'],
  [/^views\/day$/, 'views a day'],
  [/^\$\/bbl$/, 'dollars a barrel'],
  [/^\$\/oz$/, 'dollars an ounce'],
]
const scale = (m: Measure) =>
  m.kind === 'odds' ? 'chances in 100' : (scales.find(([unit]) => unit.test(m.unit))?.[1] ?? '')
/** A price of a day that was not over is left out, because it would be read against another day's close. Where
 * a day is given twice the later reading stands. Nothing where the days are not known or not in order. */
export const side = (raw: Measure): Side | null => {
  const m = closed(raw)
  const times = days(m)
  const keep = times.map((_, i) => i).filter((i) => times[i] !== times[i + 1])
  if (!timeAxis(keep.map((i) => times[i]))) return null
  return {
    label: m.label,
    values: keep.map((i) => m.values[i]),
    shown: keep.map((i) => say(m, m.values[i])),
    periods: keep.map((i) => m.periods[i]),
    days: keep.map((i) => dayOf(times[i])),
    stepped: isSet(m),
    scale: scale(m),
    source: m.source,
  }
}

// The words a report must contain to count as naming the series. A bet has no name: only a report drawn with
// it counts. Counts and lookups are left out for the same reason.
const names = (m: Measure) => {
  if (['odds', 'record', 'attention', 'money'].includes(m.kind)) return []
  if (m.kind === 'currency') return [m.label.replace('US dollar in ', '')]
  const name = m.label.split(/,| \(/)[0].trim()
  return [name.replace(/ (crude|shares?|prices?)$/i, '').replace(/^Strait of /, '')]
}
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const texts = [
  ...stories.map((s) => ({ slug: s.slug, title: bare(s.title), date: s.date, text: s.text })),
  ...Object.entries(cited).flatMap(([slug, r]) =>
    r ? [{ slug, title: r.title, date: r.date, text: [r.title, ...r.text].join(' ') }] : [],
  ),
  ...fortnight.map((p) => ({ slug: p.slug, title: p.title, date: p.time, text: p.title })),
]
const drawn = new Map<Measure, Set<string>>()
for (const s of stories)
  for (const id of [s.chart, ...(s.entities ?? []).map((e) => e.indicatorId)]) {
    const m = measure(id)
    if (m) drawn.set(m, (drawn.get(m) ?? new Set()).add(s.slug))
  }
const find = (m: Measure): Report[] => {
  const words = names(m).filter((n) => n.length > 2)
  const named = words.length
    ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.map(escape).join('|')})(?![\\p{L}\\p{N}])`, 'u')
    : null
  const own = drawn.get(m)
  const seen = new Set<string>()
  return texts.flatMap(({ slug, title, date, text }) => {
    if (seen.has(slug) || !(own?.has(slug) || named?.test(text))) return []
    seen.add(slug)
    return [[dayOf(date), title, url({ slug })] as Report]
  })
}
export const reports = Object.fromEntries(
  measures.map((m) => [m.id, find(m)] as const).filter(([, list]) => list.length),
)
