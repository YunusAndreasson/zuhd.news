// What came of an edition: what it has, what it lacks and what it cost. publish.mjs writes it to
// node_modules/.cache/edition-report.json and prints it in one line.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export const DATA = 'src/data/edition'
export const load = (path, or) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return or
  }
}
/** The stories that get a page, by the same rule as src/lib/edition.ts: an unfinished one is left out. */
export const storiesOf = (feed) =>
  ['politics', 'economy', 'science', 'tech']
    .flatMap((desk) => feed?.categories?.[desk] ?? [])
    .filter((s) => s.sentences?.length && s.sources?.length)

/**
 * What an edition has, and what a reader or an editor would miss in it.
 * @param {string} root
 * @param {Set<string>} old the stories of the edition before it
 */
export function contents(root, old = new Set()) {
  const read = (name) => load(join(root, DATA, name + '.json'), {})
  const [feed, edit, depth, learn, charts, question] = [
    'feed',
    'edit',
    'depth',
    'learn',
    'charts',
    'question',
  ].map(read)
  const stories = storiesOf(feed)
  const fresh = stories.filter((s) => !old.has(s.slug))
  const ranked = edit.edition === feed.generated ? (edit.rank ?? []) : []
  const place = (s) => (ranked.includes(s.slug) ? ranked.indexOf(s.slug) : ranked.length)
  const top = stories
    .toSorted((a, b) => place(a) - place(b) || (b.eventCoverage ?? 0) - (a.eventCoverage ?? 0))
    .slice(0, 12)
  const pictured = ({ slug }) => {
    const photo = learn[slug]?.photo
    return !!photo && photo.fit !== 'none' && existsSync(join(root, 'public/photo', photo.file))
  }
  const deep = ({ slug }) => ['more', 'before', 'figures'].some((key) => depth[slug]?.[key]?.length)
  const events = (read('events').events ?? []).map((e) => e.name)
  const missing = []
  const lack = (list, of, what) => list.length && missing.push(`${list.length} of ${of} ${what}`)
  if (ranked.length < 2) missing.push("the editor's order of the front page: the site's own sum stands in")
  lack(
    stories.filter((s) => !edit.headlines?.[s.slug]),
    stories.length,
    "stories have no headline but the newsroom's short title",
  )
  lack(
    top.filter((s) => !pictured(s)),
    `the top ${top.length}`,
    'have no picture',
  )
  lack(
    fresh.filter((s) => !deep(s)),
    `${fresh.length} new stories`,
    'have nothing behind them',
  )
  lack(
    fresh.filter((s) => charts[s.slug] === undefined),
    `${fresh.length} new stories`,
    'were not looked at for a chart',
  )
  const untold = ranked.length ? (edit.running ?? []).slice(0, 4).filter((r) => !events.includes(r.name)) : []
  if (untold.length) missing.push(`no account of ${untold.map((r) => r.name).join(', ')}`)
  const day = (t) => String(t ?? '').slice(0, 10)
  const asked = question.written ?? question.edition
  if (!question.question) missing.push('no question of the day')
  else if (day(asked) !== day(feed.generated))
    missing.push(`no question of the day: that of ${day(asked)} stands`)
  return {
    edition: feed.generated ?? null,
    made: {
      stories: stories.length,
      new: fresh.length,
      headlines: stories.filter((s) => edit.headlines?.[s.slug]).length,
      deepened: stories.filter(deep).length,
      pictures: stories.filter(pictured).length,
      charts: stories.filter((s) => charts[s.slug]?.form).length,
      events: events.length,
    },
    front: {
      lead: ranked[0] ?? null,
      // The stories on the front page by desk, and behind it all there were to choose from.
      desks: Object.fromEntries(
        ['politics', 'economy', 'tech', 'science'].map((desk) => {
          const slugs = Object.entries(feed.categories ?? {}).flatMap(([id, list]) =>
            list
              .filter((s) => stories.includes(s) && (edit.moved?.[s.slug] ?? id) === desk)
              .map((s) => s.slug),
          )
          return [desk, { front: ranked.filter((slug) => slugs.includes(slug)).length, of: slugs.length }]
        }),
      ),
    },
    missing,
  }
}
/** What a run asked of the models, from the log that ask.mjs keeps, and a line on what was not answered. */
export function callsOf(path, since) {
  let lines = []
  try {
    lines = readFileSync(path, 'utf8')
      .split('\n')
      .flatMap((l) => {
        try {
          return [JSON.parse(l)]
        } catch {
          return []
        }
      })
      .filter((c) => c.at >= since)
  } catch {}
  const sum = (key) => lines.reduce((n, c) => n + (c[key] || 0), 0)
  const calls = {
    count: lines.length,
    in: sum('in'),
    out: sum('out'),
    usd: Math.round(sum('usd') * 100) / 100,
    // Dollars by step, the dearest first.
    steps: Object.fromEntries(
      [...Map.groupBy(lines, (c) => c.step)]
        .map(([step, list]) => [step, Math.round(list.reduce((n, c) => n + (c.usd || 0), 0) * 100) / 100])
        .toSorted((a, b) => b[1] - a[1]),
    ),
  }
  const lost = Map.groupBy(
    lines.filter((c) => c.error),
    (c) => c.step,
  )
  const failed = [...lost].map(
    ([step, list]) => `${step} ${list.length} (${String(list.at(-1).error).slice(0, 60)})`,
  )
  return {
    calls,
    missing: failed.length
      ? [
          `the answer to ${lines.filter((c) => c.error).length} of ${calls.count} questions: ${failed.join(', ')}`,
        ]
      : [],
  }
}

/** The report in one line. */
export const summary = ({ edition, made: m, missing, calls: c }) =>
  `Edition ${edition}: ${m.stories} stories, ${m.new} new, ${m.headlines} headlines, ${m.deepened} deepened, ${m.pictures} pictures, ` +
  `${m.charts} charts, ${m.events} events. ${c.count} questions, ${Math.round(c.in / 1000)}k tokens in, ${Math.round(c.out / 1000)}k out, $${c.usd}. ` +
  `Missing: ${missing.join('; ') || 'nothing'}.`
