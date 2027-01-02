// Run: node --test scripts/lib/live-check.test.js
//
// The look at the live site, and what the cycle does about what it finds. A
// small server stands in for the host: it has a folder of its own, and a
// deploy copies into it. When the cycle starts any of this is
// `npm run test:cycle`.
import assert from 'node:assert/strict'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join } from 'node:path'
import { test } from 'node:test'
import { back, keepGood } from './cycle-edition.js'
import { liveCheck } from './cycle-steps.js'
import { FOUND, LOOK_LINE, check, heading, liveReport, look, lookLine, needs, statusOf } from './live-check.js'

/** @param {string} path @param {string} text */
const put = (path, text) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

const TYPES = /** @type {Record<string, string>} */ ({ '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.webp': 'image/webp', '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' })
const SLUG = '2027-01-02-fed-raises-rates'

/** @param {string} lead @param {string} picture */
const front = (lead, picture) =>
  `<!doctype html><html><head><title>zuhd.news</title><link href="/_astro/site.css" rel="stylesheet"><link href="/_astro/serif.woff2" rel="preload"></head><body><h1><a href="/a/${SLUG}">${lead}</a></h1>` +
  `<img src="/photo/${picture}.webp" srcset="/photo/${picture}-240.webp 240w, /photo/${picture}-720.webp 720w"><script src="/theme.js"></script>` +
  `<script id="headlines" type="application/json">[{"title":"${lead}","href":"/a/${SLUG}"}]</script></body></html>`
/** @param {string} title */
const plain = (title) => `<!doctype html><html><head><title>${title}</title></head><body><h1>${title}</h1></body></html>`

/** An edition by itself, as `publish.mjs` leaves it. @param {string} dir @param {string} lead @param {string} picture */
function edition(dir, lead, picture) {
  put(join(dir, 'index.html'), front(lead, picture))
  for (const name of ['tech', 'economy']) put(join(dir, `${name}.html`), plain(name))
  put(join(dir, `a/${SLUG}.html`), plain('Fed raises rates'))
  for (const size of ['', '-240', '-720']) put(join(dir, `photo/${picture}${size}.webp`), picture)
  for (const file of ['_astro/site.css', '_astro/serif.woff2', 'theme.js']) put(join(dir, file), 'x')
}

/**
 * A checkout whose edition is out, and the host it is on.
 *
 * @param {import('node:test').TestContext} t
 */
async function online(t) {
  const root = mkdtempSync(join(tmpdir(), 'live-check-'))
  const host = join(root, 'host')
  put(join(root, 'dist/index.html'), plain('zuhd.news, a map'))
  put(join(root, 'dist/get.html'), plain('The app'))
  put(join(root, 'dist/404.html'), plain('Not here'))
  const feed = JSON.stringify({ generated: '2027-01-02T10:41:00.000Z', categories: { economy: [{ slug: SLUG }] } })
  for (const file of ['api/feed.json', 'api/feed-lite.json', 'api/sv/feed.json']) put(join(root, 'dist', file), feed)
  put(join(root, 'dist/audio/briefing-meta.json'), '{"date":"2027-01-02"}')
  put(join(root, 'dist/audio/briefing-2027-01-02.mp3'), 'sound')
  // What `publish.mjs --reuse` does, in place of Node 26: the edition goes over the build.
  const node = join(root, 'node26/bin/node')
  put(node, '#!/bin/sh\ncd .. && rm -rf .cache/site && cp -r dist .cache/site && mv .cache/site/index.html .cache/site/globe.html && cp -r .cache/site.edition/. .cache/site/\n')
  chmodSync(node, 0o755)
  mkdirSync(join(root, 'edition'))
  const env = { PATH: '/usr/bin:/bin', HOME: root, ZUHD_EDITION_NODE: node }

  /** How the host answers an address for a while: a status, or as it likes. @type {Map<string, number | ((res: import('node:http').ServerResponse) => void)>} */
  const wrong = new Map()
  /** @type {string[]} */
  const asked = []
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url ?? '/', 'http://host')
    asked.push(`${req.method} ${req.url}`)
    const answer = wrong.get(pathname)
    if (typeof answer === 'function') return answer(res)
    const shared = pathname.match(/^\/s\/(.+)$/)
    if (shared && !answer) return res.writeHead(200, { 'content-type': TYPES['.html'] }).end(`<body data-story="${shared[1]}">`)
    const file = [pathname, `${pathname}.html`, join(pathname, 'index.html')].map((f) => join(host, f)).find((f) => existsSync(f) && statSync(f).isFile())
    if (answer || !file) return res.writeHead(answer ?? 404, { 'content-type': 'text/html' }).end('<h1>Not here</h1>')
    res.writeHead(200, { 'content-type': TYPES[extname(file)], ...(pathname.startsWith('/api/') ? { 'access-control-allow-origin': '*' } : {}) }).end(req.method === 'HEAD' ? undefined : readFileSync(file))
  })
  await new Promise((up) => server.listen(0, '127.0.0.1', () => up(null)))
  t.after(() => {
    server.close()
    server.closeAllConnections()
    rmSync(root, { recursive: true, force: true })
  })
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address())
  const site = `http://127.0.0.1:${port}`
  const deploy = (folder = '.cache/site') => {
    rmSync(host, { recursive: true, force: true })
    cpSync(join(root, folder), host, { recursive: true })
  }
  /** A new edition over the build, as the cycle leaves it before its deploy. @param {string} lead @param {string} picture */
  const make = (lead, picture) => {
    const [own, out] = [join(root, '.cache/site.edition'), join(root, '.cache/site')]
    for (const dir of [own, out]) rmSync(dir, { recursive: true, force: true })
    edition(own, lead, picture)
    cpSync(join(root, 'dist'), out, { recursive: true })
    cpSync(join(out, 'index.html'), join(out, 'globe.html'))
    cpSync(own, out, { recursive: true })
  }
  make('Fed raises rates', 'one')
  deploy()
  const at = { root, site, folder: '.cache/site' }
  return { root, host, site, env, wrong, asked, deploy, make, at }
}

/** What is wrong, in short. @param {Pick<import('./live-check.js').Look, 'faults'>} found */
const told = ({ faults }) => faults.map((f) => `${f.part}, ${f.kind}: ${f.what}`).sort()

test('a site that is what was deployed has no fault, and everything was asked for', async (t) => {
  const { at, asked } = await online(t)
  const found = await look(at)
  assert.deepEqual(told(found), [])
  assert.equal(statusOf({ after: null, ...found }), 0)
  assert.deepEqual(found.seen, { 'front page': 1, pages: 2, 'map and old pages': 2, stories: 1, pictures: 3, 'styles and scripts': 3, 'shared links': 1, "the apps' data": 2, 'islam.se': 1, briefing: 2 })
  const html = asked.filter((a) => /^GET/.test(a))
  assert.ok(html.every((a) => /\?look=\d+$/.test(a)), 'a page is asked for past any copy of it')
  assert.ok(asked.includes('HEAD /photo/one-240.webp') && asked.includes('HEAD /_astro/serif.woff2'), 'and a picture as a reader asks for it, without its bytes')
})

test('a picture that is not there, or is a page in its place, is the edition\'s fault', async (t) => {
  const { at, host, wrong } = await online(t)
  rmSync(join(host, 'photo/one-720.webp'))
  wrong.set('/photo/one.webp', (res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<h1>Not here</h1>'))
  const found = await look(at)
  assert.deepEqual(told(found), ['edition, pictures: /photo/one-720.webp answers 404', 'edition, pictures: /photo/one.webp is text/html, not image/'])
  assert.equal(statusOf({ after: null, ...found }), FOUND.edition)
})

test('the front page before this one is a fault, whether its first story is another or only the rest', async (t) => {
  const { at, host } = await online(t)
  writeFileSync(join(host, 'index.html'), front('Yesterday was quiet', 'one'))
  assert.deepEqual(told(await look(at)), ['edition, front page: / is headed "Yesterday was quiet", not "Fed raises rates"'])
  writeFileSync(join(host, 'index.html'), front('Fed raises rates', 'one').replace('}]</script>', '},{"title":"More","href":"/a/more"}]</script>'))
  assert.deepEqual(told(await look(at)), ['edition, front page: / lists other stories than the ones deployed'])
  // The host may add to a page, and that is no fault.
  writeFileSync(join(host, 'index.html'), front('Fed raises rates', 'one').replace('</body>', '<script src="/cdn-cgi/x.js"></script></body>'))
  assert.deepEqual(told(await look(at)), [])
})

test('the apps\' data is the data deployed, and islam.se may read its own', async (t) => {
  const { at, host, wrong } = await online(t)
  writeFileSync(join(host, 'api/feed.json'), '{"generated":"2027-01-01T22:30:00.000Z"}')
  writeFileSync(join(host, 'api/feed-lite.json'), '{"generated":"2027-01-02T10:41:00.000Z"}')
  wrong.set('/api/sv/feed.json', (res) => res.writeHead(200, { 'content-type': 'application/json' }).end('{}'))
  wrong.set('/audio/briefing-2027-01-02.mp3', 404)
  wrong.set('/globe', 500)
  const found = await look(at)
  assert.deepEqual(told(found), [
    'rest, briefing: /audio/briefing-2027-01-02.mp3 answers 404',
    'rest, islam.se: /api/sv/feed.json may not be read from islam.se',
    'rest, map and old pages: /globe answers 500',
    "rest, the apps' data: /api/feed-lite.json is not what was deployed",
    "rest, the apps' data: /api/feed.json is of 2027-01-01T22:30:00.000Z, not 2027-01-02T10:41:00.000Z",
  ])
  assert.equal(statusOf({ after: null, ...found }), FOUND.rest, 'none of it is the edition\'s')
})

test('without an edition over it the build itself is looked for, and nothing of it is an edition\'s fault', async (t) => {
  const { at, deploy, wrong, root } = await online(t)
  deploy('dist')
  put(join(root, `dist/a/${SLUG}.html`), plain('Fed raises rates'))
  wrong.set('/', 500)
  const found = await look({ ...at, folder: 'dist' })
  assert.deepEqual(told(found), ['rest, front page: / answers 500', 'rest, stories: /a/2027-01-02-fed-raises-rates answers 404'])
})

test('a host that does not answer is silent, and one that will not answer a program is not measured', async (t) => {
  const { at, wrong, root } = await online(t)
  const found = await look({ ...at, site: 'http://127.0.0.1:9' })
  assert.equal(found.faults.length, 1)
  assert.equal(statusOf({ after: null, ...found }), FOUND.silent)
  wrong.set('/tech', (res) => res.writeHead(403, { 'cf-mitigated': 'challenge' }).end())
  const refused = await check({ ...at, wait: 0 })
  assert.deepEqual([refused.faults, refused.unmeasured], [[], 'the host would not answer this machine (403)'])
  assert.equal(statusOf(refused), 0)
  assert.ok(!existsSync(join(root, '.cache/site.edition.good')), 'and nothing was seen to be sound')
})

test('a fault that is gone a moment later is none, and a single answer that fails is asked for again', async (t) => {
  const { at, wrong, asked } = await online(t)
  let times = 0
  wrong.set('/tech', (res) => (++times < 2 ? res.writeHead(502).end() : res.writeHead(200, { 'content-type': 'text/html' }).end(plain('tech'))))
  assert.deepEqual(told(await look(at)), [])
  assert.equal(asked.filter((a) => a.includes('/tech')).length, 2)
  wrong.clear()
  wrong.set('/economy', 404)
  const looking = check({ ...at, wait: 300 })
  setTimeout(() => wrong.clear(), 200)
  assert.deepEqual(told(await looking), [])
})

test('a script that fails is told of and costs no edition; a browser that cannot be had is no fault', async (t) => {
  const { at, root } = await online(t)
  /** @type {string[][]} */
  const opened = []
  const open = async (/** @type {string[]} */ paths) => {
    opened.push(paths)
    return ['/: x is not defined']
  }
  const found = await check({ ...at, wait: 0, open })
  assert.deepEqual(opened[0], ['/', `/a/${SLUG}`])
  assert.deepEqual([told(found), statusOf(found)], [['script, a script: /: x is not defined'], FOUND.script])
  assert.ok(existsSync(join(root, '.cache/site.edition.good/index.html')))
  assert.deepEqual(told(await look({ ...at, open: async () => null })), [])
})

test('what has not been asked when the time is up is no fault, and no proof either', async (t) => {
  const { at, root } = await online(t)
  const found = await check({ ...at, wait: 0, seconds: -1 })
  assert.deepEqual([found.faults, found.unseen], [[], 18])
  assert.ok(!existsSync(join(root, '.cache/site.edition.good')))
})

test('the edition that was sound is kept under second names, and comes back with them', async (t) => {
  const { at, root, env, make } = await online(t)
  const [own, good] = ['.cache/site.edition', '.cache/site.edition.good'].map((d) => join(root, d, 'index.html'))
  /** @type {string[]} */
  const said = []
  const say = (/** @type {string} */ line) => said.push(line)
  assert.equal(await back({ root, env, say }), false)
  await check({ ...at, wait: 0 })
  assert.equal(statSync(good).ino, statSync(own).ino, 'it takes no room')
  assert.equal(await back({ root, env, say }), false)
  assert.match(said.join('\n'), /none has been seen[\s\S]*is itself the last/)
  make('The new one', 'two')
  assert.equal(await back({ root, env, say }), true)
  assert.match(readFileSync(own, 'utf8'), /Fed raises rates/)
  assert.match(readFileSync(join(root, '.cache/site/index.html'), 'utf8'), /Fed raises rates/, 'and it is laid over the build')
  assert.ok(existsSync(join(root, '.cache/site/api/feed.json')))
  keepGood(root)
  assert.equal(statSync(good).ino, statSync(own).ino)
})

/**
 * The cycle's stage against the stand-in host. The commands it starts are done here.
 *
 * @param {Awaited<ReturnType<typeof online>>} on
 * @param {{ deploys?: (n: number) => void, left?: number, folder?: string }} [opts] `deploys` is done after the nth deploy
 */
async function stage({ root, at, env, deploy }, { deploys = () => {}, left = 3000, folder = '.cache/site' } = {}) {
  /** @type {string[]} */
  const said = []
  /** @type {string[]} */
  const did = []
  /** @type {import('./live-check.js').Look[]} */
  const looks = []
  let n = 0
  const say = (/** @type {string} */ line) => said.push(line)
  const cycle = {
    state: { site: folder }, funnel: {}, env: { ZUHD_UNIT_SECONDS: '3600' }, seconds: () => 3600 - left, timer: () => () => 0, header: () => {}, say,
    /** @param {string[]} argv */
    run: async (argv) => {
      if (argv[0] === 'npx') {
        did.push(`deploy ${argv[4]}`)
        deploy(argv[4])
        deploys(++n)
        return 0
      }
      if (argv.includes('back') && argv.includes('scripts/cycle/edition.js')) {
        did.push('back')
        return (await back({ root, env, say })) ? 0 : 1
      }
      const after = /** @type {any} */ (argv[argv.indexOf('--after') + 1])
      const found = await check({ ...at, folder, wait: 0, after: argv.includes('--after') ? after : null })
      did.push('look')
      looks.push(found)
      return statusOf(found)
    },
  }
  await liveCheck(/** @type {any} */ (cycle))
  return { said, did, report: liveReport(looks) }
}

test('a deploy that did not arrive whole is done once more, and that is the end of it', async (t) => {
  const on = await online(t)
  rmSync(join(on.host, 'photo'), { recursive: true })
  const { did, report } = await stage(on)
  assert.deepEqual(did, ['look', 'deploy .cache/site', 'look'])
  assert.deepEqual([report?.outcome, report?.tried, report?.faults.length], ['healed', 'deploy', 3])
  assert.deepEqual((await stage(on)).did, ['look'], 'a sound site is looked at and left alone')
})

test('an edition that stays at fault makes way for the last one that was sound', async (t) => {
  const on = await online(t)
  await stage(on)
  on.make('The new one', 'two')
  rmSync(join(on.root, '.cache/site/photo/two.webp'))
  on.deploy()
  const { did, report } = await stage(on)
  assert.deepEqual(did, ['look', 'deploy .cache/site', 'look', 'back', 'deploy .cache/site', 'look'])
  assert.deepEqual([report?.outcome, report?.faults.map((f) => f.what)], ['back', ['/photo/two.webp answers 404']])
  assert.match(readFileSync(join(on.host, 'index.html'), 'utf8'), /Fed raises rates/)
  assert.ok(existsSync(join(on.host, 'api/feed.json')), 'over the newest data')
})

test('when nothing helps it stops, and says what is wrong', async (t) => {
  const on = await online(t)
  await stage(on)
  on.make('The new one', 'two')
  on.deploy()
  on.wrong.set('/tech', 404)
  const { did, report } = await stage(on)
  assert.deepEqual(did, ['look', 'deploy .cache/site', 'look', 'back', 'deploy .cache/site', 'look'])
  assert.deepEqual([report?.outcome, report?.tried, report?.faults.map((f) => f.what)], ['faulty', 'back', ['/tech answers 404']])
})

test('a fault outside the edition does not cost the edition, and a late one is only told of', async (t) => {
  const on = await online(t)
  await stage(on)
  on.make('The new one', 'two')
  on.deploy()
  on.wrong.set('/api/feed.json', 500)
  assert.deepEqual((await stage(on)).did, ['look', 'deploy .cache/site', 'look'])
  on.wrong.set('/tech', 404)
  const late = await stage(on, { left: 200 })
  assert.deepEqual(late.did, ['look'])
  assert.match(late.said.join('\n'), /^WARNING: too little of the cycle is left/m)
  assert.deepEqual((await stage(on, { left: 60 })).did, [])
})

test('a page is read for its heading and for what it prints', () => {
  assert.equal(heading('<title>x</title><h1 class="a">\n <a href="/">Oil &amp;  gas</a></h1><h1>no</h1>'), 'Oil &amp; gas')
  assert.equal(heading('<title>Only this</title>'), 'Only this')
  const html = '<img src="/a.webp?w=1&amp;v=2" srcset="/b.avif 1x, /c.png 2x"><img src="https://x.y/d.png"><img src="//x.y/e.png"><a href="/f">x</a><script src="/g.js"></script><script>h = \'<img src="/i.png">\'</script>'
  assert.deepEqual(needs(html), { pictures: ['/a.webp?w=1&v=2', '/b.avif', '/c.png'], parts: ['/g.js'] })
})

test('a look is one line, and a site that is down altogether does not fill the log', () => {
  const fault = { part: /** @type {const} */ ('edition'), kind: 'pages', what: 'x'.repeat(900) }
  const line = lookLine({ after: null, faults: Array(300).fill(fault), seen: {}, seconds: 1 })
  assert.ok(line.length < 5000 && !line.includes('\n'))
  const read = JSON.parse(line.match(LOOK_LINE)?.[1] ?? '')
  assert.deepEqual([read.faults.length, read.more], [12, 288])
  assert.equal(liveReport([]), null)
  assert.equal(liveReport([{ after: null, faults: [], seen: {}, seconds: 0, unmeasured: 'no' }])?.outcome, 'unmeasured')
})
