// Fill the picture library between editions, when nobody is waiting.
//
//   node scripts/stock.mjs [--minutes 12] [--archive ../content/articles]
//
// Run it when an edition is out. It asks no model anything. It works out who and what is likely to be in the news
// next: those who act in stories already out that have only a poor picture, the names our reports of the last
// two weeks return to, and what is due in the next days. Commons is asked for the newest shelves of the people, and
// Wikipedia for the picture of every name, fifty to a question, and then for those inside the articles on the
// likeliest. Together they answer about ten questions a minute, so there is one line for both, the most useful
// first. The next edition finds all that at home, and gives a story already out the better picture.
//
// It can be stopped at any time: what was found is saved as it goes. It stops by itself when its minutes are
// over or a new edition begins.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ARCHIVE, read } from './archive.mjs'
import { asked, filed, inside, PACE, pictures, shelf, shelvesOf, stopAt, survey, YEARS } from './commons.mjs'
import { opened, store, trim } from './library.mjs'
import { COUNTRIES } from './order.mjs'

const BEGAN = Date.now()
const flag = process.argv.indexOf('--minutes')
const END = BEGAN + (flag > 0 ? Number(process.argv[flag + 1]) || 12 : 12) * 60_000
stopAt(END)
// Nobody waits here, so Wikipedia is not hurried either.
PACE['en.wikipedia.org'].pause = PACE['commons.wikimedia.org'].pause
const LOCK = fileURLToPath(new URL('../node_modules/.cache/edition-publish.lock', import.meta.url))
/** Time is up, or an edition has begun since and needs Commons for itself. */
const over = () => Date.now() > END || (existsSync(LOCK) && statSync(LOCK).mtimeMs > BEGAN)

const json = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return {}
  }
}
const at = (name) => fileURLToPath(new URL(`../src/data/edition/${name}.json`, import.meta.url))
const learn = json(at('learn'))
const rank = json(at('edit')).rank ?? []
const now = Date.parse(json(at('feed')).generated) || BEGAN
const DAY = 864e5

/** How much each name is worth a question. The newsroom's own names for what a report is about are Wikipedia's. */
const weight = new Map()
const weigh = (name, n) => name && weight.set(name, (weight.get(name) ?? 0) + n)
let reports = []
try {
  reports = read(ARCHIVE).filter((r) => now - Date.parse(r.date) < 14 * DAY)
} catch (error) {
  console.error('  archive:', error.message)
}
for (const r of reports)
  for (const name of r.names) weigh(name, Math.exp(-(now - Date.parse(r.date)) / (5 * DAY)))
// What our reports said is due in the next two days is likely to be a story then.
const names = new Map(reports.map((r) => [r.slug, r.names]))
const promises = Object.values(json(join(ARCHIVE, '..', '.promises.json')))
  .flat()
  .filter((p) => p?.precision === 'day' && !p.answered && p.weight > 1)
for (const p of promises) {
  const days = (Date.parse(p.due) - now) / DAY
  if (days > -1.5 && days < 2) for (const name of names.get(p.slug) ?? []) weigh(name, 1.5)
}

// First those who act in the stories that are out with a picture that is old or only near them, by rank.
const poor = (l) => l.photo?.fit !== 'subject' || !l.photo.day || Number(l.photo.taken) < YEARS.at(-1)
const out = Object.keys(learn)
  .filter((slug) => learn[slug].search && poor(learn[slug]))
  .sort((a, b) => ((rank.indexOf(a) + 99) % 100) - ((rank.indexOf(b) + 99) % 100))
const acting = out.flatMap((slug) => (learn[slug].search.people ?? []).slice(0, 2))
const events = out.flatMap((slug) => (learn[slug].search.events ?? []).slice(0, 2))
// Then the names that return. A whole country brings anything at all.
const likely = [...weight]
  .sort((a, b) => b[1] - a[1])
  .map(([name]) => name)
  .filter((name) => !COUNTRIES.has(name))

let done = 0
let found = 0
/** One shelf for each name: the narrowest with a few pictures on it. Who has none of this year is passed over. */
const shelves = async (names, narrow) => {
  for (let i = 0; i < names.length && !over(); i += 20) {
    const group = names.slice(i, i + 20)
    await survey(group.flatMap(narrow))
    for (const name of group) {
      if (over()) return
      const all = narrow(name)
      // It may have been opened today.
      if (all.some((n) => n !== name && opened(n)?.length > 2)) continue
      const best = all.find((n) => filed(n) > 2 && !opened(n))
      if (!best) continue
      found += (await shelf(best, false)).length
      done++
    }
  }
}
const failed = (error) => console.error('  stock:', error.message)
await shelves([...new Set(acting)], shelvesOf).catch(failed)
await shelves([...new Set(events)], (name) => [name]).catch(failed)
for (let i = 0; i < likely.length && !over(); i += 50)
  await pictures(likely.slice(i, i + 50).filter((name) => !opened(`article ${name}`)))
// Of a name that is no person's, only a shelf of this month or year is worth a question.
await shelves(likely.slice(0, 80), (name) => shelvesOf(name).slice(0, -1)).catch(failed)
for (const title of [
  ...out.flatMap((slug) => (learn[slug].look ?? []).slice(0, 2)),
  ...likely.slice(0, 250),
]) {
  if (over()) break
  if (!opened(`inside ${title}`)) found += (await inside(title)).length
}
const { pictures: lines, files } = store()
const { mb, gone } = trim()
console.log(
  `Stocked: ${done} shelves opened in ${Math.round((Date.now() - BEGAN) / 1000)}s, ${found} pictures seen, ${likely.length} names of two weeks. Asked: ${Object.entries(
    asked(),
  )
    .map(([host, n]) => `${host} ${n}`)
    .join(
      ', ',
    )}. The library holds ${lines}, ${files} as files, ${mb} MB${gone ? `, ${gone} files dropped` : ''}.`,
)
// A question still under way must not hold anything back.
process.exit(0)
