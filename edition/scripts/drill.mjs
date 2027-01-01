// The worst day, rehearsed: what the site looks like when what it relies on is missing.
//
//   npm run drill -- --shots <folder>
//
// Works on copies in a temporary folder, so nothing here changes. Three drills run at the same time:
//   bare        nothing a model or the picture step makes: only what the newsroom published
//   other lead  a different story leads, and its picture is gone
//   nowhere     the lead has nothing to show at all: no picture, chart, series or place. Nine things changed, and it is corrected
// Each is built, then read at two widths. Exits 1 and lists the faults.
import { spawn } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'
import { CHROME, serve } from './perf.mjs'
import { inspect } from './publish.mjs'

const { values } = parseArgs({ options: { shots: { type: 'string' }, keep: { type: 'string' } } })
const repo = fileURLToPath(new URL('../../', import.meta.url))
// With --keep <folder> the copies and their builds stay there, in a new folder of their own.
const temp = mkdtempSync(join(values.keep ?? tmpdir(), 'edition-drill-'))
const MADE = [
  'edit',
  'depth',
  'events',
  'charts',
  'question',
  'since',
  'record',
  'mended',
  'cited',
  'corrections',
  'learn',
  'ahead',
]

const run = (command, args, cwd) =>
  new Promise((done, fail) => {
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    let text = ''
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => (text += d))
    child.on('error', fail)
    child.on('close', (code) =>
      code ? fail(Error(`${command} failed\n` + text.trim().split('\n').slice(-25).join('\n'))) : done(),
    )
  })

const data = (root, name) => join(root, 'src/data/edition', name + '.json')
const load = (root, name) => JSON.parse(readFileSync(data(root, name), 'utf8'))
const save = (root, name, value) => writeFileSync(data(root, name), JSON.stringify(value))

const WRONG = 'An earlier version of this story gave the wrong figure.'

const drills = {
  bare(root) {
    for (const name of MADE) save(root, name, {})
    rmSync(join(root, 'public/photo'), { recursive: true, force: true })
  },
  'other lead'(root) {
    const feed = load(root, 'feed')
    const edit = load(root, 'edit')
    const learn = load(root, 'learn')
    const slugs = Object.values(feed.categories)
      .flat()
      .map((s) => s.slug)
    const rank = (edit.rank ?? []).filter((slug) => slugs.includes(slug))
    const was = feed.lead ?? rank[0]
    // The next story that had a picture to lose.
    const lead = [...rank, ...slugs].find((slug) => slug !== was && learn[slug]?.photo)
    if (!lead) throw Error('no other story has a picture')
    const at = rank.indexOf(lead)
    edit.rank = at < 0 ? [lead, ...rank] : [...rank.slice(at), ...rank.slice(0, at)]
    feed.lead = lead
    rmSync(join(root, 'public/photo', learn[lead].photo.file), { force: true })
    learn[lead].photo = null
    for (const [name, value] of Object.entries({ feed, edit, learn })) save(root, name, value)
  },
  nowhere(root) {
    const feed = load(root, 'feed')
    const edit = load(root, 'edit')
    const learn = load(root, 'learn')
    const charts = load(root, 'charts')
    const stories = Object.values(feed.categories).flat()
    const lead = stories.find((s) => s.slug === first(feed, edit)) ?? stories[0]
    feed.lead = lead.slug
    for (const key of ['lat', 'lng', 'chart', 'location', 'entities']) delete lead[key]
    if (learn[lead.slug]) learn[lead.slug].photo = null
    delete charts[lead.slug]
    delete charts.lead
    if (charts.front) charts.front = charts.front.filter((slug) => slug !== lead.slug)
    // Nine changes, of nine stories and under nine names, made from those there are.
    const real = edit.edition === feed.generated ? (edit.changes ?? []) : []
    const like = real[0] ?? {
      was: 'Officials said on Monday that no decision had been made.',
      now: 'The decision was made on Thursday.',
      from: { slug: lead.slug, title: lead.title, date: lead.date },
    }
    const others = stories.filter((s) => !real.some((c) => c.slug === s.slug))
    edit.changes = [
      ...real,
      ...others.map((s, i) => ({ ...like, slug: s.slug, about: `Matter number ${i + 1}` })),
    ].slice(0, 9)
    if (!real.length) Object.assign(edit, { edition: feed.generated, rank: stories.map((s) => s.slug) })
    // The lead was wrong and says so, which no story may ever have had to do when this runs.
    lead.corrections = [{ date: lead.date, note: WRONG }]
    for (const [name, value] of Object.entries({ feed, edit, learn, charts })) save(root, name, value)
  },
}

/** Who leads: the same rule as src/lib/edition.ts, where the desk has ranked this feed. */
const first = (feed, edit) => feed.lead ?? (edit.edition === feed.generated ? edit.rank?.[0] : undefined)

/** Runs in the page: where each column of the opening ends, by where it stands and not by how it is built. */
const columns = () => {
  const front = document.querySelector('.front')
  const wide = front.clientWidth * 0.6
  const ends = new Map()
  for (const el of front.querySelectorAll('*')) {
    // Only what is seen counts: text, and what is drawn or pressed.
    const drawn = el.matches('img, svg, input, button, audio')
    if (
      !el.checkVisibility() ||
      (!drawn && ![...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()))
    )
      continue
    // The column is the outermost box that is not as wide as the opening itself.
    let box = el
    let band = false
    for (let up = el; up !== front; up = up.parentElement) {
      const narrow = up.getBoundingClientRect().width < wide
      if (narrow) box = up
      if (up.parentElement === front) band = !narrow
    }
    // A band across the whole opening, such as the measures beneath it, is no column.
    if (band) continue
    const left = Math.round(box.getBoundingClientRect().left)
    const key = [...ends.keys()].find((x) => Math.abs(x - left) < 40) ?? left
    ends.set(key, Math.max(ends.get(key) ?? 0, Math.round(el.getBoundingClientRect().bottom + scrollY)))
  }
  return [...ends].sort(([a], [b]) => a - b).map(([, bottom]) => bottom)
}

/** Runs in the page: the subjects listed as changed, as often as each is seen. */
const turned = () =>
  [...document.querySelectorAll('main li:has(> .was)')]
    .filter((el) => el.checkVisibility())
    .map((el) => el.querySelector('h3').innerText.trim())

/** Runs in the page: everything a reader would call broken. */
const look = async () => {
  const faults = []
  const seen = (el) => el.checkVisibility() && el.getBoundingClientRect().height > 0
  const name = (el) =>
    el.tagName.toLowerCase() +
    (el.id ? '#' + el.id : '') +
    [...el.classList]
      .filter((c) => !c.startsWith('astro-'))
      .map((c) => '.' + c)
      .join('')
  const all = (selector) => [...document.querySelectorAll(selector)]
  const images = all('img')
  for (const i of images) i.loading = 'eager'
  const good = await Promise.allSettled(images.map((i) => i.decode()))
  images.forEach((img, i) => {
    if (good[i].status === 'rejected' && seen(img)) faults.push('picture does not load: ' + img.src)
  })
  const heads = all('h1').filter(seen)
  if (heads.length !== 1) faults.push(`${heads.length} visible h1`)
  const over = document.documentElement.scrollWidth - innerWidth
  if (over > 0) faults.push(`${over}px too wide`)
  const media = 'img, svg, canvas, .drawn, input, select, button, audio'
  for (const el of all('main :is(figure, picture, .plate, .map, .tile, .photo)'))
    if (seen(el) && !el.matches(media) && !el.innerText.trim() && ![...el.querySelectorAll(media)].some(seen))
      faults.push('empty frame: ' + name(el))
  for (const el of all('main :is(section, aside, article, ul, ol, dl)')) {
    if (!seen(el)) continue
    const title = el.querySelector('h1, h2, h3')
    const text = el.innerText.trim()
    const filled = [...el.querySelectorAll(media)].some((m) => seen(m) && !title?.contains(m))
    if (!filled && text.length <= (title?.innerText.trim().length ?? 0))
      faults.push(`nothing in ${name(el)}${text && ` under "${text.slice(0, 60)}"`}`)
  }
  const odd = document.body.innerText.match(/.{0,30}(\b(NaN|undefined|null)\b|\[object).{0,20}/)
  if (odd) faults.push(`"${odd[0]}" in the text`)
  return faults
}

const drill = async (title, change, browser) => {
  const began = Date.now()
  const faults = []
  const base = join(temp, title.replace(' ', '-'))
  const root = join(base, 'edition')
  mkdirSync(base, { recursive: true })
  cpSync(join(temp, 'copy'), base, { recursive: true, verbatimSymlinks: true })
  change(root)
  await run('node_modules/.bin/astro', ['build'], root)
  const built = Date.now()
  const dist = join(root, 'dist')
  faults.push(...inspect(dist, load(root, 'feed')))
  const site = await serve(dist)
  try {
    const [lead] = JSON.parse(
      readFileSync(join(dist, 'index.html'), 'utf8').match(/<script id="headlines"[^>]*>(.*?)<\/script>/s)[1],
    )
    const paths = {
      front: '/',
      story: lead.href,
      desk: '/politics',
      latest: '/latest',
      markets: '/markets',
      data: '/data',
      corrections: '/corrections',
    }
    await Promise.all(
      [390, 1440].map(async (width) => {
        const page = await browser.newPage({
          baseURL: site.url,
          viewport: { width, height: 900 },
          reducedMotion: 'reduce',
        })
        let where = ''
        page.on('pageerror', (e) => faults.push(`${where} script error: ${e.message}`))
        page.on('response', (r) => {
          if (r.status() >= 400) faults.push(`${where} ${r.status()} for ${new URL(r.url()).pathname}`)
        })
        for (const [name, path] of Object.entries(paths)) {
          where = `${path} at ${width}:`
          await page.goto(path, { waitUntil: 'load' })
          // Sections off the screen are only laid out when asked for.
          await page.addStyleTag({ content: 'main > * { content-visibility: visible !important }' })
          faults.push(...(await page.evaluate(look)).map((f) => `${where} ${f}`))
          if (title === 'nowhere' && ['story', 'corrections'].includes(name))
            if (!(await page.locator('main').innerText()).includes(WRONG))
              faults.push(`${where} the correction does not show`)
          if (path === '/') {
            const links = await page.evaluate(() =>
              [...document.querySelectorAll('a[href^="/"]')].map((a) => ({
                path: a.pathname,
                seen: a.checkVisibility() && !!a.closest('main'),
              })),
            )
            const stories = new Set(
              links.filter((l) => l.seen && l.path.startsWith('/a/')).map((l) => l.path),
            )
            if (stories.size < 12) faults.push(`${where} only ${stories.size} story links`)
            if (width === 1440) {
              const ends = await page.evaluate(columns)
              console.log(`${title}: the opening's columns end at ${ends.join(', ')}`)
              if (Math.max(...ends) - Math.min(...ends) > 200)
                faults.push(`${where} the columns end at ${ends.join(', ')}`)
              const changed = await page.evaluate(turned)
              if (title === 'nowhere' && new Set(changed).size !== 3)
                faults.push(`${where} ${new Set(changed).size} of nine changes show, not 3`)
              const twice = changed.filter((c, i) => changed.indexOf(c) < i)
              if (twice.length) faults.push(`${where} shown twice as changed: ${twice.join(', ')}`)
            }
            if (width === 390)
              for (const link of new Set(links.map((l) => l.path))) {
                const res = await fetch(site.url + link)
                if (res.status !== 200) faults.push(`/ links to ${link}, which answers ${res.status}`)
              }
          }
          if (values.shots)
            await page.screenshot({
              fullPage: true,
              path: join(values.shots, `${title.replace(' ', '-')}-${name}-${width}.png`),
            })
        }
        await page.close()
      }),
    )
  } finally {
    site.stop()
  }
  const seconds = (from, to) => Math.round((to - from) / 1000) + ' s'
  console.log(`${title}: built in ${seconds(began, built)}, read in ${seconds(built, Date.now())}`)
  return [...new Set(faults)]
}

const began = Date.now()
let browser
try {
  // One copy for all, taken at once: others may be editing. The packages are only linked.
  const copy = join(temp, 'copy')
  mkdirSync(copy, { recursive: true })
  const skip = ['node_modules', '/edition/dist*', '.astro', '/edition/library', '.env*']
  await run(
    'rsync',
    [
      '-aR',
      ...skip.map((s) => '--exclude=' + s),
      './edition',
      './shared',
      './scripts',
      './content/privacy.md',
      copy,
    ],
    repo,
  )
  // Each has its own build cache, so that a dev server at work keeps the one it has. Only painted maps are shared.
  const packages = join(repo, 'edition/node_modules')
  const linked = join(copy, 'edition/node_modules')
  mkdirSync(join(linked, '.cache'), { recursive: true })
  mkdirSync(join(packages, '.cache/edition-maps'), { recursive: true })
  for (const name of readdirSync(packages))
    if (!['.astro', '.vite', '.cache'].includes(name)) symlinkSync(join(packages, name), join(linked, name))
  symlinkSync(join(packages, '.cache/edition-maps'), join(linked, '.cache/edition-maps'))
  browser = await chromium.launch({ executablePath: CHROME })
  const results = await Promise.all(
    Object.entries(drills).map(async ([title, change]) => [
      title,
      await drill(title, change, browser).catch((error) => [error.message]),
    ]),
  )
  for (const [title, faults] of results) {
    console.log(faults.length ? `${title}: ${faults.length} faults` : `${title}: sound`)
    for (const fault of faults) console.log('  ' + fault)
    if (faults.length) process.exitCode = 1
  }
} finally {
  await browser?.close()
  if (!values.keep) rmSync(temp, { recursive: true, force: true })
}
console.log(
  `${values.keep ? `Kept in ${temp}. ` : ''}All drills in ${Math.round((Date.now() - began) / 1000)} s.`,
)
