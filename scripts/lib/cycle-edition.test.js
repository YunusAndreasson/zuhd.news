// Run: node --test scripts/lib/cycle-edition.test.js
//
// The new front page as the cycle sees it. Its own program is stood in for by
// a shell script in place of Node 26, which writes down how it was started.
// When the cycle starts it, and what is deployed after, is `npm run test:cycle`.
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { COPIES, LEAST_MINUTES, editionEnv, editionSwitch, findNode, lay, lockDrift, make, minutesLeft, readReport, restore, save, stepNotes, stock, switchOf } from './cycle-edition.js'
import { checkMachine, diskNeeded, slowest, spanSeconds } from './edition-check.js'
import { ROOT } from './paths.js'

/** @param {string} path @param {string} text */
const put = (path, text) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

/**
 * A checkout with an edition in it, and a stand-in for Node 26 that says what it was told and then does `does`.
 *
 * @param {import('node:test').TestContext} t
 */
function checkout(t, { word = 'live', does = '', own = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'cycle-edition-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const node = join(root, 'node26/bin/node')
  put(node, `#!/bin/sh\necho "$PWD|$*|$PATH" >> '${root}/started'\n${does}\n`)
  chmodSync(node, 0o755)
  const lock = JSON.stringify({ packages: { '': {}, 'node_modules/astro': { version: '7.5.5' } } })
  put(join(root, 'edition/package-lock.json'), lock)
  put(join(root, 'edition/node_modules/.package-lock.json'), lock)
  if (own) put(join(root, '.cache/site.edition/index.html'), 'the last good one')
  if (word) put(join(root, '.cycle-edition'), `${word}\n`)
  /** @type {string[]} */
  const said = []
  const env = { PATH: '/usr/bin:/bin', HOME: root, ZUHD_EDITION_NODE: node, ZUHD_RUN_STARTED: new Date(Date.now() - 800_000).toISOString() }
  const started = () => (existsSync(join(root, 'started')) ? readFileSync(join(root, 'started'), 'utf8').trim().split('\n').map((l) => l.split('|')) : [])
  const report = () => JSON.parse(said.at(-1)?.replace('Edition report: ', '') ?? 'null')
  return { root, env, said, say: (/** @type {string} */ line) => said.push(line), started, report }
}
const REPORT = 'mkdir -p node_modules/.cache; echo \'{"outcome":"new","why":null,"seconds":611.4,"steps":[{"name":"pull","seconds":0.1,"ok":true,"said":"x"}],"calls":{"count":80,"in":1,"out":2,"usd":3},"missing":[]}\' > node_modules/.cache/edition-report.json'

test('the switch is off unless its file says build or live', (t) => {
  assert.equal(switchOf(null), 'off')
  assert.equal(switchOf('off\n'), 'off')
  assert.equal(switchOf(' live \n'), 'live')
  assert.equal(switchOf('build'), 'build')
  for (const word of ['', 'on', 'LIVE', 'live build']) assert.equal(switchOf(word), 'unclear', `"${word}"`)
  const { root } = checkout(t, { word: '' })
  assert.equal(editionSwitch(root), 'off')
})

test('it is not in git, and neither is the state it leaves in the edition\'s own folders', () => {
  const ignored = readFileSync(join(ROOT, '.gitignore'), 'utf8').split('\n')
  assert.ok(ignored.includes('.cycle-edition'))
  if (!existsSync(join(ROOT, 'edition/.gitignore'))) return
  const own = readFileSync(join(ROOT, 'edition/.gitignore'), 'utf8').split('\n')
  for (const folder of ['library/', 'public/audio/', 'public/photo/', 'src/data/edition/']) assert.ok(own.includes(folder), folder)
})

test('an edition gets what is left of the hour, less its deploy', () => {
  const now = Date.parse('2027-01-01T18:13:20Z')
  const env = { ZUHD_RUN_STARTED: '2027-01-01T18:00:00Z' }
  assert.equal(minutesLeft('live', env, now), 41)
  assert.equal(minutesLeft('build', env, now), 44)
  assert.equal(minutesLeft('live', { ...env, ZUHD_UNIT_SECONDS: '5400' }, now), 71)
  assert.equal(minutesLeft('live', { ZUHD_RUN_STARTED: '2027-01-01T17:00:00Z' }, now), 0)
  assert.equal(minutesLeft('live', {}, now), 55, 'by hand, the time begins now')
})

test('Node 26 is the one it is told of, or the newest mise has, and never the cycle\'s', (t) => {
  const { root, env } = checkout(t)
  assert.equal(findNode(env), env.ZUHD_EDITION_NODE)
  const { ZUHD_EDITION_NODE: _, ...without } = env
  assert.equal(findNode(without), null)
  for (const v of ['24', '24.24.0', '26.9.1', '26.12.0', 'latest']) put(join(root, '.local/share/mise/installs/node', v, 'bin/node'), '')
  assert.equal(findNode(without), join(root, '.local/share/mise/installs/node/26.12.0/bin/node'))
  assert.equal(findNode({ ...without, ZUHD_EDITION_NODE: '/nowhere/node' }), null, 'a setting that is wrong is said to be, not passed over')
})

test('a build leaves no compiled code behind in /tmp', () => {
  const { PATH, NODE_DISABLE_COMPILE_CACHE } = editionEnv({ PATH: '/usr/bin' }, '/opt/node/bin/node')
  assert.deepEqual([PATH, NODE_DISABLE_COMPILE_CACHE], ['/opt/node/bin:/usr/bin', '1'])
})

test('packages are compared with the lock file, but for those of other machines', () => {
  const lock = { packages: { '': {}, 'node_modules/a': { version: '1.0.0' }, 'node_modules/b/node_modules/c': { version: '2.0.0' }, 'node_modules/mac': { version: '1.0.0', optional: true } } }
  assert.deepEqual(lockDrift(lock, lock), [])
  assert.deepEqual(lockDrift(lock, { packages: { 'node_modules/a': { version: '1.0.1' } } }), ['a', 'c'])
  assert.deepEqual(lockDrift(lock, null), ['a', 'c'])
})

test('the last good edition goes over the build, on its own Node and with that Node first in its PATH alone', async (t) => {
  const { root, env, say, said, started } = checkout(t)
  assert.equal(await lay({ root, env, say }), true)
  assert.deepEqual(started(), [[join(root, 'edition'), 'scripts/publish.mjs --over ../dist --out ../.cache/site --reuse', `${dirname(env.ZUHD_EDITION_NODE)}:/usr/bin:/bin`]])
  assert.equal(env.PATH, '/usr/bin:/bin')
  assert.deepEqual(said, [])
})

test('with none to lay, or one that will not go over, the build is deployed as it is', async (t) => {
  const none = checkout(t, { own: false })
  assert.equal(await lay(none), false)
  assert.deepEqual(none.started(), [])
  assert.doesNotMatch(none.said.join(), /WARNING/, 'the first cycle after the switch is not a fault')
  const fails = checkout(t, { does: 'exit 1' })
  assert.equal(await lay(fails), false)
  assert.match(fails.said.join(), /^WARNING: the last good edition could not go over the new build \(exit 1\)/)
  const gone = checkout(t)
  assert.equal(await lay({ ...gone, env: { ...gone.env, ZUHD_EDITION_NODE: '/nowhere/node' } }), false)
  assert.match(gone.said.join(), /no Node 26/)
})

test('a new edition is told how long it has, and its report is one line', async (t) => {
  const { root, env, say, said, started, report } = checkout(t, { does: REPORT })
  assert.equal(await make({ root, env, say }), true)
  assert.equal(started()[0][1], 'scripts/publish.mjs --over ../dist --out ../.cache/site --minutes 41')
  assert.ok(!said.at(-1)?.includes('\n'))
  assert.deepEqual(report(), { state: 'live', outcome: 'new', why: null, edition: null, seconds: 611, steps: [{ name: 'pull', seconds: 0, ok: true }], calls: { count: 80, in: 1, out: 2, usd: 3 }, missing: [] })
})

test('one that says nothing is judged by how it ended, and an old report is not taken for its own', async (t) => {
  const ended = checkout(t, { does: 'echo "Not published: pull failed. The last edition stands." >&2; exit 1' })
  const path = join(ended.root, 'edition/node_modules/.cache/edition-report.json')
  put(path, '{"outcome":"new"}')
  assert.ok(readReport(path, Date.now() - 5000))
  assert.equal(readReport(path, Date.now() + 5000), null)
  rmSync(path)
  assert.equal(await make(ended), false)
  assert.equal(ended.report().outcome, 'kept')
  assert.match(ended.report().why, /pull failed/)
  const kept = checkout(t, { does: 'echo "WARNING: there is no new edition: build failed."' })
  assert.equal(await make(kept), true, 'the last good one over the new build may be deployed')
  assert.equal(kept.report().outcome, 'kept')
})

test('none is begun that could not be finished, and each time it says why', async (t) => {
  const late = checkout(t, { own: false })
  late.env.ZUHD_RUN_STARTED = new Date(Date.now() - (3600 - 300 - LEAST_MINUTES * 60 + 30) * 1000).toISOString()
  assert.equal(await make(late), false)
  assert.deepEqual(late.started(), [])
  assert.deepEqual([late.report().outcome, late.report().why], ['failed', 'only 7 minutes of the cycle were left'])
  const bare = checkout(t)
  rmSync(join(bare.root, 'edition/node_modules'), { recursive: true })
  assert.equal(await make(bare), false)
  assert.match(bare.report().why, /not installed/)
  const off = checkout(t, { word: '' })
  assert.equal(await make(off), false)
  assert.deepEqual(off.started(), [])
})

test('packages a pull has changed are installed first, without touching the lock file', async (t) => {
  const c = checkout(t, { does: REPORT })
  const lock = JSON.stringify({ packages: { '': {}, 'node_modules/astro': { version: '7.6.0' } } })
  put(join(c.root, 'edition/package-lock.json'), lock)
  const npm = join(c.root, 'node26/bin/npm')
  put(npm, `#!/bin/sh\necho "$*" > '${c.root}/npm'\ncp package-lock.json node_modules/.package-lock.json\n`)
  chmodSync(npm, 0o755)
  assert.equal(await make(c), true)
  assert.equal(readFileSync(join(c.root, 'npm'), 'utf8').trim(), 'install --no-save --no-audit --no-fund')
  put(join(c.root, 'edition/package-lock.json'), lock.replace('7.6.0', '8.0.0'))
  writeFileSync(npm, '#!/bin/sh\nexit 1\n')
  assert.equal(await make(c), false)
  assert.match(c.report().why, /could not be brought up to the lock file \(astro\)/)
})

test('the picture library is filled by a unit of its own, which gets no secret', async (t) => {
  const c = checkout(t)
  const bin = join(c.root, 'bin')
  put(join(bin, 'systemd-run'), `#!/bin/sh\necho "$*" > '${c.root}/unit'\n`)
  chmodSync(join(bin, 'systemd-run'), 0o755)
  Object.assign(c.env, { PATH: `${bin}:/usr/bin:/bin`, NEWSAPI_KEY: 'hush' })
  assert.equal(await stock(c), true)
  const unit = readFileSync(join(c.root, 'unit'), 'utf8')
  assert.match(unit, /--unit=zuhd-edition-stock .*RuntimeMaxSec=900 .*node26\/bin\/node scripts\/stock\.mjs --minutes 12/)
  assert.doesNotMatch(unit, /hush/)
  writeFileSync(join(bin, 'systemd-run'), '#!/bin/sh\necho "Failed to start" >&2\nexit 1\n')
  assert.equal(await stock(c), false)
  assert.match(c.said.at(-1) ?? '', /was not filled: Failed to start/)
  const off = checkout(t, { word: '' })
  assert.equal(await stock(off), false)
  assert.deepEqual(off.said, [])
})

// ── What outlives the machine ────────────────────────────────────────

test('what the models wrote is saved, what the build has anyway is not, and an empty file never replaces a full one', (t) => {
  const { root } = checkout(t)
  const from = join(root, 'data')
  const to = join(root, 'content/edition')
  put(join(from, 'feed.json'), '{"a":1}')
  put(join(from, 'depth.json'), '{"a": 1}')
  put(join(from, 'learn.json'), '{"a":1}')
  put(join(from, 'metric/gdp.json'), '{"a":1}')
  assert.deepEqual(save({ from, to }).sort(), ['depth.json', 'learn.json'])
  assert.deepEqual(save({ from, to }), [], 'nothing to commit when nothing changed')
  writeFileSync(join(from, 'depth.json'), '{}')
  writeFileSync(join(from, 'learn.json'), '{"ha')
  assert.deepEqual(save({ from, to }), [])
  assert.equal(readFileSync(join(to, 'depth.json'), 'utf8'), '{"a":1}\n')
})

test('a lost machine gets its data back from the repository and its photographs from the library or the site', async (t) => {
  const { root } = checkout(t)
  const from = join(root, 'content/edition')
  const edition = join(root, 'edition')
  const photo = (/** @type {string} */ file) => ({ photo: { file } })
  put(join(from, 'learn.json'), JSON.stringify({ a: photo('1.webp'), b: photo('2.webp'), c: photo('3.webp'), d: photo('../x.webp'), e: {} }))
  put(join(from, 'depth.json'), '{"from":"git"}')
  put(join(edition, 'src/data/edition/depth.json'), '{"from":"here"}')
  put(join(edition, 'library/files/1.webp'), 'kept')
  /** @type {string[]} */
  const asked = []
  const get = async (/** @type {string} */ url) => {
    asked.push(url)
    return url.endsWith('2.webp') ? new Response('live', { headers: { 'content-type': 'image/webp' } }) : new Response('<html>', { headers: { 'content-type': 'text/html' } })
  }
  assert.deepEqual(await restore({ from, edition, get }), { files: ['learn.json'], photos: 2, lost: ['3.webp'] })
  assert.deepEqual(asked, ['https://zuhd.news/photo/2.webp', 'https://zuhd.news/photo/3.webp'])
  assert.equal(readFileSync(join(edition, 'src/data/edition/depth.json'), 'utf8'), '{"from":"here"}', 'what is there is left alone')
  assert.equal(readFileSync(join(edition, 'public/photo/2.webp'), 'utf8'), 'live')
})

// A dataset that pull.mjs comes to take is a copy; this is where the two lists are held together.
test('every dataset the edition copies from the build is known to be a copy', { skip: !existsSync(join(ROOT, 'edition/scripts/pull.mjs')) && 'no edition here' }, () => {
  const pull = readFileSync(join(ROOT, 'edition/scripts/pull.mjs'), 'utf8')
  const list = pull.match(/const DATASETS = \{([\s\S]*?)\n\}/)?.[1] ?? ''
  const names = [...list.matchAll(/^ {2}'?([\w-]+)'?:/gm)].map((m) => m[1])
  assert.ok(names.length > 10, 'the list was not read')
  for (const name of ['feed', 'briefing', ...names]) assert.ok(COPIES.has(name), `${name} is copied from dist/api and would be committed every day`)
})

// ── The check ────────────────────────────────────────────────────────

test('the check says what a bare machine lacks, and changes nothing', (t) => {
  const { root, env } = checkout(t, { word: 'on', own: false })
  const before = existsSync(join(root, '.cache'))
  const found = checkMachine({ root, env: { ...env, PATH: root, ZUHD_EDITION_NODE: join(root, 'none') } })
  const wrong = found.filter((f) => f.ok === false).map((f) => f.what)
  for (const what of ['Switch', 'Node 26', 'claude', 'Data', 'Picture library', 'Present site', 'Shared links']) assert.ok(wrong.includes(what), `${what} is missing and not said to be`)
  assert.equal(found.find((f) => f.what === 'Packages')?.ok, true)
  assert.equal(found.find((f) => f.what === 'Last good edition')?.ok, null)
  assert.equal(existsSync(join(root, '.cache')), before)
})

test('disk, spans and the time the last cycles took', () => {
  assert.equal(diskNeeded({ node: false, packages: false, library: false, photos: false, site: false, own: false }), 200 + 475 + 124 + 14 + 290 + 2 * 110)
  assert.equal(diskNeeded({ node: true, packages: true, library: true, photos: true, site: true, own: true }), 110)
  assert.equal(spanSeconds('1h'), 3600)
  assert.equal(spanSeconds('1h 30min'), 5400)
  assert.equal(spanSeconds('infinity'), null)
  const line = (/** @type {object} */ r) => JSON.stringify({ funnel: { published: 9 }, ...r })
  const series = [line({ totalSeconds: 2000, edition: { seconds: 1200 }, jobs: { daily: false } }), line({ totalSeconds: 1225, jobs: { daily: true } }), line({ totalSeconds: 3600, funnel: { published: 0 } }), '{"cut'].join('\n')
  assert.deepEqual(slowest(series), { daily: 1225, other: 800 })
})

test('what each step said is kept, without the lists of the files it built', () => {
  const log = '== learn\n  not printed: A photo: a woman without hijab\nLearning: 12 new stories.\n\n== maps\n10:16:57   /a/x.html\n\n== speed\nOK\n\n== replaced\nindex.html\n'
  assert.equal(stepNotes(log), '== learn\n  not printed: A photo: a woman without hijab\nLearning: 12 new stories.\n\n== speed\nOK\n\n')
  assert.ok(stepNotes(`== learn\n${'x'.repeat(9000)}`).length < 6100)
  assert.equal(stepNotes(''), '')
})
