// Whether readers and the apps really have what the cycle deployed.
//
// A deploy that ends well says that the files were handed over. Until
// 2027-01-02 nothing in the pipeline opened the site afterwards: an edition is
// checked while it is a folder, and the night the new front page went live it
// was a person who looked at the pages, the pictures and the apps' data. This
// does that, by asking the site for them and holding the answers against the
// folder that was deployed. No model, no key, about five seconds.
//
// What is done about a fault is the cycle's (`liveCheck`, `lib/cycle-steps.js`).

import { spawn } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { runWithConcurrency } from './concurrency.js'
import { SITE, editionEnv, findNode, keepGood } from './cycle-edition.js'
import { ROOT } from './paths.js'

export const LIVE = 'https://zuhd.news'

/**
 * What the cycle is told, as the exit status of `scripts/cycle/live-check.js`.
 * Apart from 0 none is a number that Node or `timeout` ends with by itself, so
 * a check that breaks is never taken for a site that is broken.
 *
 * - `sound`: everything asked for is there. Also when nothing could be measured.
 * - `edition`: a fault in the pages an edition brought, which another edition may not have.
 * - `rest`: a fault in the apps' data, the map or the briefing, and none in the edition's pages.
 * - `silent`: the site does not answer at all, and no deploy would reach it.
 * - `script`: everything is there, and a script on a page fails. Readers can read; the owner is told.
 */
export const FOUND = { sound: 0, edition: 20, rest: 21, silent: 22, script: 23 }

/**
 * @typedef {object} Fault
 * @property {'edition' | 'rest' | 'silent' | 'script'} part
 * @property {string} kind in the words of a mail's subject: `front page`, `pictures`
 * @property {string} what the address, and what is wrong with it
 */

/**
 * One look at the site.
 *
 * @typedef {object} Look
 * @property {'deploy' | 'back' | null} after what was done since the look before: the site deployed again, or the last good edition put back
 * @property {Fault[]} faults
 * @property {Record<string, number>} seen how many of each were asked for
 * @property {number} seconds
 * @property {string} [unmeasured] why nothing can be said
 * @property {number} [unseen] how many were left when the time was up
 */

// ── Reading a page ───────────────────────────────────────────────────

/** @param {string} html */
const words = (html) => html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()

/** What a page says it is: its first heading, or its title. @param {string} html */
export const heading = (html) => words(html.match(/<h1\b.*?<\/h1>/s)?.[0] ?? html.match(/<title\b.*?<\/title>/s)?.[0] ?? '')

/** The stories on the edition's front page, as it lists them for its own scripts. @param {string} html */
const headlines = (html) => html.match(/<script id="headlines"[^>]*>(.*?)<\/script>/s)?.[1] ?? ''

const PICTURE = /\.(webp|avif|png|jpe?g|gif|svg)$/
const PART = /\.(css|js|mjs|woff2)$/

/**
 * The pictures a page prints, and the styles, scripts and fonts it cannot do
 * without, by address.
 *
 * @param {string} html
 */
export function needs(html) {
  const body = html.replace(/<script\b[^>]*>.*?<\/script>/gs, (s) => s.slice(0, s.indexOf('>') + 1))
  const found = [...body.matchAll(/\s(src|href|poster|srcset)="([^"]*)"/g)]
    .flatMap(([, name, value]) => (name === 'srcset' ? value.split(',').map((s) => s.trim().split(/\s/)[0]) : [value]))
    .map((url) => url.replaceAll('&amp;', '&'))
    .filter((url) => /^\/(?!\/)/.test(url))
  /** @param {RegExp} kind */
  const of = (kind) => [...new Set(found.filter((url) => kind.test(url.replace(/[?#].*$/, ''))))]
  return { pictures: of(PICTURE), parts: of(PART) }
}

// ── Asking ───────────────────────────────────────────────────────────

/** An answer that says something of the one who asks, and nothing of the site. */
class Unmeasured extends Error {}

const ANSWER_MS = 15_000
/** At once. The pages are static files, and a reader's browser asks for about as many. */
const AT_ONCE = 12

/**
 * @typedef {object} Answer
 * @property {number} status
 * @property {string} type
 * @property {Headers} headers
 * @property {Buffer} body
 */

/**
 * Ask the site for something, and once more when it does not answer or is at fault itself.
 *
 * @param {string} url
 * @param {'GET' | 'HEAD'} method
 * @returns {Promise<Answer>}
 */
async function ask(url, method) {
  for (let last = false; ; last = true) {
    try {
      const res = await fetch(url, { method, headers: { 'cache-control': 'no-cache' }, signal: AbortSignal.timeout(ANSWER_MS) })
      // The host takes this program for a robot, or for too many of them. A reader sees neither.
      if (res.status === 429 || res.headers.has('cf-mitigated')) throw new Unmeasured(`the host would not answer this machine (${res.status})`)
      const body = method === 'GET' ? Buffer.from(await res.arrayBuffer()) : Buffer.alloc(0)
      if (res.status < 500 || last) return { status: res.status, type: res.headers.get('content-type') ?? '', headers: res.headers, body }
    } catch (err) {
      if (err instanceof Unmeasured || last) throw err
    }
  }
}

/** Why a request failed, in a word or two. `fetch` keeps it under `cause`. @param {any} err */
const reason = (err) => (err?.name === 'TimeoutError' ? `nothing for ${ANSWER_MS / 1000} s` : (err?.cause?.code ?? err?.message ?? String(err)))

// ── What to ask for ──────────────────────────────────────────────────

/**
 * @typedef {object} Question
 * @property {string} path
 * @property {'GET' | 'HEAD'} [method]
 * @property {'edition' | 'rest'} part
 * @property {string} kind
 * @property {(answer: Answer) => string | null} judge what is wrong with the answer
 */

/**
 * Everything that is asked for, by what the deployed folder holds.
 *
 * @param {string} dir the folder that was deployed
 * @param {boolean} edition whether an edition is laid over it
 * @returns {Question[]}
 */
export function questions(dir, edition) {
  const has = (/** @type {string} */ path) => existsSync(join(dir, path))
  const read = (/** @type {string} */ path) => readFileSync(join(dir, path), 'utf8')
  const front = read('index.html')
  /** @type {{ categories?: Record<string, { slug: string }[]> }} */
  const feed = JSON.parse(read('api/feed.json'))
  const mine = edition ? 'edition' : 'rest'
  // The map and the pages of the present site, which an edition leaves as they were. Its own folder stands beside this one.
  const present = (/** @type {string} */ file) => edition && !existsSync(join(`${dir}.edition`, file))

  /** @param {string} type @param {(answer: Answer) => string | null} [more] @returns {Question['judge']} */
  const good = (type, more = () => null) => (answer) =>
    answer.status !== 200 ? `answers ${answer.status}` : !answer.type.includes(type) ? `is ${answer.type || 'of no type'}, not ${type}` : more(answer)
  /** The page as it was deployed, known by its heading: the host may add to a page, so they are never the same bytes. @param {string} html */
  const page = (html) =>
    good('text/html', ({ body }) => {
      const text = body.toString()
      const [is, should] = [heading(text), heading(html)]
      if (is !== should) return `is headed "${is.slice(0, 90)}", not "${should.slice(0, 90)}"`
      return text.includes('</html>') ? null : 'ends half way'
    })
  /** A file as it was deployed, to the byte. @param {string} path */
  const same = (path) => (/** @type {Answer} */ { body }) => {
    if (body.equals(readFileSync(join(dir, path)))) return null
    const stamp = (/** @type {string} */ text) => text.match(/"generated":\s*"([^"]+)"/)?.[1]
    const [is, should] = [stamp(body.toString()), stamp(read(path))]
    return is && is !== should ? `is of ${is}, not ${should}` : 'is not what was deployed'
  }

  /** @type {Question[]} */
  const list = [
    {
      path: '/', part: mine, kind: 'front page',
      judge: (answer) => page(front)(answer) ?? (headlines(answer.body.toString()) === headlines(front) ? null : 'lists other stories than the ones deployed'),
    },
  ]
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.html') || file === 'index.html' || file === '404.html') continue
    const old = present(file)
    list.push({ path: `/${file.replace('.html', '')}`, part: old ? 'rest' : mine, kind: old ? 'map and old pages' : 'pages', judge: page(read(file)) })
  }

  // The stories a reader meets first.
  /** @type {string[]} */
  let top = []
  try {
    top = JSON.parse(headlines(front)).map((/** @type {{ href: string }} */ s) => s.href.replace(/^\/a\//, ''))
  } catch {
    top = Object.values(feed.categories ?? {}).flatMap((stories) => stories.slice(0, 1)).map((s) => s.slug)
  }
  top = top.filter((slug) => has(`a/${slug}.html`)).slice(0, 3)
  const shown = [front]
  for (const slug of top) {
    shown.push(read(`a/${slug}.html`))
    list.push({ path: `/a/${slug}`, part: mine, kind: 'stories', judge: page(read(`a/${slug}.html`)) })
  }
  const wanted = shown.map(needs)
  for (const path of new Set(wanted.flatMap((w) => w.pictures))) list.push({ path, method: 'HEAD', part: mine, kind: 'pictures', judge: good('image/') })
  for (const path of new Set(wanted.flatMap((w) => w.parts))) {
    const type = path.endsWith('.css') ? 'css' : path.endsWith('.woff2') ? 'font' : 'javascript'
    list.push({ path, method: 'HEAD', part: mine, kind: 'styles and scripts', judge: good(type) })
  }

  // A link somebody shared opens its story on the map, by a program at the host that puts two pages together.
  if (top.length) {
    const shared = `data-story="${top[0]}"`
    list.push({ path: `/s/${top[0]}`, part: 'rest', kind: 'shared links', judge: good('text/html', ({ body }) => (body.includes(shared) ? null : 'does not open its story on the map')) })
  }
  for (const file of ['api/feed.json', 'api/feed-lite.json', 'api/meta.json'].filter(has)) list.push({ path: `/${file}`, part: 'rest', kind: "the apps' data", judge: good('json', same(file)) })
  if (has('api/sv/feed.json')) {
    list.push({
      path: '/api/sv/feed.json', part: 'rest', kind: 'islam.se',
      // Read by the reader's browser on another site, which needs leave to.
      judge: good('json', (answer) => (answer.headers.get('access-control-allow-origin') === '*' ? same('api/sv/feed.json')(answer) : 'may not be read from islam.se')),
    })
  }
  if (has('audio/briefing-meta.json')) {
    list.push({ path: '/audio/briefing-meta.json', part: 'rest', kind: 'briefing', judge: good('json', same('audio/briefing-meta.json')) })
    const sound = `audio/briefing-${JSON.parse(read('audio/briefing-meta.json')).date}.mp3`
    if (has(sound)) list.push({ path: `/${sound}`, method: 'HEAD', part: 'rest', kind: 'briefing', judge: good('audio/') })
  }
  return list
}

// ── Looking ──────────────────────────────────────────────────────────

/** Seconds one look may take. What has not been asked by then is not a fault. */
const LOOK_SECONDS = 50

/** Script errors on some pages, or null when this machine cannot tell. @typedef {(paths: string[]) => Promise<string[] | null>} Opener */

/**
 * @typedef {object} Opts
 * @property {string} folder what was deployed, from the repository root: `.cache/site` or `dist`
 * @property {string} [root]
 * @property {string} [site]
 * @property {number} [seconds]
 * @property {Opener} [open] opens pages in a browser; left out, none are
 */

/**
 * Look at the site once.
 *
 * @param {Opts} opts
 * @returns {Promise<Omit<Look, 'after'>>}
 */
export async function look({ folder, root = ROOT, site = LIVE, seconds = LOOK_SECONDS, open }) {
  const began = Date.now()
  const took = () => Math.round((Date.now() - began) / 100) / 10
  const list = questions(join(root, folder), folder === SITE)
  /** @type {Record<string, number>} */
  const seen = {}
  /** @type {Fault[]} */
  const faults = []
  let unseen = 0
  let unanswered = 0
  /** Nothing keeps a copy of an address that has never been asked for. */
  const fresh = (/** @type {Question} */ q) => `${site}${q.path}${q.method === 'HEAD' ? '' : `?look=${began}`}`
  /** @param {Question} q */
  const put = async (q) => {
    if (Date.now() - began > seconds * 1000) {
      unseen++
      return
    }
    seen[q.kind] = (seen[q.kind] ?? 0) + 1
    /** @type {string | null} */
    let what
    try {
      what = q.judge(await ask(fresh(q), q.method ?? 'GET'))
    } catch (err) {
      if (err instanceof Unmeasured) throw err
      unanswered++
      what = `does not answer: ${reason(err)}`
    }
    if (what) faults.push({ part: q.part, kind: q.kind, what: `${q.path} ${what}` })
  }
  try {
    // First the two that say whether anybody is there.
    const first = list.filter((q) => q.path === '/' || q.path === '/api/feed.json')
    await Promise.all(first.map(put))
    if (unanswered === first.length) return { faults: [{ part: 'silent', kind: 'no answer', what: faults[0].what }], seen, seconds: took() }
    const opened = ['/', ...list.filter((q) => q.kind === 'stories').slice(0, 1).map((q) => q.path)]
    const [errors] = await Promise.all([
      open?.(opened) ?? null,
      runWithConcurrency(list.filter((q) => !first.includes(q)), AT_ONCE, put),
    ])
    if (errors) seen['in a browser'] = opened.length
    for (const what of errors ?? []) faults.push({ part: 'script', kind: 'a script', what })
  } catch (err) {
    if (!(err instanceof Unmeasured)) throw err
    return { faults: [], seen, seconds: took(), unmeasured: err.message }
  }
  return { faults, seen, seconds: took(), ...(unseen ? { unseen } : {}) }
}

/** Between two looks: the host needs some seconds to have a deploy everywhere. */
const WAIT_MS = 30_000

/**
 * Look, and when something is wrong look once more. Only what the second look
 * finds counts. An edition that is found sound is kept, to be put back when a
 * later one is not.
 *
 * @param {Opts & { after?: Look['after'], wait?: number }} opts
 * @returns {Promise<Look>}
 */
export async function check({ after = null, wait = WAIT_MS, ...opts }) {
  let found = await look(opts)
  if (found.faults.length) {
    await new Promise((done) => setTimeout(done, wait))
    found = await look(opts)
  }
  const sound = !found.unmeasured && !found.unseen && !found.faults.some((f) => f.part === 'edition' || f.part === 'silent')
  if (opts.folder === SITE && sound) {
    try {
      keepGood(opts.root)
    } catch {
      // A full disk, say. What was seen is still worth telling, and the next look tries again.
    }
  }
  return { after, ...found }
}

/** What the cycle is told of a look. @param {Look} found */
export const statusOf = ({ faults }) => {
  const part = /** @type {const} */ (['silent', 'edition', 'rest', 'script']).find((p) => faults.some((f) => f.part === p))
  return part ? FOUND[part] : FOUND.sound
}

/** Seconds the browser may take. */
const OPEN_SECONDS = 40

/**
 * Opens pages in the browser the edition's speed is measured with, for what
 * only a browser can say: that a script fails, or is refused by the rules the
 * host sends with the page (`public/_headers`), which no folder has.
 *
 * @param {{ root?: string, site?: string, env?: NodeJS.ProcessEnv }} [opts]
 * @returns {Opener}
 */
export const opener = ({ root = ROOT, site = LIVE, env = process.env } = {}) => async (paths) => {
  const node = findNode(env)
  if (!node) return null
  // A browser needs none of the cycle's keys.
  const { PATH, CHROMIUM } = editionEnv(env, node)
  const given = /** @type {NodeJS.ProcessEnv} */ ({ HOME: env.HOME, PATH, CHROMIUM })
  const { status, out } = await new Promise((done) => {
    const child = spawn('timeout', ['-k', '5', String(OPEN_SECONDS), node, 'scripts/open.mjs', site, ...paths], { cwd: join(root, 'edition'), env: given, stdio: ['ignore', 'pipe', 'ignore'] })
    let out = ''
    child.stdout.on('data', (chunk) => {
      out += chunk
    })
    child.on('error', () => done({ status: 127, out }))
    child.on('close', (status) => done({ status, out }))
  })
  try {
    return status === 0 ? JSON.parse(out) : null
  } catch {
    return null
  }
}

// ── What it says of itself ───────────────────────────────────────────

const MARK = 'Live check: '
/** Faults a line carries. A site that is down altogether has hundreds, and the first say as much. */
const MOST = 12

/** A look as the one line the cycle's log and record keep of it. @param {Look} found */
export const lookLine = ({ faults, ...rest }) =>
  MARK + JSON.stringify({ ...rest, faults: faults.slice(0, MOST).map((f) => ({ ...f, what: f.what.slice(0, 240) })), ...(faults.length > MOST ? { more: faults.length - MOST } : {}) })

/** The line that carries a look, for the log's reader. */
export const LOOK_LINE = new RegExp(`^${MARK}(\\{.*\\})$`)

/**
 * What the cycle's looks at the site came to, for its record and the mail.
 *
 * - `sound`: what was deployed is what readers have.
 * - `healed`: it was not, and is since the site was deployed again.
 * - `back`: nor was it then, and the last edition seen live and sound took the new one's place.
 * - `faulty`: something is still wrong.
 * - `unmeasured`: nobody can say.
 *
 * @typedef {object} LiveReport
 * @property {'sound' | 'healed' | 'back' | 'faulty' | 'unmeasured'} outcome
 * @property {Look['after']} tried the last thing that was done about it
 * @property {Fault[]} faults what is wrong; once it is put right, what was
 * @property {Record<string, number>} seen
 * @property {number} seconds of the last look
 * @property {string} [why] why it is unmeasured
 */

/** @param {Look[]} looks in the order they were taken @returns {LiveReport | null} null when none was */
export function liveReport(looks) {
  const last = looks.at(-1)
  if (!last) return null
  const tried = last.after
  const measured = looks.filter((l) => !l.unmeasured)
  const found = measured.at(-1)
  const { seen, seconds } = found ?? last
  if (!found) return { outcome: 'unmeasured', tried, faults: [], seen, seconds, why: last.unmeasured }
  const outcome = found.faults.length ? 'faulty' : found.after === 'back' ? 'back' : found.after === 'deploy' ? 'healed' : 'sound'
  return { outcome, tried, faults: found.faults.length ? found.faults : measured[0].faults, seen, seconds }
}
