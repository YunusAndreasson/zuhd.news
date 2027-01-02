import assert from 'node:assert/strict'
import {
  existsSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { inspect, publish, REPLACES, RESERVED, STEPS } from './publish.mjs'
import { contents } from './report.mjs'

const put = (root, tree) => {
  for (const [path, text] of Object.entries(tree)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
}
const filler = 'Enough words for a page that a reader could call a page, with a sentence or two to spare. '
const page = (title, more = '') =>
  `<!doctype html><html><head><title>x</title></head><body><h1>${title}</h1><p>${filler}${filler}</p>${more}</body></html>`
const story = (slug) => ({ slug, title: 'Oil & gas', sentences: ['One.'], sources: [{ name: 'A' }] })
const edition = {
  'index.html': page(
    '<a href="/a/one">Oil &amp; gas</a>',
    '<a href="/latest?x=1#top">All</a><script id="headlines" type="application/json">' +
      JSON.stringify([{ href: '/a/one', title: 'Oil & gas' }]) +
      '</script>',
  ),
  'latest.html': page('Latest'),
  'a/one.html': page('Oil &amp; gas'),
  'a/two.html': page('Another'),
}
const run = (name, script, more) => ({
  name,
  minutes: 1,
  needed: false,
  command: ['node', '-e', script, '--'],
  ...more,
})
/** A project whose build writes the given files to the folder it is told to. */
const project = (t, built = edition) => {
  const root = mkdtempSync(join(tmpdir(), 'edition-publish-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  put(root, {
    'src/data/edition/feed.json': JSON.stringify({ categories: { tech: [story('one'), story('two')] } }),
    'src/data/edition/learn.json': '{"kept":1}',
    'built.json': JSON.stringify(built),
    'build.cjs': `const fs = require('fs'), path = require('path'), to = process.argv.at(-1)
      for (const [f, text] of Object.entries(JSON.parse(fs.readFileSync('built.json')))) {
        fs.mkdirSync(path.dirname(path.join(to, f)), { recursive: true })
        fs.writeFileSync(path.join(to, f), text)
      }`,
    'dist/index.html': 'the last edition',
  })
  const lines = []
  const options = {
    root,
    out: join(root, 'dist'),
    steps: [],
    speed: null,
    build: run('build', '', { needed: true, command: ['node', 'build.cjs'] }),
    log: (line) => lines.push(line),
  }
  const read = (path) => readFileSync(join(root, path), 'utf8')
  const untouched = () => {
    assert.equal(read('dist/index.html'), 'the last edition')
    for (const left of ['dist.next', 'dist.next.edition', 'node_modules/.cache/edition-publish.lock'])
      assert.ok(!existsSync(join(root, left)), left + ' is cleared away')
  }
  return { root, options, lines, read, untouched }
}

test('a good run takes the place of the last edition and keeps it beside', async (t) => {
  const { options, lines, read } = project(t)
  await publish(options)
  assert.equal(read('dist/index.html'), edition['index.html'])
  assert.equal(read('dist.previous/index.html'), 'the last edition')
  assert.match(lines.at(-1), /^Published a new edition, 4 pages/)
  await publish(options)
  assert.equal(read('dist.previous/index.html'), edition['index.html'])
})

test('a failed or slow optional step is passed over, and what it broke is put back', async (t) => {
  const { options, lines, read } = project(t)
  options.steps = [
    run('learn', `require('fs').writeFileSync('src/data/edition/learn.json', '{"half'); process.exit(1)`),
    run('slow', 'setInterval(() => {}, 1000)', { minutes: 0.005 }),
  ]
  await publish(options)
  assert.equal(read('src/data/edition/learn.json'), '{"kept":1}')
  assert.match(lines.join('\n'), /learn .* failed/)
  assert.match(lines.join('\n'), /slow .* stopped/)
  assert.equal(read('dist/index.html'), edition['index.html'])
})

test('a failed pull or build keeps the last good edition', async (t) => {
  const { options, read, untouched } = project(t)
  const bad = run('pull', 'process.exit(1)', { needed: true })
  const late = `setTimeout(() => require('fs').writeFileSync('src/data/edition/learn.json', '{"late":1}'), 400)`
  const others = [run('ai', late), run('edit', late, { after: ['pull'] }), run('maps', late, { spare: true })]
  await assert.rejects(publish({ ...options, steps: [bad, ...others] }), /pull failed/)
  await new Promise((done) => setTimeout(done, 600))
  assert.equal(read('src/data/edition/learn.json'), '{"kept":1}', 'nothing is at work any more')
  untouched()
  await assert.rejects(publish({ ...options, build: { ...bad, name: 'build' } }), /build failed/)
  untouched()
})

test('a broken result keeps the last good edition', async (t) => {
  const { 'a/two.html': _, ...missing } = edition
  const { options, lines, untouched } = project(t, missing)
  await assert.rejects(publish(options), /the check found 1 fault/)
  assert.match(lines.join('\n'), /no page for the story two/)
  untouched()
})

test('the check names a wrong lead, a dead link and an empty page', (t) => {
  const { root } = project(t)
  put(join(root, 'site'), {
    ...edition,
    'index.html': edition['index.html']
      .replace('<h1><a href="/a/one">Oil', '<h1><a href="/a/one">Coal')
      .replace('/latest?', '/gone?'),
    'latest.html': page('Latest').replace(filler + filler, ''),
  })
  const faults = inspect(join(root, 'site')).join('\n')
  assert.match(faults, /leads with "Coal & gas"/)
  assert.match(faults, /links to \/gone,/)
  assert.match(faults, /latest\.html is an empty/)
})

test('laid over the present site, every protected path stays as it was', async (t) => {
  const { root, options, read, untouched } = project(t)
  const present = {
    'index.html': 'the map',
    'a/one.html': 'old story',
    'a/old.html': 'older story',
    'api/feed.json': '{"app":1}',
    'audio/briefing.mp3': 'sound',
    '.well-known/assetlinks.json': '[]',
    'feed.xml': '<feed></feed>',
    _headers: '/*',
  }
  const out = join(root, 'site')
  const over = join(root, 'present')
  put(over, present)
  await publish({ ...options, out, over })
  for (const [path, text] of Object.entries(present))
    assert.equal(
      read('site/' + path),
      path === 'index.html' || path === 'a/one.html' ? edition[path] : text,
      path,
    )
  assert.equal(read('site/globe.html'), 'the map')

  // The last good edition goes over a newer build without another one being made.
  put(over, { 'api/feed.json': '{"app":2}' })
  const reuse = { ...options, out, over, reuse: true }
  await publish({ ...reuse, build: run('build', 'process.exit(1)', { needed: true }) })
  assert.equal(read('site/api/feed.json'), '{"app":2}')
  assert.equal(read('site/index.html'), edition['index.html'])

  rmSync(out + '.edition', { recursive: true })
  for (const path of ['api/new.json', 'audio/briefing.mp3', '_headers']) {
    put(root, { 'built.json': JSON.stringify({ ...edition, [path]: '{}' }) })
    await assert.rejects(publish({ ...options, out, over }), /protected paths: /, path)
  }
  put(root, { 'built.json': JSON.stringify(edition), 'functions/s/[slug].js': "fetch('/index.html')" })
  await assert.rejects(publish({ ...options, out, over }), /shared links would break/)
  assert.equal(read('site/api/feed.json'), '{"app":2}')
  untouched()
})

test('an edition over a speed budget is not published, and one that cannot be measured is', async (t) => {
  const { options, lines, read, untouched } = project(t)
  const exits = (code) =>
    run('speed', `console.log('Front LCP  2400 ms  under 2000  OVER'); process.exit(${code})`)
  await assert.rejects(publish({ ...options, speed: exits(1) }), /too slow/)
  assert.match(lines.join('\n'), /2400 ms/)
  untouched()
  await publish({ ...options, speed: exits(2) })
  assert.match(lines.join('\n'), /could not be measured/)
  assert.equal(read('dist/index.html'), edition['index.html'])
})

test('when a step, the build, the check or the speed fails, the last good edition goes over the new site', async (t) => {
  const { root, options, lines, read } = project(t)
  const out = join(root, 'site')
  const over = join(root, 'present')
  const present = (n) =>
    put(over, {
      'index.html': 'the map',
      'feed.xml': '<feed></feed>',
      _headers: '/*',
      'api/feed.json': `{"app":${n}}`,
    })
  const both = { ...options, out, over }
  const bad = (name) => run(name, 'process.exit(1)', { needed: true })
  present(0)
  await assert.rejects(
    publish({ ...both, build: bad('build') }),
    /build failed/,
    'nothing to fall back to yet',
  )
  assert.ok(!existsSync(out))
  await publish(both)
  const { 'a/two.html': _, ...missing } = edition
  const failures = [
    [{ steps: [bad('pull')] }, /pull failed/],
    [{ build: bad('build') }, /build failed/],
    [{ speed: run('speed', 'process.exit(1)') }, /too slow/],
    [{}, /the check found/],
  ]
  for (const [i, [change, why]] of failures.entries()) {
    present(i + 1)
    put(root, { 'built.json': JSON.stringify(i === 3 ? missing : { ...edition, 'new.html': page('New') }) })
    await publish({ ...both, ...change })
    assert.match(lines.at(-1), /^WARNING/)
    assert.match(lines.at(-1), why)
    assert.equal(read('site/api/feed.json'), `{"app":${i + 1}}`)
    assert.equal(read('site/index.html'), edition['index.html'])
    assert.ok(!existsSync(join(out, 'new.html')) && existsSync(join(out, 'a/two.html')))
  }
  put(root, { 'built.json': JSON.stringify({ ...edition, 'new.html': page('New') }) })
  await publish(both)
  assert.ok(existsSync(join(out, 'new.html')), 'the next good run is published')
})

test('two runs do not overlap, and a dead run does not block the next', async (t) => {
  const { root, options, read } = project(t)
  const held = 'node_modules/.cache/edition-publish.lock'
  put(root, { [held]: String(process.pid) })
  await assert.rejects(publish(options), /another run is at work/)
  assert.equal(read('dist/index.html'), 'the last edition')
  assert.equal(read(held), String(process.pid))
  put(root, { [held]: '999999999' })
  await publish(options)
  assert.equal(read('dist/index.html'), edition['index.html'])
})

test('--dry changes nothing', async (t) => {
  const { options, lines, untouched } = project(t)
  await publish({ ...options, steps: undefined, dry: true })
  assert.match(lines.join('\n'), /pull +needed, 5 min, at once[^]*event .*after edit, depth/)
  untouched()
})

/** A step that notes when it began and ended, and after a time. */
const noted = (name, ms, more) =>
  run(
    name,
    `const fs = require('fs'), note = (what) => fs.appendFileSync('noted', '${name} ' + what + '\\n')
     note('began'); fs.appendFileSync('until', '${name} ' + (process.env.EDITION_UNTIL - Date.now()) + '\\n')
     setTimeout(() => note('ended'), ${ms})`,
    more,
  )
test('a step begins when those it needs are done, and waits for no other', async (t) => {
  const { options, read } = project(t)
  options.steps = [
    noted('pull', 10, { needed: true }),
    noted('slow', 900, { after: ['pull'] }),
    noted('edit', 10, { after: ['pull'] }),
    run('fails', 'process.exit(1)', { after: ['edit'] }),
    noted('event', 10, { after: ['edit', 'fails'] }),
    noted('maps', 60_000, { after: ['edit'], spare: true }),
    noted('cited', 10, { last: true }),
  ]
  await publish(options)
  const order = read('noted').trim().split('\n')
  const at = (what) => order.indexOf(what)
  assert.ok(at('pull ended') < at('slow began') && at('pull ended') < at('edit began'))
  assert.ok(at('edit ended') < at('event began') && at('event ended') < at('slow ended'), order.join())
  assert.equal(at('cited ended'), order.length - 1)
  assert.ok(at('maps began') > 0 && at('maps ended') < 0, 'what is spare is dropped')
})

test('--minutes ends the steps in time for the rest, and keeps time for the proof-reader', async (t) => {
  const { root, options, lines, read } = project(t)
  const quick = { build: 1, check: 1, speed: 1, overlay: 1 }
  put(root, { 'node_modules/.cache/edition-times.json': JSON.stringify(quick) })
  // 60 s, of which 15 and 3 are for the end.
  options.minutes = 1
  options.steps = [
    noted('pull', 10, { needed: true }),
    noted('depth', 10, { after: ['pull'], usual: 30 }),
    noted('learn', 10, { after: ['pull'] }),
    noted('proof', 10, { after: ['depth'], usual: 10 }),
    noted('cited', 10, { last: true }),
  ]
  await publish(options)
  const until = Object.fromEntries(
    read('until')
      .trim()
      .split('\n')
      .map((l) => [l.split(' ')[0], Number(l.split(' ')[1])]),
  )
  assert.ok(until.learn > 30_000 && until.learn < 42_000, `learn ${until.learn}`)
  assert.ok(until.depth < until.learn - 8000, `depth ${until.depth}`)
  // With hardly any time the steps are left out, and there is still an edition.
  lines.length = 0
  await publish({ ...options, minutes: 0.4 })
  assert.match(lines.join('\n'), /learn .*not begun/)
  assert.match(lines.at(-1), /^Published a new edition/)
  const report = JSON.parse(read('node_modules/.cache/edition-report.json'))
  assert.equal(report.outcome, 'new')
  assert.ok(report.missing.some((m) => /^learn: not begun/.test(m)))
})

test('a build that takes too long is ended in time for the last good edition', async (t) => {
  const { root, options, lines, read } = project(t)
  const out = join(root, 'site')
  const over = join(root, 'present')
  put(over, { 'index.html': 'the map', _headers: '/*', 'feed.xml': '<feed></feed>', 'api/feed.json': '{}' })
  await publish({ ...options, out, over })
  const build = run('build', 'setInterval(() => {}, 1000)', { needed: true })
  put(root, { 'node_modules/.cache/edition-times.json': '{"build":1,"check":0.1,"overlay":0.1,"speed":1}' })
  const began = Date.now()
  await publish({ ...options, out, over, build, minutes: 0.05 })
  assert.ok(Date.now() - began < 5000)
  assert.match(lines.at(-1), /^WARNING: there is no new edition: build ran out of time/)
  const report = JSON.parse(read('node_modules/.cache/edition-report.json'))
  assert.deepEqual([report.outcome, report.why], ['kept', 'build ran out of time'])
  assert.equal(report.made.stories, 2, 'it tells of the edition that is printed')
  const { build: seconds } = JSON.parse(read('node_modules/.cache/edition-times.json'))
  assert.ok(seconds > 1.5, 'and the next run leaves the build more')
})

test('the report says what an edition has, what it lacks and what it cost', async (t) => {
  const { root, options, read } = project(t)
  const call = (more) =>
    JSON.stringify({ step: 'depth', at: Date.now() + 9e6, in: 1000, out: 100, usd: 0.25, ...more }) + '\\n'
  const log = 'node_modules/.cache/edition-calls.jsonl'
  put(root, { [log]: JSON.stringify({ at: 5, in: 9, out: 9, usd: 9 }) + '\n' })
  options.steps = [
    run('pull', `console.log('Edition: 2 stories. Kept the last copy of: gdacs (HTTP 500)')`, {
      needed: true,
    }),
    run(
      'depth',
      `require('fs').appendFileSync(process.env.EDITION_CALLS_LOG, '${call({})}${call({ error: 'claude timed out after 240s' })}')`,
      { after: ['pull'] },
    ),
    run('chart', 'process.exit(1)', { after: ['pull'] }),
  ]
  await publish(options)
  const report = JSON.parse(read('node_modules/.cache/edition-report.json'))
  assert.equal(report.outcome, 'new')
  assert.equal(report.why, null)
  assert.deepEqual(report.steps.map((s) => [s.name, s.ok]).sort(), [
    ['build', true],
    ['chart', false],
    ['depth', true],
    ['pull', true],
  ])
  assert.deepEqual(report.calls, { count: 2, in: 2000, out: 200, usd: 0.5, steps: { depth: 0.5 } })
  const missing = report.missing.join('\n')
  for (const what of [
    /2 of 2 stories have no headline/,
    /2 of the top 2 have no picture/,
    /no question of the day/,
    /chart: failed/,
    /new data for gdacs \(HTTP 500\)/,
    /answer to 1 of 2 questions: depth 1 \(claude timed out/,
  ])
    assert.match(missing, what)
  await assert.rejects(publish({ ...options, build: run('build', 'process.exit(1)', { needed: true }) }))
  const failed = JSON.parse(read('node_modules/.cache/edition-report.json'))
  assert.deepEqual([failed.outcome, failed.why], ['failed', 'build failed'])
})

test('what an edition has is counted as it is printed', (t) => {
  const { root } = project(t)
  const data = (name, value) => put(root, { [`src/data/edition/${name}.json`]: JSON.stringify(value) })
  const generated = '2027-01-02T05:00:00Z'
  const list = ['one', 'two', 'three'].map(story)
  data('feed', { generated, categories: { tech: list, sport: [story('four')], science: [{ slug: 'five' }] } })
  data('edit', {
    edition: generated,
    rank: ['two', 'one'],
    headlines: { one: 'A', two: 'B', three: 'C' },
    moved: { one: 'economy' },
  })
  data('depth', { one: { more: [{}] }, two: { more: [], before: [{}] } })
  data('learn', {
    one: { photo: { file: 'a.webp', fit: 'subject' } },
    two: { photo: { file: 'b.webp', fit: 'none' } },
    three: { photo: { file: 'gone.webp' } },
  })
  put(root, { 'public/photo/a.webp': 'x', 'public/photo/b.webp': 'x' })
  data('charts', { one: { form: 'bars' }, two: { form: null }, front: [], lead: null })
  data('events', { events: [{ name: 'War' }] })
  data('question', { question: 'Why?', edition: generated, written: '2027-01-01T18:00:00Z' })
  const { made, missing, front } = contents(root, new Set(['one']))
  assert.deepEqual(front, {
    lead: 'two',
    desks: {
      politics: { front: 0, of: 0 },
      economy: { front: 1, of: 1 },
      tech: { front: 1, of: 2 },
      science: { front: 0, of: 0 },
    },
  })
  assert.deepEqual(made, {
    stories: 3,
    new: 2,
    headlines: 3,
    deepened: 2,
    pictures: 1,
    charts: 1,
    events: 1,
  })
  assert.deepEqual(missing, [
    '2 of the top 3 have no picture',
    '1 of 2 new stories have nothing behind them',
    '1 of 2 new stories were not looked at for a chart',
    'no question of the day: that of 2027-01-01 stands',
  ])
})

test('the overlay takes no room, and changes neither the build nor the edition', async (t) => {
  const { root, options, read } = project(t)
  const out = join(root, 'site')
  const over = join(root, 'present')
  const present = {
    'index.html': 'the map',
    _headers: '/*',
    'feed.xml': '<feed></feed>',
    'api/feed.json': '{}',
  }
  put(over, { ...present, 'a/one.html': 'old story' })
  await publish({ ...options, out, over })
  const same = (a, b) => statSync(join(root, a)).ino === statSync(join(root, b)).ino
  assert.ok(same('site/api/feed.json', 'present/api/feed.json'))
  assert.ok(same('site/a/one.html', 'site.edition/a/one.html'))
  for (const path of ['index.html', 'a/one.html'])
    assert.equal(read('present/' + path), { ...present, 'a/one.html': 'old story' }[path], path)
  // The next build clears its folder and writes anew, and what is in place does not change with it.
  rmSync(over, { recursive: true })
  put(over, { ...present, 'api/feed.json': '{"app":2}' })
  assert.equal(read('site/api/feed.json'), '{}')
  await publish({ ...options, out, over, reuse: true })
  assert.equal(read('site/api/feed.json'), '{"app":2}')
  assert.ok(!existsSync(join(root, 'site.previous')))
})

/** What the steps read and write, by their own words: json('edit'), at('edit'), save('edit'. */
const scripts = new URL('./', import.meta.url)
const uses = (name) => {
  const text = readFileSync(new URL(name + '.mjs', scripts), 'utf8')
  const all = (pattern) => new Set([...text.matchAll(pattern)].map((m) => m[1]))
  return {
    reads: all(/\bjson\((?:at\()?'(?:src\/data\/edition\/)?([\w-]+)(?:\.json)?'/g),
    writes: new Set([
      ...all(/\bsave\('([\w-]+)'/g),
      ...all(/renameSync\([^\n]*, at\('([\w-]+)'\)\)/g),
      ...(name === 'learn' ? ['learn'] : []),
      // Mended sentence by sentence, in the files as they are then.
      ...(name === 'proof' ? ['edit', 'depth', 'events', 'since'] : []),
    ]),
  }
}
test('no step reads what another may be writing at that moment, but for the order of the stories', () => {
  const names = STEPS.map((s) => s.name)
  const before = (name) => {
    const s = STEPS.find((t) => t.name === name)
    const first = s.last ? names.filter((n) => n !== name) : s.after
    return new Set([...first, ...first.flatMap((n) => [...before(n)])])
  }
  for (const s of STEPS)
    for (const n of s.after ?? []) assert.ok(names.includes(n), `${s.name} waits for ${n}`)
  // These want only an order, a rank or a list of what is left to do, and a file is always whole.
  const may = {
    pages: ['depth', 'charts'],
    edit: ['depth'],
    depth: ['edit'],
    chart: ['edit'],
    learn: ['edit'],
  }
  const steps = names.filter((n) => existsSync(new URL(n + '.mjs', scripts)) && n !== 'pull')
  const writers = steps.map((n) => [n, uses(n).writes])
  assert.ok(writers.filter(([, w]) => w.size).length > 9, 'the writing is still recognised')
  const faults = []
  for (const reader of steps)
    for (const file of uses(reader).reads)
      for (const [writer, writes] of writers)
        if (
          writer !== reader &&
          writes.has(file) &&
          !before(reader).has(writer) &&
          !before(writer).has(reader) &&
          !may[reader]?.includes(file)
        )
          faults.push(`${reader} reads ${file} while ${writer} may write it`)
  assert.deepEqual(faults, [])
})

test('no page of the edition has the address of a page of the present site that must stay', () => {
  const site = new URL('../../', scripts)
  const ours = globSync('**/*.{astro,ts}', { cwd: new URL('../src/pages', scripts) })
    .map((f) => f.replace(/\.ts$|\.astro$/, (end) => (end === '.ts' ? '' : '.html')))
    .flatMap((f) =>
      f === '[desk].html' ? ['politics', 'economy', 'science', 'tech'].map((d) => d + '.html') : [f],
    )
  const theirs = new Set(readdirSync(new URL('public', site)))
  for (const f of [
    'scripts/build.js',
    ...readdirSync(new URL('scripts/build', site)).map((n) => 'scripts/build/' + n),
  ])
    for (const [, name] of readFileSync(new URL(f, site), 'utf8').matchAll(
      /['"`/]([\w-]+\.(?:html|xml|txt|json))['"`]/g,
    ))
      theirs.add(name)
  assert.ok(theirs.has('explore.html') && theirs.has('subjects.html') && theirs.has('sitemap.xml'))
  const may = (f) => REPLACES.some((r) => r.test(f))
  assert.deepEqual(
    ours.filter((f) => RESERVED.test(f) || (theirs.has(f) && !may(f))),
    [],
  )
  for (const path of ['explore.html', 'subjects.html', 't/oil.html', 'day/2027-01-01.html', 'sitemap.xml'])
    assert.ok(RESERVED.test(path) && !may(path), path)
})
