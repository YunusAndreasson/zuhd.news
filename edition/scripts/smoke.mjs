// Every kind of page, at three widths and in both themes, plus the parts that answer a click.
//   npm test                          against the dev server or `npm run preview`
//   EDITION_URL=http://localhost:4400 npm test
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { preview } from 'astro'
import { CHROME, measure } from './perf.mjs'
import { chromium, firefox } from 'playwright'
const server = process.argv.includes('--preview')
  ? await preview({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
  : undefined
const baseURL = server
  ? 'http://127.0.0.1:' + server.port
  : process.env.EDITION_URL || 'http://localhost:4331'
const feed = JSON.parse(readFileSync(new URL('../src/data/edition/feed.json', import.meta.url), 'utf8'))
const stories = Object.values(feed.categories).flat()
const paths = [
  '/',
  '/politics',
  '/economy',
  '/tech',
  '/science',
  '/latest',
  '/ai',
  '/world',
  '/atlas',
  '/data',
  '/markets',
  '/ahead',
  '/charts',
  '/country',
  '/country/NG',
  '/method',
  '/record',
  '/about',
  '/standards',
  '/corrections',
  '/contact',
  '/privacy',
]
const told = JSON.parse(readFileSync(new URL('../src/data/edition/events.json', import.meta.url), 'utf8'))
if (told.edition === feed.generated && told.events?.[0]) paths.push(`/event/${told.events[0].id}`)
const [old] = Object.keys(
  JSON.parse(readFileSync(new URL('../src/data/edition/cited.json', import.meta.url), 'utf8')),
)
if (old) paths.push(`/a/${old}`)
for (const list of Object.values(feed.categories)) if (list[0]) paths.push(`/a/${list[0].slug}`)
const browser = process.argv.includes('--firefox')
  ? await firefox.launch()
  : await chromium.launch({ executablePath: CHROME })
const faults = []
const captures = process.argv.includes('--screenshots')
const decode = async () => {
  const all = [...document.images]
  for (const i of all) i.loading = 'eager'
  await document.fonts.ready
  const good = await Promise.allSettled(all.map((i) => i.decode()))
  return all.filter((_, i) => good[i].status === 'rejected').map((i) => i.currentSrc || i.src)
}
const open = async (options) => {
  const page = await browser.newPage({ baseURL, reducedMotion: 'reduce', ...options })
  page.setDefaultTimeout(30_000)
  page.on('pageerror', (e) => faults.push(`${page.url()} ${e.message}`))
  page.on('response', (r) => r.status() >= 400 && faults.push(`${r.status()} ${r.url()}`))
  return page
}
const walk = async (width, colorScheme) => {
  const page = await open({ viewport: { width, height: 900 }, colorScheme })
  for (const path of paths) {
    await page.goto(path, { waitUntil: 'load' })
    if (captures) {
      // A full-page capture also needs the sections outside the viewport.
      if (path === '/')
        await page.addStyleTag({ content: 'main > * { content-visibility: visible !important }' })
      const blank = await page.evaluate(decode)
      faults.push(...blank.map((src) => path + ' cannot decode ' + src))
      await page.screenshot({
        fullPage: true,
        path: 'node_modules/.cache/edition-screenshots/' + width + (path === '/' ? '/index' : path) + '.png',
      })
    }
    const found = await page.evaluate(() => ({
      over: document.documentElement.scrollWidth - innerWidth,
      titles: [...document.querySelectorAll('h1')].filter((h) => h.checkVisibility()).length,
      nested: document.querySelectorAll('a :is(input, button, select, summary)').length,
      collapsed: [...document.querySelectorAll('main article :is(img,.plate,.map,.tile)')].some(
        (media) => media.checkVisibility() && media.getBoundingClientRect().width < 44,
      ),
      interrupted: [...document.querySelectorAll('.text > .report-copy')].some((body) => {
        const blocks = [...body.parentElement.querySelectorAll(':scope > .first, :scope > .report-copy > *')]
        const boxes = blocks.filter((el) => el.checkVisibility()).map((el) => el.getBoundingClientRect())
        return boxes.some((rect, i) => i > 0 && rect.top < boxes[i - 1].bottom - 1)
      }),
      inline: [...document.scripts].some(
        (s) => !s.src && !['application/json', 'application/ld+json', 'speculationrules'].includes(s.type),
      ),
      unnamed: [...document.querySelectorAll('button, a, input')].filter(
        (e) =>
          !e.closest('[aria-hidden=true], [hidden]') &&
          !(
            e.textContent.trim() ||
            e.ariaLabel ||
            e.title ||
            e.labels?.length ||
            e.querySelector('[aria-label], img[alt]:not([alt=""])')
          ),
      ).length,
      odd: document.body.innerText.match(/(\b(NaN|undefined|Infinity|null)\b|\[object|∞).{0,20}/)?.[0],
    }))
    if (server && found.inline) faults.push(path + ' has an inline script blocked by the site policy')
    if (found.over > 0) faults.push(`${path} at ${width}: ${found.over}px too wide`)
    if (found.titles !== 1) faults.push(`${path}: ${found.titles} h1`)
    if (found.nested) faults.push(path + ' has interactive controls inside links')
    if (found.collapsed) faults.push(path + ' has collapsed card media at ' + width)
    if (found.interrupted) faults.push(path + ' has overlapping or reordered report text at ' + width + 'px')
    if (found.unnamed) faults.push(`${path}: ${found.unnamed} controls without a name`)
    if (found.odd) faults.push(`${path}: "${found.odd}" in the text`)
  }
  await page.close()
}
// The front and the four desks partition the edition. Other sections can
// point back to a headline, as can the optional chronological order.
const checkHeadlines = async (page) => {
  const rest = page.locator('.latest .order:not([hidden]) .rest')
  if (await rest.isVisible()) await rest.click()
  const { listed, expected } = await page.evaluate(() => {
    const links = document.querySelectorAll(':is(.front,.desks) .title a, .beside a[href^="/a/"]')
    return {
      listed: [...links].filter((a) => a.offsetWidth).map((a) => a.pathname),
      expected: JSON.parse(document.querySelector('#headlines').textContent).map((s) => s.href),
    }
  })
  assert.deepEqual(listed.sort(), expected.sort(), 'one main headline per story')
}
// A newspaper shows the news at once, and never an empty frame.
const front = async () => {
  const page = await open({ viewport: { width: 1440, height: 900 } })
  await page.goto('/', { waitUntil: 'load' })
  assert.equal(
    await page.evaluate(() =>
      performance.getEntriesByType('resource').some((r) => /\/(search|earlier)\.json/.test(r.name)),
    ),
    false,
    'no full text download before search',
  )
  const seen = await page.evaluate(() => {
    const links = [...document.querySelectorAll('main a[href^="/a/"]')].filter((a) => {
      const box = a.getBoundingClientRect()
      return a.textContent.trim() && box.width && box.top < innerHeight - 10
    })
    return new Set(links.map((a) => a.href)).size
  })
  // The three columns of the opening end together, whatever the edition holds.
  const ends = await page.evaluate(() => {
    const columns = new Map()
    for (const el of document.querySelectorAll('.front > :not(.turning) > *')) {
      if (!el.checkVisibility()) continue
      const at = Math.round(el.parentElement.getBoundingClientRect().left)
      columns.set(at, Math.max(columns.get(at) ?? 0, Math.round(el.getBoundingClientRect().bottom)))
    }
    return [...columns.values()]
  })
  if (Math.max(...ends) - Math.min(...ends) > 200) faults.push(`the front columns end at ${ends.join(', ')}`)
  // Twelve on most days. Where the first rows run to three lines, the last of them falls just below.
  if (seen < Math.min(11, stories.length)) faults.push(`only ${seen} stories on the first screen`)
  await checkHeadlines(page)
  await page.keyboard.press('End')
  await page.waitForFunction(() => document.querySelector('footer').getBoundingClientRect().top < innerHeight)
  const blank = await page.evaluate(decode)
  faults.push(...blank.map((src) => 'does not decode: ' + src))
  const bare = await page.evaluate(
    () =>
      [...document.querySelectorAll('article:not(.line)')].filter((a) => !a.querySelector('img, svg, .drawn'))
        .length,
  )
  console.log(`${seen} stories on the first screen; ${bare} cards without a picture.`)
  await page.close()
}
// A return across the date line, then a reload and a second tab in the same edition.
const back = async () => {
  const timezoneId = 'Pacific/Kiritimati'
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 900 }, timezoneId })
  const page = await context.newPage()
  await page.goto('/')
  const expected = new Date(feed.generated).toLocaleTimeString('en-GB', {
    timeZone: timezoneId,
    timeStyle: 'short',
  })
  assert.equal(await page.locator('.issue [data-stamp="clock"]').textContent(), expected)
  assert.equal(await page.locator('#visit').isVisible(), false)
  const latest = await page.evaluate(() =>
    JSON.parse(document.querySelector('#headlines').textContent)
      .map((s) => s.addedAt)
      .sort((a, b) => b - a),
  )
  if (latest[0] > latest[1]) {
    await page.evaluate((from) => localStorage.setItem('edition-seen', String(from)), latest[1])
    await page.reload()
    assert.equal(await page.locator('#visit').isVisible(), true)
    assert.equal(await page.locator('#visit details').evaluate((el) => el.open), false)
    await page.locator('#visit summary').click()
    assert.equal(await page.locator('#visit li:visible').count(), 1)
  }
  await page.evaluate(
    (from) => localStorage.setItem('edition-seen', String(from)),
    Date.parse(feed.generated) - 4 * 864e5,
  )
  await page.reload()
  const count = await page.locator('#since').textContent()
  assert.match(count, /since your last visit/)
  const tab = await context.newPage()
  await tab.goto('/')
  assert.equal(await tab.locator('#since').textContent(), count)
  assert.ok(await tab.locator('#visit li:not([hidden])').count())
  await context.close()
}
// A small viewport should still give the full navigation, an overview of
// each chart and a clear way to get back to the unfiltered lists.
const compact = async () => {
  const page = await open({ viewport: { width: 320, height: 640 } })
  await page.goto('/')
  // Firefox also makes the scrolling container itself a tab stop.
  const [first, ...others] = await page.locator('header nav a').all()
  await first.focus()
  for (const link of others) {
    await page.keyboard.press('Tab')
    assert.ok(
      await link.evaluate((a) => {
        const strip = a.parentElement.getBoundingClientRect()
        const box = a.getBoundingClientRect()
        return a === document.activeElement && box.left >= strip.left - 1 && box.right <= strip.right + 1
      }),
      'the focused section is fully visible',
    )
  }
  for (const button of await page.locator(':is(.lead, .desks) .browse:visible').all()) {
    const target = page.locator('#' + (await button.getAttribute('aria-controls')))
    assert.ok(await target.isHidden())
    await button.click()
    assert.ok(await target.isVisible())
  }
  await checkHeadlines(page)
  const updates = page.locator('.away button.toggle')
  if (await updates.isVisible()) {
    const list = page.locator('#catch-up li:visible')
    const short = await list.count()
    await updates.click()
    assert.ok((await list.count()) > short)
    await updates.click()
    assert.equal(await list.count(), short)
  }
  const menu = page.getByRole('button', { name: 'All sections' })
  const panel = page.locator('#sections')
  await menu.click()
  const jumps = panel.locator('a[href^="#"]')
  assert.ok(
    await jumps.evaluateAll(
      (links) => links.length > 0 && links.every((a) => document.getElementById(a.hash.slice(1))),
    ),
  )
  const target = await jumps.last().getAttribute('href')
  await jumps.last().click()
  assert.ok(await panel.isHidden())
  await page.waitForFunction((hash) => {
    const rect = document.querySelector(hash).getBoundingClientRect()
    return (
      rect.top >= document.querySelector('header').getBoundingClientRect().bottom && rect.top < innerHeight
    )
  }, target)
  await menu.click()
  await page.keyboard.press('Escape')
  assert.ok(await panel.isHidden())
  await page.goto('/')
  assert.deepEqual(
    await page
      .locator('.mid .plate .drawn')
      .evaluateAll((charts) =>
        charts
          .filter((c) => c.clientWidth < 180 || c.scrollWidth > c.clientWidth + 2)
          .map((c) => c.innerText.slice(0, 40)),
      ),
    [],
    'charts keep their own row on compact story cards',
  )
  await page.goto('/method')
  await page.getByRole('button', { name: 'On this page' }).click()
  const topics = page.locator('#topics a')
  assert.deepEqual(
    await topics.evaluateAll((links) => links.map((a) => a.hash)),
    await page.locator('article h2').evaluateAll((headings) => headings.map((h) => '#' + h.id)),
  )
  await page.goto('/country')
  const rows = page.locator('main [data-text]:visible')
  const total = await rows.count()
  const field = page.locator('#filter')
  await page.getByRole('button', { name: 'Regions' }).click()
  assert.ok(await page.locator('#groups').isVisible())
  await field.fill('japan')
  assert.equal(await rows.count(), 1)
  await field.fill('zzzzzz')
  assert.equal(await rows.count(), 0)
  assert.ok(await page.getByText('No matches', { exact: true }).isVisible())
  await page.getByRole('button', { name: 'Show all' }).click()
  assert.equal(await rows.count(), total)
  for (const path of ['/ai', '/world']) {
    await page.goto(path)
    const frames = page.locator('.frame')
    assert.ok(await frames.count())
    for (const frame of await frames.all()) {
      const pane = frame.locator('.scroll')
      const over = () => pane.evaluate((el) => el.scrollWidth - el.clientWidth)
      assert.equal(await over(), 0, path + ' chart fits before enlargement')
      const enlarge = frame.getByLabel('Enlarge chart')
      await enlarge.check()
      assert.ok((await over()) > 0)
      await enlarge.uncheck()
      assert.equal(await over(), 0)
    }
  }
  await page.close()
}
// A report read here brings its outcome back once, and dismissing it is not reading it.
const followup = async () => {
  const page = await open({ viewport: { width: 1440, height: 900 } })
  await page.goto('/')
  const strip = page.locator('#followup')
  if (await strip.count()) {
    assert.ok(await strip.isHidden(), 'a new reader has nothing to follow up')
    const links = await page
      .locator('.turn .read a')
      .evaluateAll((nodes) => nodes.map((a) => a.getAttribute('href')))
    const href = links.find((link) => link.startsWith('/a/'))
    if (href) {
      await page.goto(href)
      await page.goto('/')
      assert.equal(await page.locator('.turn:visible').count(), 1)
      assert.equal(await page.locator('.turn:visible .read a').getAttribute('href'), href)
      const read = () => page.evaluate(() => localStorage.getItem('edition-read'))
      const before = await read()
      await page.getByRole('button', { name: 'Dismiss this follow-up' }).click()
      assert.equal(await read(), before, 'a dismissed follow-up is not a read report')
      await page.reload()
      assert.equal(await page.locator('.turn:visible').count(), 0)
    }
  }
  await page.close()
}
// A page change should leave the shared header exactly where the reader put it.
const navigation = async () => {
  const page = await open({
    viewport: { width: 390, height: 900 },
    colorScheme: 'light',
    reducedMotion: 'no-preference',
  })
  const positions = () =>
    page.evaluate(() =>
      ['header nav', '.bar ul'].map((selector) => Math.round(document.querySelector(selector).scrollLeft)),
    )
  await page.goto('/')
  await page.evaluate(async () => {
    await document.fonts.ready
    document.querySelector('header nav').scrollLeft = 245
    document.querySelector('.bar ul').scrollLeft = 120
  })
  const before = await positions()
  await page.locator('#theme').click()
  await page.locator('header a[href="/world"]').click()
  await page.waitForURL('**/world')
  // They are put back at the first layout, which on a busy machine comes after the address.
  const restored = async () => {
    for (let i = 0; i < 20 && String(await positions()) !== String(before); i++) await page.waitForTimeout(50)
    assert.deepEqual(await positions(), before)
  }
  await restored()
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  await page.locator('#theme').click()
  await page.goBack()
  await restored()
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light')
  await page.setViewportSize({ width: 930, height: 900 })
  assert.ok(
    await page.locator('header nav a').evaluateAll((links) =>
      links.every((link) => {
        const range = document.createRange()
        range.selectNodeContents(link)
        return range.getClientRects().length === 1
      }),
    ),
    'section labels stay on one line',
  )
  await page.goto('/data#brent')
  await page.locator('details[open] .full input').waitFor()
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior), 'auto')
  const top = await page
    .locator('details[open]')
    .first()
    .evaluate((row) => row.getBoundingClientRect().top)
  assert.ok(top >= 0 && top < 100, 'chart link lands at the selected row')
  await page.close()
}
// Test the resolved palette and the cascade. A local component rule can
// override the selected background even when the tokens themselves pass.
const colours = async () => {
  const page = await open({ viewport: { width: 390, height: 900 } })
  await page.goto('/atlas')
  assert.equal(
    await page.locator('.bar i.quiet').filter({ hasText: /^[+−]/ }).count(),
    0,
    'signed ticker changes stay visible',
  )
  for (const theme of ['light', 'dark']) {
    const problems = await page.evaluate((theme) => {
      document.documentElement.dataset.theme = theme
      const root = getComputedStyle(document.documentElement)
      const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
      const luminance = (color) => {
        ctx.fillStyle = color
        ctx.fillRect(0, 0, 1, 1)
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)
        const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
        return 0.2126 * linear(r / 255) + 0.7152 * linear(g / 255) + 0.0722 * linear(b / 255)
      }
      const issues = []
      const compare = (label, a, b, min) => {
        const x = luminance(a),
          y = luminance(b)
        const ratio = (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
        if (ratio < min) issues.push(label + ' ' + ratio.toFixed(2))
      }
      const get = (name) => root.getPropertyValue('--' + name).trim()
      for (const bg of ['paper', 'wash', 'selected']) {
        for (const fg of ['ink', 'soft', 'action', 'control', 'americas', 'asia', 'africa', 'europe']) {
          const min =
            fg === 'control' || (bg === 'selected' && !['ink', 'soft', 'action'].includes(fg)) ? 3 : 4.5
          if (!get(fg) || !get(bg)) issues.push('missing ' + fg + ' or ' + bg)
          else compare(fg + ' on ' + bg, get(fg), get(bg), min)
        }
      }
      compare('search match', get('ink'), get('match'), 4.5)
      for (const el of document.querySelectorAll('.pick label:has(:checked),.regions [aria-pressed=true]')) {
        const css = getComputedStyle(el)
        compare(el.textContent, css.color, css.backgroundColor, 4.5)
      }
      return issues
    }, theme)
    assert.deepEqual(problems, [], theme + ' colour contrast: ' + problems.join(', '))
  }
  for (const path of ['/atlas', '/world', '/charts']) {
    if (path !== '/atlas') await page.goto(path)
    const buttons = page.locator('.regions button')
    const plot = page.locator('[data-region]')
    const total = await plot.count()
    if (!total) continue
    for (const button of (await buttons.all()).slice(1)) {
      const region = await button.getAttribute('value')
      const matches = await page.locator('[data-region="' + region + '"]').count()
      await button.click()
      assert.equal(await button.getAttribute('aria-pressed'), 'true')
      const dimmed = page.locator('[data-region]:is([data-muted],[hidden])')
      assert.equal(await dimmed.count(), total - matches)
      assert.equal(await page.locator('[data-region="' + region + '"]:is([data-muted],[hidden])').count(), 0)
    }
    await buttons.first().click()
    assert.equal(await page.locator('[data-region]:is([data-muted],[hidden])').count(), 0)
  }
  await page.close()
}
const reading = async () => {
  const page = await open({ viewport: { width: 320, height: 800 } })
  await page.goto('/')
  const title = page.locator('.big .title').first()
  const size = () => title.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  const standard = await size()
  const toggle = page.getByRole('button', { name: 'Reading settings' })
  await toggle.click()
  await page.getByRole('radio', { name: 'Standard' }).press('ArrowRight')
  await page.getByRole('radio', { name: 'Serif', exact: true }).check()
  assert.ok((await size()) > standard)
  await page.keyboard.press('Escape')
  assert.ok(await page.locator('#reading').isHidden())
  await page.goto(await title.locator('a').getAttribute('href'))
  const copy = page.locator('.text > .first').first()
  assert.match(await copy.evaluate((el) => getComputedStyle(el).fontFamily), /Georgia/)
  await toggle.click()
  assert.ok(await page.getByRole('radio', { name: 'Large', exact: true }).isChecked())
  await page.getByRole('radio', { name: 'Larger' }).check()
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320)
  await page.goBack()
  assert.ok((await size()) > standard)
  if (server) {
    const faces = await page.evaluate(() =>
      [...document.fonts].filter((f) => f.family.includes('Schibsted')).map((f) => f.display),
    )
    assert.ok(
      faces.length && faces.every((display) => display === 'optional'),
      'keep the face used at first paint',
    )
  }
  await page.close()
}
// The archive is opt-in. Test failed downloads, keyboard navigation and a full-text match.
const archiveSearch = async () => {
  const page = await open({ viewport: { width: 390, height: 800 }, colorScheme: 'dark' })
  await page.goto('/')
  const archive = page.locator('#earlier')
  if (!(await archive.count())) return page.close()
  const query = page.locator('#query')
  const results = page.locator('#results a')
  const requests = []
  page.on('request', (request) => {
    if (request.url().includes('/earlier.json')) requests.push(request)
  })
  await page.getByRole('button', { name: 'Search this edition' }).click()
  await results.first().waitFor()
  await query.fill('example')
  assert.equal(requests.length, 0)
  await page.route('**/earlier.json*', (route) => route.abort(), { times: 1 })
  await archive.click()
  await page.locator('#retry').waitFor()
  assert.equal(await query.inputValue(), 'example')
  const response = page.waitForResponse((r) => r.url().includes('/earlier.json'))
  await page.locator('#retry').click()
  const earlier = await (await response).json()
  await query.clear()
  await results.first().waitFor()
  assert.equal(await results.count(), Math.min(30, earlier.length))
  if (earlier.length > 30) {
    await page.locator('#more').click()
    assert.equal(await results.count(), Math.min(60, earlier.length))
  }
  if (server) {
    const current = await page.locator('#headlines').evaluate((el) => JSON.parse(el.textContent))
    const links = [...current, ...earlier].map((story) => story.href)
    const published = readdirSync('dist/a')
      .filter((name) => name.endsWith('.html'))
      .map((name) => '/a/' + name.slice(0, -5))
    assert.deepEqual(links.sort(), published.sort(), 'every published article is searchable exactly once')
  }
  // Same-titled reports are ordered newest first.
  const report = earlier[0]
  await query.fill(report.text.split(/\s+/).slice(-8).join(' '))
  await page.locator('#results a[href="' + report.href + '"]').waitFor()
  await query.fill(report.title)
  assert.equal(await results.first().getAttribute('href'), report.href)
  await page.locator('#current').click()
  await archive.click()
  assert.equal(await query.inputValue(), report.title)
  assert.equal(requests.length, 2)
  await query.press('ArrowDown')
  assert.ok(await results.first().evaluate((link) => link === document.activeElement))
  await page.keyboard.press('ArrowUp')
  assert.ok(await query.evaluate((input) => input === document.activeElement))
  await query.press('Enter')
  await page.waitForURL('**' + report.href)
  assert.equal((await page.locator('h1').innerText()).trim(), report.title.trim())
  await page.close()
}
/** What a reader sets side by side: a country and a neighbour, two series, and every country on the map. */
const explore = async () => {
  const page = await open({ viewport: { width: 1280, height: 900 } })
  await page.goto('/')
  await page.keyboard.press('/')
  await page.locator('#query').fill('pakistan')
  const first = page.locator('#places a').first()
  await first.waitFor()
  assert.equal(await first.getAttribute('href'), '/country/PK', 'a country typed by name comes first')
  await page.keyboard.press('Enter')
  await page.waitForURL('**/country/PK')
  const beside = page.locator('[name=beside]')
  const other = await beside.nth(1).getAttribute('value')
  await beside.nth(1).check({ force: true })
  assert.equal(await page.locator('[data-go]').getAttribute('href'), '/country/' + other)
  assert.ok(await page.locator(`.other.on[data-cc="${other}"]`).count(), 'the chosen neighbour is marked')
  await page.goto('/data')
  const sides = page.locator('#compare select')
  const drawn = () =>
    page.locator('#compare .series-plot path').evaluateAll((all) => all.map((p) => p.getAttribute('d')))
  const before = await drawn()
  const choices = sides.first().locator('optgroup').first().locator('option')
  await choices.nth(1).waitFor({ state: 'attached' })
  const markets = await choices.evaluateAll((all) => all.slice(0, 2).map((o) => o.value))
  for (const [i, value] of markets.entries()) await sides.nth(i).selectOption(value)
  await page.waitForFunction(
    (was) => document.querySelector('#compare .series-plot path').getAttribute('d') !== was,
    before[0],
  )
  assert.ok(
    (await drawn()).every((d) => d && !d.includes('NaN')),
    'both series are drawn',
  )
  await page.goto('/atlas')
  await page.locator('.pick label:has(input[value="compare"])').click()
  await page.waitForFunction(
    () =>
      new Set([...document.querySelectorAll('#atlas path')].map((path) => getComputedStyle(path).fill)).size >
      4,
  )
  await page.close()
}
const use = async () => {
  const page = await open({ viewport: { width: 1280, height: 900 } })
  await page.goto('/')
  const search = page.getByRole('button', { name: 'Search this edition' })
  await page.route('**/search.json*', (route) => route.abort(), { times: 1 })
  await search.click()
  await page.locator('#limited').waitFor()
  await page.locator('#results a').first().waitFor()
  await page.keyboard.press('Escape')
  const response = page.waitForResponse((r) => r.url().includes('/search.json'))
  await search.click()
  const index = await (await response).json()
  await page.locator('#limited').waitFor({ state: 'hidden' })
  const [href, text] = Object.entries(index)[0]
  const query = page.locator('#query')
  await query.fill(text.split(/\s+/).slice(-8).reverse().join(' '))
  await page.locator('#results a[href="' + href + '"]:visible').waitFor()
  await query.fill('zzzz-unmatched-zzzz')
  await page.locator('#empty').waitFor()
  await query.clear()
  assert.equal(await page.locator('#results li:visible').count(), Object.keys(index).length)
  await page.keyboard.press('Escape')
  const before = await page.locator('html').getAttribute('data-theme')
  await page.locator('#theme').click()
  const groups = new Set()
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname
    if (path.startsWith('/series')) groups.add(path)
  })
  await page.goto('/markets')
  const heads = new Set()
  for (const inside of ['local', 'dollars'])
    for (const over of [1, 7, 30]) {
      await page.locator(`[name=in][value=${inside}]`).check({ force: true })
      await page.locator(`[name=over][value='${over}']`).check({ force: true })
      assert.equal(await page.locator('h1:visible').count(), 1, 'one table of stocks at a time')
      heads.add(await page.locator('h1:visible').locator('xpath=..').innerText())
    }
  assert.equal(heads.size, 6, 'each period and money has a table of its own')
  await page.goto('/data')
  assert.notEqual(await page.locator('html').getAttribute('data-theme'), before)

  await page.locator('#filter').fill('brent')
  await page.locator('summary:visible').first().click()
  await page.locator('details[open] .full svg').waitFor()
  assert.ok(!groups.has('/series.json'), 'opening a chart does not load every series')
  assert.ok(groups.size < (await page.locator('section:has(details[name])').count()))
  const slider = page.locator('.full input')
  await slider.press('Home')
  const dates = page.locator('.full select')
  const delta = page.locator('.full output')
  assert.equal(await delta.textContent(), '0.0%')
  await slider.press('ArrowRight')
  assert.equal(await dates.last().evaluate((el) => el.selectedIndex), 1)
  await dates.first().selectOption({ index: 1 })
  assert.equal(await delta.textContent(), '0.0%')
  await page.locator('.full .guide button').click()
  assert.equal(await dates.first().evaluate((el) => el.selectedIndex), 0)
  assert.equal(await slider.inputValue(), await slider.getAttribute('max'))
  const rect = await slider.boundingBox()
  await slider.click({ position: { x: rect.width / 2, y: rect.height / 2 } })
  const picked = Number(await slider.inputValue())
  assert.ok(picked > 0 && picked < Number(await slider.getAttribute('max')))
  assert.equal(await dates.last().evaluate((el) => el.selectedIndex), picked)
  await slider.press('Home')
  const value = await slider.getAttribute('aria-valuetext')
  assert.equal(await page.locator('.full tr').count(), 0)
  await page.locator('.full summary').click()
  await page.locator('.full tr').first().waitFor()
  assert.equal(
    await page
      .locator('.full tr:last-child td')
      .allTextContents()
      .then((c) => c.join(': ')),
    value,
  )
  const selected = await page.locator('details[open]').first().getAttribute('id')
  await page.goto('/data#' + encodeURIComponent(selected))
  await page.reload()
  await page.locator('details[open] .full svg').waitFor()
  // The market strip must also work on the data page itself, even when
  // a reader has filtered out the linked series and the hash is unchanged.
  await page.locator('#filter').fill('zzzzzz')
  await page.locator('.bar a[href="/data#brent"]').click()
  assert.equal(await page.locator('#filter').inputValue(), '')
  await page.locator('#brent[open] .full svg').waitFor()
  await page.goto('/world')
  await page.selectOption('#follow', 'NG')
  await page.locator('#b-NG.on').waitFor({ state: 'attached' })
  await page.selectOption('#side', 'child')
  await page.locator('#year').press('Home')
  await page.locator('#big', { hasText: '1990' }).waitFor()
  assert.equal(await page.locator('#year-label').textContent(), '1990')
  assert.equal(await page.locator('#bubbles .selected a').getAttribute('href'), '/country/NG')
  await page.locator('#b-NG circle').dispatchEvent('pointerover', { bubbles: true })
  assert.match(await page.locator('.tip').textContent(), /Nigeria, Africa: .*survive/)
  await page.locator('#play').click()
  await page.getByRole('button', { name: 'Stop', exact: true }).first().click()
  await page.locator('.guess button').first().click()
  await page.locator('.guess.told .verdict').first().waitFor()
  const line = page.locator('[data-line] input').first()
  await line.press('Home')
  await page.locator('[data-line] output:visible').first().waitFor()
  await page.goto('/atlas')
  await page.setViewportSize({ width: 390, height: 844 })
  const overflow = () => page.locator('.scroll:has(#atlas)').evaluate((el) => el.scrollWidth - el.clientWidth)
  assert.equal(await overflow(), 0, 'the whole map fits a phone')
  const zoom = page.getByLabel('Enlarge map')
  await zoom.check()
  assert.ok((await overflow()) > 0, 'readers can zoom in and pan the map')
  const newsGroups = page.locator('.on-news a[aria-controls]')
  const links = await page
    .locator('.on-news a:not([aria-controls]), dialog[id^="reports-"] a')
    .evaluateAll((nodes) => nodes.map((a) => a.getAttribute('href')))
  const mapped = stories.filter((s) => s.lat != null && s.lng != null).map((s) => '/a/' + s.slug)
  assert.deepEqual(links.sort(), mapped.sort(), 'all mapped stories remain reachable')
  if (await newsGroups.count()) {
    const group = newsGroups.first()
    const expected = Number(await group.locator('text').textContent())
    await group.click()
    const list = page.locator('dialog[open]')
    assert.equal(await list.locator('a').count(), expected)
    await list.getByRole('button', { name: 'Close' }).click()
    assert.equal(await list.count(), 0)
  }
  await zoom.uncheck()
  assert.equal(await overflow(), 0)
  for (const layer of ['news', 'told', 'hunger', 'nature', 'ships', 'war']) {
    await page.locator(`.pick label:has(input[value="${layer}"])`).click()
    if (layer === 'told' || layer === 'hunger') {
      const colours = await page
        .locator('#atlas path[data-region]')
        .evaluateAll((paths) => new Set(paths.map((path) => getComputedStyle(path).fill)).size)
      assert.ok(colours > 1, layer + ' shades countries')
    } else
      assert.ok(
        await page
          .locator('.on-' + layer)
          .first()
          .isVisible(),
        layer + ' marks are visible',
      )
  }
  assert.ok(await page.locator('.on-war circle').first().isVisible(), 'the fighting layer shows')
  await page.close()
}
try {
  assert.ok(stories.length, 'the feed has stories')
  if (process.argv.includes('--perf')) await measure(open)
  else
    await Promise.all([
      walk(320, 'light'),
      walk(768, 'dark'),
      ...(captures ? [walk(390, 'dark')] : []),
      walk(1440, 'light'),
      front(),
      navigation(),
      followup(),
      compact(),
      reading(),
      colours(),
      archiveSearch(),
      back(),
      use(),
      explore(),
    ])
} finally {
  await browser.close()
  await server?.stop()
}
if (faults.length) {
  console.error([...new Set(faults)].join('\n'))
  process.exit(1)
}
if (!process.argv.includes('--perf')) console.log(`${paths.length} pages sound at all tested widths.`)
