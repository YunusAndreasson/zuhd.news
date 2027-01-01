import outbreakData from '../data/edition/outbreak.json'
import conflictData from '../data/edition/conflict.json'
import ipcData from '../data/edition/ipc.json'
import genocideData from '../data/edition/genocide.json'
import { codeFromTopojsonName } from '../../../shared/countries/iso'
import type { MetricKey } from '../../../shared/countries/country-ranking'
import { fortnight, stories, type Story } from './edition'
import { day, oneIn, people } from './format'
import { measure } from './measures'
import { metrics, type Metric } from './metrics'
import { peopleIn, population } from './world'

export const hunger = ipcData.totals
  .map((t) => ({
    cc: t.iso2,
    analysed: t.analysed,
    crisis: t.p3plus,
    emergency: t.p4 + t.p5,
    famine: t.p5,
    vintage: t.vintage,
  }))
  .sort((a, b) => b.crisis - a.crisis)
export const genocide = genocideData.situations.filter((s) => s.finding === 'determination')
const long: Record<string, string> = {
  'Democratic Republic of the Congo': 'CD',
  'Central African Republic': 'CF',
  'South Sudan': 'SS',
  'Bosnia and Herzegovina': 'BA',
  'United States': 'US',
}
export const conflict = {
  span: `${day(conflictData.windowStart)} to ${day(conflictData.windowEnd)}`,
  killed: conflictData.events.reduce((sum, e) => sum + e.fatalities, 0),
  events: conflictData.events,
  countries: Object.entries(Object.groupBy(conflictData.events, (e) => e.country))
    .map(([name, events]) => ({
      name,
      cc: long[name] ?? codeFromTopojsonName(name),
      killed: events!.reduce((s, e) => s + e.fatalities, 0),
      events: events!.length,
    }))
    .sort((a, b) => b.killed - a.killed),
}

// Which country figure sits beside a story. Matched on plain words, and printed
// as background on the country, never as a claim about the story.
const subjects: [RegExp, MetricKey][] = [
  [/\bremittance/i, 'remittancePctGdp'],
  [/\b(refugee|asylum|displaced|deport)/i, 'refugeesProduced'],
  [/\b(journalis|newspaper|press freedom|Mada Masr|censor|broadcaster)/i, 'pressFreedomScore'],
  [/\b(corrupt|brib|embezzl|kickback)/i, 'corruptionCpi'],
  [/\b(emission|climate|carbon|coal)\b/i, 'co2PerCapita'],
  [/\b(migrant|immigra)/i, 'migrantPct'],
  [/\b(aircraft carrier|missile|army|military|troops|drone|navy|defence|S-400)/i, 'militaryPctGdp'],
  [/\b(election|parliament|court|protest|opposition|governor|referendum)\b/i, 'democracyIndex'],
  [/\b(cyberattack|hack|internet|online|wallet|app)\b/i, 'internetPct'],
  [/\b(AI|chip|semiconductor|robot)\b/, 'rdPctGdp'],
  [/\b(household|wage|inflation|debt|prices|tax)/i, 'gdpPerCapita'],
  [/\b(disease|fever|hospital|vaccin|outbreak)/i, 'lifeExpectancy'],
]
/** The figure that fits the story, if there is one, then income, which is background to nearly everything. */
export const background = (s: Story) => {
  if (!s.cc) return []
  const found: { key: MetricKey; metric: Metric }[] = []
  for (const [words, key] of subjects) {
    const metric = metrics.get(key)
    if (words.test(s.text) && metric?.values[s.cc]) {
      found.push({ key, metric })
      break
    }
  }
  const income = metrics.get('gdpPerCapita')
  // Income says little about a study or a product. It is background to politics and money.
  const civic = s.desk === 'politics' || s.desk === 'economy'
  if (civic && income?.values[s.cc] && found[0]?.key !== 'gdpPerCapita')
    found.push({ key: 'gdpPerCapita', metric: income })
  return found
}
export const share = (cc: string) => {
  const here = peopleIn(cc)
  return here
    ? { here, text: `${people(here)} people live here, ${oneIn(here / population)} of the world.` }
    : null
}

// A subject half the edition shares connects nothing.
const common = new Map<string, number>()
for (const s of stories) for (const c of new Set(s.concepts)) common.set(c, (common.get(c) ?? 0) + 1)
const binds = (c: string) => 3 / common.get(c)!

/** Stories in this edition that share a subject, and earlier ones from the same country. */
export const related = (s: Story) => {
  const subjects = new Set(s.concepts)
  const near = stories
    .filter((o) => o !== s)
    .map((o) => {
      // The country and the desk only order stories that share a subject. Alone they relate nothing,
      // and nor does one person who is in half the news.
      const shared =
        (o.concepts ?? []).filter((c) => subjects.has(c)).reduce((sum, c) => sum + binds(c), 0) +
        (o.chart && o.chart === s.chart ? 2 : 0)
      const near = (o.cc && o.cc === s.cc ? 0.75 : 0) + (o.desk === s.desk ? 0.5 : 0)
      return { o, shared, score: shared + near }
    })
    .filter((x) => x.shared >= 1 && x.score >= 1.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map((x) => x.o)
  const taken = new Set([s.slug, ...near.map((o) => o.slug)])
  const earlier = s.cc
    ? fortnight.filter((p) => p.cc === s.cc && !taken.has(p.slug)).sort((a, b) => b.time - a.time)
    : []
  return { near, earlier: earlier.slice(0, 5), count: earlier.length }
}

const escape = (t: string) =>
  t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
/** A paragraph as HTML: countries link to their page and named measures to their chart. */
export const prose = (text: string, s: Story, linked: Set<string>) => {
  let html = escape(text).replace(/\[([^\]]+)\]\(country:([A-Z]{2})\)/g, (_, name, cc) =>
    peopleIn(cc) ? `<a href="/country/${cc}">${name}</a>` : name,
  )
  html = html.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  for (const { mention, indicatorId } of s.entities ?? []) {
    const m = measure(indicatorId)
    const at = html.indexOf(escape(mention))
    // Once a story, and never inside a tag or a link that is already there.
    if (!m || linked.has(m.id) || at < 0 || /<a [^>]*>[^<]*$|<[^>]*$/.test(html.slice(0, at))) continue
    linked.add(m.id)
    html =
      html.slice(0, at) +
      `<a href="/data#${encodeURIComponent(m.id)}">${escape(mention)}</a>` +
      html.slice(at + escape(mention).length)
  }
  return html
}

/** Two weeks of datelines against where people live. */
export const missed = (() => {
  const told = new Set(fortnight.flatMap((p) => [p.cc, ...p.names]))
  return Object.keys(metrics.get('population')?.values ?? {})
    .map((cc) => ({ cc, people: peopleIn(cc) }))
    .filter((c) => c.people > 5e6 && !told.has(c.cc))
    .sort((a, b) => b.people - a.people)
})()

/** The Ebola epidemic by health zone, as the ministry counts it: now, and four weeks before. */
export const ebola = (() => {
  const zones = outbreakData.zones.toSorted((a, b) => b.cases - a.cases)
  if (!zones.length) return null
  const sum = (key: 'cases' | 'before') => zones.reduce((n, z) => n + (z[key] ?? 0), 0)
  // A zone that went from two cases to eight says little. A hundred is enough to speak of a pace.
  const fastest = zones
    .filter((z) => z.before >= 100)
    .reduce((a, b) => (b.cases / b.before > a.cases / a.before ? b : a), zones[0])
  return { zones, fastest, cases: sum('cases'), before: sum('before'), asOf: zones[0].asOf }
})()
