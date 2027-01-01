// How fast a reader gets the page. Run by itself it is a gate on the built site:
//   npm run speed                  three cold visits a page on a slow phone; exits 1 over a budget,
//                                  and 2 when it cannot measure
//   npm run speed -- --dir <site>  another build than dist/
// smoke.mjs --perf uses measure() for a longer look. Every sample has a fresh browser cache.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright'

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
}
/** A built folder on a free port, answered as the host does: /latest is latest.html, and text is compressed. */
export async function serve(dir) {
  const packed = new Map()
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    const at = join(dir, path === '/' ? 'index.html' : path)
    const file = [at, at + '.html'].find((f) => existsSync(f) && statSync(f).isFile())
    const found = file ?? join(dir, '404.html')
    if (!existsSync(found)) return res.writeHead(404).end()
    const type = TYPES[extname(found)] ?? 'application/octet-stream'
    const small = /text|json|svg/.test(type)
    if (small && !packed.has(found)) packed.set(found, gzipSync(readFileSync(found)))
    res.writeHead(file ? 200 : 404, { 'content-type': type, ...(small && { 'content-encoding': 'gzip' }) })
    res.end(small ? packed.get(found) : readFileSync(found))
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    stop: () => (server.closeAllConnections(), server.close()),
  }
}

/** The browser to measure and test with. */
export const CHROME =
  process.env.CHROMIUM ||
  ['/usr/bin/chromium', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(existsSync) ||
  '/usr/bin/chromium'

/** What the work in `pace` takes, in milliseconds, on the machine the budgets were set on. */
const REFERENCE = 25
/**
 * How far this machine's processor is to be held back to be a slow phone: four times where the budgets were set,
 * and less on a small server, which is slow already. Otherwise good pages would fail there.
 */
async function pace(browser) {
  const page = await browser.newPage()
  const ms = await page.evaluate(async () => {
    const times = []
    for (let i = 0; i < 12; i++) {
      await new Promise((next) => setTimeout(next, 30))
      const start = performance.now()
      let n = 0
      for (let k = 0; k < 40; k++)
        n += JSON.parse(
          JSON.stringify(Array.from({ length: 1500 }, (_, j) => ({ j, k: [`${j}`, k] }))),
        ).length
      if (n) times.push(performance.now() - start)
    }
    // The best of them, since other programs may be at work.
    return Math.min(...times)
  })
  await page.close()
  return { ms, rate: Math.min(4, Math.max(1, (4 * REFERENCE) / ms)) }
}

let held = 4
async function throttle(page) {
  const client = await page.context().newCDPSession(page)
  await client.send('Network.enable')
  await client.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 150,
    downloadThroughput: 200_000,
    uploadThroughput: 90_000,
  })
  await client.send('Emulation.setCPUThrottlingRate', { rate: held })
}

// From an input to the frame after its updated chart appears. This includes
// outstanding requests and rendering work. It isn't a field INP measurement.
function chartTime(path) {
  const trigger =
    path === '/data'
      ? () => document.querySelector('summary').click()
      : () => {
          const year = document.querySelector('#year')
          year.value = year.min
          year.dispatchEvent(new Event('input'))
        }
  const done =
    path === '/data'
      ? () => document.querySelector('.full input')
      : () => document.querySelector('#big').textContent.trim() === document.querySelector('#year').min
  return new Promise((resolve, reject) =>
    requestAnimationFrame(() => {
      const start = performance.now()
      trigger()
      function check() {
        if (done()) requestAnimationFrame(() => resolve(Math.round(performance.now() - start)))
        else if (performance.now() - start > 10000) reject(new Error('Chart timed out on ' + path))
        else requestAnimationFrame(check)
      }
      check()
    }),
  )
}

async function sample(page, path, mobile) {
  if (mobile) await throttle(page)
  const requests = []
  page.on('response', (r) => requests.push(r))
  await page.addInitScript(() => {
    window.shifts = 0
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) window.shifts += e.value
    }).observe({ type: 'layout-shift' })
    new PerformanceObserver((list) => {
      window.lcp = list.getEntries().at(-1).startTime
    }).observe({ type: 'largest-contentful-paint' })
  })
  await page.goto(path)
  await page.waitForTimeout(mobile ? 900 : 500)
  const result = await page.evaluate(() => ({
    nodes: document.querySelectorAll('*').length,
    fcpMs: performance.getEntriesByName('first-contentful-paint')[0].startTime,
    lcpMs: window.lcp,
    cls: window.shifts,
  }))
  const initial = requests.slice()
  if (path === '/data' || path === '/world') result.chartMs = await page.evaluate(chartTime, path)
  // Use the same estimate even when the preview serves uncompressed files.
  const sizes = await Promise.all(
    initial.map(async (response) => {
      const body = await response.body()
      const type = response.headers()['content-type']
      const bytes = /text|javascript|svg|json/.test(type) ? gzipSync(body).length : body.length
      return { type, bytes }
    }),
  )
  const sum = (kind) => sizes.reduce((all, { type, bytes }) => all + (type.includes(kind) ? bytes : 0), 0)
  return {
    ...result,
    bytes: sum(''),
    htmlBytes: sum('html'),
    scriptBytes: sum('javascript'),
    requests: sizes.length,
  }
}
const middle = (samples, key) => samples.map((s) => s[key]).sort((a, b) => a - b)[samples.length >> 1]

export async function measure(open) {
  const mobile = process.argv.includes('--mobile')
  const cases = mobile
    ? ['/', '/data', '/world', '/country/RU', '/country/NG', '/latest'].map((path) => [390, path])
    : [
        [390, '/'],
        [1440, '/'],
      ]
  for (const [width, path] of cases) {
    const samples = []
    for (let i = 0; i < 5; i++) {
      const page = await open({ viewport: { width, height: 900 } })
      samples.push(await sample(page, path, mobile))
      await page.close()
    }
    console.log(
      width + 'px ' + path + ' medians',
      Object.fromEntries(Object.keys(samples[0]).map((k) => [k, middle(samples, k)])),
    )
  }
}

/** Runs in the page: from moving along a line chart to the frame that shows the value read there. */
async function slide() {
  const input = [...document.querySelectorAll('[data-line] input, .full input')].find((el) =>
    el.checkVisibility(),
  )
  const read = () => input.getAttribute('aria-valuetext')
  input.scrollIntoView({ block: 'center' })
  input.focus()
  const times = []
  // The first moves only warm it up.
  for (let i = 0; i < 13; i++) {
    await new Promise((next) => setTimeout(next, 80))
    const was = read()
    const start = performance.now()
    input.valueAsNumber = i % 2 ? Number(input.max) : Math.floor((Number(input.max) * i) / 26)
    input.dispatchEvent(new Event('input', { bubbles: true }))
    // A message sent from a frame arrives when that frame has been painted.
    await new Promise((painted) =>
      requestAnimationFrame(() => {
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = painted
        port2.postMessage(0)
      }),
    )
    if (read() === was) throw Error('the chart did not answer')
    if (i > 2) times.push(performance.now() - start)
  }
  return times.sort((a, b) => a - b)[times.length >> 1]
}
/** On the markets page, or where no market stands out enough for a chart, on the data page. */
async function chartMove(page) {
  await throttle(page)
  await page.goto('/markets')
  if (!(await page.locator('[data-line] input:visible').count())) {
    await page.goto('/data')
    await page.locator('details[name] summary:visible').first().click()
    await page.locator('details[open] .full input').waitFor()
  }
  await page.waitForTimeout(500)
  return page.evaluate(slide)
}

/** The budgets: what a reader on a slow phone must get at the least. */
async function gate() {
  const flag = process.argv.indexOf('--dir')
  const dir = flag > 0 ? process.argv[flag + 1] : fileURLToPath(new URL('../dist', import.meta.url))
  if (!existsSync(join(dir, 'index.html'))) throw Error('no built site in ' + dir)
  const [lead] = JSON.parse(
    readFileSync(join(dir, 'index.html'), 'utf8').match(/<script id="headlines"[^>]*>(.*?)<\/script>/s)[1],
  )
  const site = await serve(dir)
  const browser = await chromium.launch({ executablePath: CHROME })
  const rows = []
  try {
    const { ms, rate } = await pace(browser)
    held = rate
    console.log(
      `The processor takes ${ms.toFixed(0)} ms for what ${REFERENCE} ms are usual for: held back ${rate.toFixed(1)} times.`,
    )
    for (const [name, path] of [
      ['Front', '/'],
      ['Story', lead.href],
    ]) {
      const samples = []
      for (let i = 0; i < 3; i++) {
        const page = await browser.newPage({ baseURL: site.url, viewport: { width: 390, height: 900 } })
        samples.push(await sample(page, path, true))
        await page.close()
      }
      const add = (what, key, most, unit, per = 1) =>
        rows.push({ what: `${name} ${what}`, got: middle(samples, key) / per, most, unit })
      add('LCP', 'lcpMs', 2000, 'ms')
      add('CLS', 'cls', 0.05, '')
      if (path === '/') add('HTML, gzip', 'htmlBytes', 60, 'KB', 1000)
      add('JS, gzip', 'scriptBytes', 60, 'KB', 1000)
    }
    const page = await browser.newPage({ baseURL: site.url, viewport: { width: 390, height: 900 } })
    rows.push({
      what: 'Chart, one move',
      got: await chartMove(page).catch((error) => {
        throw Error('the chart did not answer: ' + error.message.split('\n')[0])
      }),
      most: 200,
      unit: 'ms',
    })
  } finally {
    await browser.close()
    site.stop()
  }
  for (const { what, got, most, unit } of rows) {
    const value = (unit === 'ms' ? got.toFixed(0) : unit ? got.toFixed(1) : got.toFixed(3)) + ' ' + unit
    console.log(
      `${what.padEnd(18)}${value.padStart(10)}   under ${String(most).padEnd(5)}${got < most ? 'ok' : 'OVER'}`,
    )
  }
  const over = rows.filter((r) => !(r.got < r.most)).map((r) => r.what)
  console.log(over.length ? 'Over budget: ' + over.join(', ') : 'Within every budget.')
  if (over.length) process.exitCode = 1
}
if (import.meta.main)
  await gate().catch((error) => {
    console.error('Not measured: ' + error.message.split('\n')[0])
    // A chart that answers nobody is a fault of the edition. A machine that cannot measure is not.
    process.exitCode = /did not answer/.test(error.message) ? 1 : 2
  })
