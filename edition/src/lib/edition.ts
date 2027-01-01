import { publication, schedule } from './publication'
import { cited } from './cited'
import feed from '../data/edition/feed.json'
import mapData from '../data/edition/map.json'
import leadData from '../data/edition/map-leads.json'
import told from '../data/edition/events.json'
import edited from '../data/edition/edit.json'
import { countryAt } from './geo'
import { region } from './regions'
import { outlet } from './format'

export const desks = {
  politics: 'Politics',
  economy: 'Economy',
  science: 'Science',
  tech: 'Technology',
} as const
export type Desk = keyof typeof desks

interface Source {
  name: string
  url?: string | null
  country?: string | null
  sentiment?: number | null
  angle?: string | null
}
export interface Report {
  slug: string
  title: string
  date: string
}
interface FeedStory extends Report {
  publishedAt?: number
  addedAt?: number
  sentences: string[]
  sources: Source[]
  concepts?: string[]
  eventCoverage?: number | null
  sentimentDivergence?: number | null
  entities?: { mention: string; indicatorId: string }[]
  chart?: string
  location?: string | null
  lat?: number | null
  lng?: number | null
}

export const made = new Date(feed.generated)
const leads: Record<string, string> = leadData.leads
export const plain = (s: string) => s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
const undated = (s: string, place?: string | null) =>
  place && s.startsWith(place + ' — ') ? s.slice(place.length + 3) : s.replace(/^[^.—]{2,40} — /, '')

export const issue = schedule(made)
export const utc = publication(made.getTime(), 'UTC')

/** What scripts/edit.mjs decided. Its order and groups hold for the edition they were made for and no other. */
const desk = Object.assign(
  { edition: '', headlines: {}, deks: {}, settled: [], moved: {}, rank: [], running: [], changes: [] },
  edited,
) as {
  edition: string
  headlines: Record<string, string>
  /** What to print under a headline: something it does not say. */
  deks: Record<string, string>
  /** Stories whose text gives an account that a later one has overtaken. */
  settled: string[]
  moved: Record<string, Desk>
  rank: string[]
  changes: {
    slug: string
    about: string
    was: string
    now: string
    from: Report
  }[]
  running: { name: string; now: string[]; earlier: { slug: string; title: string; time: number }[] }[]
}
const current = desk.edition === feed.generated

/** A name like S-400 or a short compound like ex-president is not broken at its hyphen. */
export const whole = (text: string) =>
  text.replace(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)+/gu, (word) =>
    word.length <= 14 ? word.replaceAll('-', '\u2060-\u2060') : word,
  )
/** The same words without the joiners, for titles and descriptions that other software reads. */
export const bare = (text: string) => text.replaceAll('\u2060', '')
const open = (story: FeedStory, id: Desk) => {
  const cc = story.lat != null && story.lng != null ? countryAt(story.lng, story.lat) : undefined
  const body = story.sentences.map((s, i) => (i ? s : undated(s, story.location)))
  return {
    ...story,
    sources: story.sources.map((source) => ({ ...source, name: outlet(source.name) })),
    title: whole(desk.headlines[story.slug] ?? story.title),
    short: story.title,
    desk: desk.moved[story.slug] ?? id,
    settled: desk.settled.includes(story.slug),
    fresh: (story.addedAt ?? 0) >= issue.start,
    cc,
    region: region(cc),
    body,
    lead: whole(desk.deks[story.slug] || (leads[story.slug] ?? plain(body[0]))),
    text: plain(story.title + ' ' + body.join(' ')),
  }
}
export type Story = ReturnType<typeof open>

/** Everything the feed holds, newest first. A story the pipeline left unfinished is left out, not half drawn. */
export const stories: Story[] = (Object.entries(feed.categories) as [Desk, FeedStory[]][])
  .filter(([desk]) => desk in desks)
  .flatMap(([desk, items]) =>
    items.filter((s) => s.sentences?.length && s.sources?.length).map((s) => open(s, desk)),
  )
  .sort((a, b) => b.date.localeCompare(a.date))
const bySlug = new Map(stories.map((s) => [s.slug, s]))
export const story = (slug: string) => bySlug.get(slug)

const hoursOld = (s: Story) => Math.max(0, (made.getTime() - Date.parse(s.date)) / 3.6e6)

// Which story leads, decided the same way every time: how widely the event was
// reported, whether there is a figure to show, how recent it is, and a weight
// for the desks that carry public affairs. feed.lead overrides it.
const weight: Record<Desk, number> = { politics: 1.6, economy: 1.2, science: 0.5, tech: 0.2 }
const score = (s: Story) =>
  weight[s.desk] +
  Math.min(2.4, Math.log2(1 + (s.eventCoverage ?? 0) / 60)) * (weight[s.desk] > 1 ? 1 : 0.5) +
  (s.chart ? 0.6 : 0) +
  (new Set(s.sources.map((x) => x.country).filter(Boolean)).size > 1 ? 0.4 : 0) -
  hoursOld(s) / 9
const wanted = story((feed as { lead?: string }).lead ?? '')
const pick = () => {
  const left = stories.map((s) => ({ s, base: score(s) }))
  const chosen: Story[] = []
  const deskCount = new Map<Desk, number>()
  const countries = new Map<string, number>()
  const value = ({ s, base }: (typeof left)[number]) =>
    base - (deskCount.get(s.desk) ?? 0) * 0.7 - (s.cc ? (countries.get(s.cc) ?? 0) * 1.2 : 0)
  while (left.length) {
    // Keep stable ties in the previous order, including after the newsroom's lead.
    const lead = !chosen.length && wanted
    if (!lead) left.sort((a, b) => value(b) - value(a))
    const [{ s }] = left.splice(lead ? stories.indexOf(lead) : 0, 1)
    chosen.push(s)
    deskCount.set(s.desk, (deskCount.get(s.desk) ?? 0) + 1)
    if (s.cc) countries.set(s.cc, (countries.get(s.cc) ?? 0) + 1)
  }
  return chosen
}
/** Every story, the one that matters most first. */
export const ranked: Story[] = (() => {
  const chosen = (current ? desk.rank : []).map(story).filter((s) => s !== undefined)
  return [...new Set([...(wanted ? [wanted] : []), ...chosen, ...pick()])]
})()
export const fresh = stories.filter((s) => s.fresh)

/** Stories that have run for days: what this edition adds, and how it got here. */
export const running = (current ? desk.running : [])
  .map((r) => ({
    ...r,
    now: r.now
      .map(story)
      .filter((s) => s !== undefined)
      .sort((a, b) => a.date.localeCompare(b.date)),
  }))
  .filter((r) => r.now.length > 0)
/** What we last reported that is no longer so, by the weight of today's story. */
export const changes = (current ? desk.changes : [])
  .flatMap((c) => {
    const s = story(c.slug)
    return s ? [{ ...c, was: whole(c.was), now: whole(c.now), story: s }] : []
  })
  .sort((a, b) => ranked.indexOf(a.story) - ranked.indexOf(b.story))
/** The whole account of the few things that dominate, from scripts/event.mjs. */
interface Told {
  text: string
  from: Report[]
}
export interface Event {
  id: string
  name: string
  lede: Told
  known: Told[]
  claimed: Told[]
  unknown: Told[]
  parts: (Told & { head: string })[]
  now: string[]
  reports: Told['from']
}
export const events = (
  (told as { edition?: string }).edition === feed.generated
    ? ((told as { events?: Event[] }).events ?? [])
    : []
).filter((e) => e.now.some((slug) => story(slug)))
export const eventOf = (s: Story) => events.find((e) => e.now.includes(s.slug))
export const thread = (s: Story) => running.find((r) => r.now.includes(s))

/** Two weeks of published stories, for what has and has not been covered. */
export const fortnight = mapData.points.map((p) => ({
  slug: p.slug,
  title: p.title,
  time: p.t,
  cc: countryAt(p.lng, p.lat),
  /** Countries the text names, wherever its dateline is. */
  names: (p as { k?: string[] }).k ?? [],
}))

export const url = (s: Pick<Report, 'slug'>) =>
  story(s.slug) || cited[s.slug] ? `/a/${s.slug}` : `https://zuhd.news/a/${s.slug}`
// Search and the earlier-report routes must agree about which stories are available.
export const earlier = Object.entries(cited).flatMap(([slug, report]) =>
  report && !story(slug) ? [{ slug, report }] : [],
)
export const headlines = ranked.map((s) => ({
  href: url(s),
  title: s.title,
  location: s.location ?? '',
  desk: desks[s.desk],
  date: s.date,
  addedAt: s.addedAt ?? 0,
}))
