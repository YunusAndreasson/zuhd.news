// The earlier reports of ours that this edition leads to, so that no reference on the page is a dead end.
//
//   node scripts/cited.mjs [--archive ../content/articles]
//
// The rest of the site drops a report after two weeks. Whatever today's pages cite is copied here from the
// archive, whole and as it was printed. It runs last, when everything that cites is written. It exits 0.
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseCorrections } from '../../scripts/lib/article-chain.js'
import { parseFrontmatter } from '../../scripts/lib/frontmatter.js'
import { ARCHIVE } from './archive.mjs'

const at = (name) => fileURLToPath(new URL(`../src/data/edition/${name}.json`, import.meta.url))
const json = (name, or) => {
  try {
    return JSON.parse(readFileSync(at(name), 'utf8'))
  } catch {
    return or
  }
}
const today = new Set(
  Object.values(json('feed', { categories: {} }).categories)
    .flat()
    .map((s) => s.slug),
)
const SLUG = /"(20\d\d-\d\d-\d\d-[a-z0-9-]+)"/g
const slugs = new Set()
for (const name of [
  'edit',
  'depth',
  'events',
  'charts',
  'question',
  'since',
  'record',
  'map',
  'market-signals',
  'ahead',
])
  for (const [, slug] of JSON.stringify(json(name, {})).matchAll(SLUG)) if (!today.has(slug)) slugs.add(slug)
const kept = json('cited', {})
const value = (t = '') =>
  t
    .trim()
    .replace(/^"(.*)"$/, '$1')
    .replace(/\\"/g, '"')
const reports = {}
let lost = 0
for (const slug of slugs) {
  const path = join(ARCHIVE, slug + '.md')
  if (!existsSync(path)) {
    if (kept[slug]) reports[slug] = kept[slug]
    else lost++
    continue
  }
  const raw = readFileSync(path, 'utf8')
  const end = raw.indexOf('\n---', 4)
  const head = raw.slice(0, end)
  const line = (key) => value(head.match(new RegExp(`^${key}: (.*)$`, 'm'))?.[1])
  const sources = (head.match(/^sources:\n((?: .*\n?)*)/m)?.[1] ?? '')
    .split(/^ +- /m)
    .slice(1)
    .map((s) => ({
      name: value(s.match(/name: (.*)/)?.[1]),
      url: value(s.match(/url: (.*)/)?.[1]),
      country: value(s.match(/country: (.*)/)?.[1]) || null,
    }))
    .filter((s) => s.name)
  if (!line('title') || !line('date')) continue
  reports[slug] = {
    title: line('title'),
    date: line('date'),
    location: line('location'),
    category: line('category'),
    text: raw
      .slice(end + 4)
      .trim()
      .split(/\n\s*\n/)
      .map((p) => p.replace(/\s+/g, ' ').trim())
      .filter(Boolean),
    sources,
  }
}
// Every correction ever printed, for the page that lists them. Without the archive the last list stands.
if (existsSync(ARCHIVE)) {
  const last = json('corrections', {}).items ?? []
  const items = readdirSync(ARCHIVE)
    .filter((file) => file.endsWith('.md'))
    .flatMap((file) => {
      const raw = readFileSync(join(ARCHIVE, file), 'utf8')
      if (!/^corrections:/m.test(raw)) return []
      try {
        const { meta } = parseFrontmatter(raw)
        return parseCorrections(meta).map((c) => ({ slug: file.slice(0, -3), title: meta.title, ...c }))
      } catch (error) {
        console.error(`  ${file} cannot be read: ${error.message}`)
        return last.filter((c) => c.slug === file.slice(0, -3))
      }
    })
  writeFileSync(at('corrections') + '.tmp', JSON.stringify({ items }))
  renameSync(at('corrections') + '.tmp', at('corrections'))
  console.log(`Corrections: ${items.length} in the archive.`)
}
writeFileSync(at('cited') + '.tmp', JSON.stringify(reports))
renameSync(at('cited') + '.tmp', at('cited'))
console.log(
  `Cited: ${Object.keys(reports).length} earlier reports kept within reach, ${lost} not in the archive.`,
)
