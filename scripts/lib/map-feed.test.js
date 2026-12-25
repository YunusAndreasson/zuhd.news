// The event rail: its refresh control, and the read state that greys a row.
//
// `_map/feed.ts` and `_map/read-state.ts` are DOM-only, so they are bundled and
// driven on their own against jsdom — the same arrangement `map-sheet.test.js`
// uses, and for the same reason: none of this needs MapLibre.

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { bundleIsland, bundleIslands, scratchDir } from './island-bundle.js'
import { PRINTED_ROWS, printedFeed } from '../build/printed-feed.js'

const dir = scratchDir('map-feed')
const bundlePath = await bundleIslands(
  dir,
  [
    'public/islands/_map/feed.ts',
    'public/islands/_map/read-state.ts',
    'public/islands/_map/timeline.ts',
    'public/islands/_map/switcher.ts',
  ],
  'feed.mjs',
)

const setupDom = () => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://zuhd.news/' })
  const store = new Map()
  Object.defineProperty(dom.window, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
      clear: () => store.clear(),
    },
  })
  dom.window.matchMedia = () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  })
  for (const k of ['window', 'document', 'HTMLElement', 'Node', 'matchMedia', 'localStorage', 'self']) {
    globalThis[k] = k === 'self' ? dom.window : dom.window[k]
  }
  globalThis.clearTimeout = dom.window.clearTimeout.bind(dom.window)
  return { dom, store }
}

const point = (slug, t = Date.now()) => ({
  slug,
  title: `Story ${slug}`,
  cat: 'politics',
  loc: 'Somewhere',
  t,
  lat: 0,
  lng: 0,
})

// --- read state ------------------------------------------------------------

test('the read record is local, bounded, and survives a reload', async () => {
  const { store } = setupDom()
  const { createReadState } = await import(bundlePath)

  const a = createReadState()
  assert.equal(a.has('one'), false)
  assert.equal(a.mark('one'), true, 'marking returns whether it changed anything')
  assert.equal(a.mark('one'), false, 'marking twice is not a change')
  assert.equal(a.has('one'), true)

  // A second instance reads what the first wrote — this is what makes the
  // greying survive a page load, which is the entire point of it.
  assert.equal(createReadState().has('one'), true)

  // It lives in exactly one key, and that key holds slugs and nothing else. If
  // this ever grows a timestamp or a count it becomes a behavioural record
  // rather than a list of what has been seen.
  assert.deepEqual([...store.keys()], ['zuhd:read'])
  assert.deepEqual(JSON.parse(store.get('zuhd:read')), ['one'])

  a.clear()
  assert.equal(a.has('one'), false)
})

test('the read record drops its oldest entries rather than growing forever', async () => {
  setupDom()
  const { createReadState } = await import(bundlePath)
  const s = createReadState()
  for (let i = 0; i < 700; i++) s.mark(`slug-${i}`)
  assert.equal(s.size(), 600, 'capped')
  assert.equal(s.has('slug-0'), false, 'the oldest went first')
  assert.equal(s.has('slug-699'), true, 'the newest is kept')
})

test('storage being unavailable costs the greying, not the rail', async () => {
  const { dom } = setupDom()
  Object.defineProperty(dom.window, 'localStorage', {
    configurable: true,
    get() {
      // Safari with cookies disabled throws on access rather than returning
      // null. The map must not care.
      throw new Error('blocked')
    },
  })
  globalThis.localStorage = undefined
  const { createReadState } = await import(bundlePath)
  const s = createReadState()
  assert.doesNotThrow(() => s.mark('one'))
  assert.equal(s.has('one'), true, 'still works for this session, just not beyond it')
})

// --- the rail --------------------------------------------------------------

test('a read story is greyed in two channels and said in words', async () => {
  setupDom()
  const { createFeed } = await import(bundlePath)
  const read = new Set(['seen'])
  const feed = createFeed({
    onSelect() {},
    onHover() {},
    isRead: (slug) => read.has(slug),
  })
  feed.setItems([point('seen'), point('fresh')], Date.now())

  const seen = feed.element.querySelector('[data-slug="seen"]')
  const fresh = feed.element.querySelector('[data-slug="fresh"]')
  assert.ok(seen.classList.contains('is-read'))
  assert.ok(!fresh.classList.contains('is-read'))

  // Colour alone would leave this invisible to anyone who cannot separate two
  // greys, and inaudible to anyone listening to the page. The dot carries the
  // category as `--cat` so the stylesheet can hollow it without naming a hue,
  // and the row says "read" out loud.
  assert.equal(seen.querySelector('.map-feed-dot').style.getPropertyValue('--cat'), '#e77b60')
  assert.match(seen.querySelector('.sr-only').textContent, /read/i)
  assert.equal(fresh.querySelector('.sr-only'), null)

  // Marking after the fact does the same thing, without a rebuild.
  feed.setRead('fresh')
  assert.ok(fresh.classList.contains('is-read'))
  assert.match(fresh.querySelector('.sr-only').textContent, /read/i)

  // And it cannot stack: marking twice must not append a second announcement.
  feed.setRead('fresh')
  assert.equal(fresh.querySelectorAll('.sr-only').length, 1)
})

test('a row is its headline and its place, with no sentence between them', async () => {
  setupDom()
  const { createFeed } = await import(bundlePath)
  const feed = createFeed({ onSelect() {}, onHover() {}, isRead: (slug) => slug === 'seen' })
  const now = Date.now()
  // `map.json` still carries each story's opening sentence as `h`; the rail
  // printed it under every headline until the reader asked for titles only.
  const hooked = { ...point('hooked', now), h: 'Police pulled the founder off a plane.' }
  const seen = { ...point('seen', now - 1000), h: 'Fighting killed 63 people in 24 hours.' }
  const bare = point('bare', now - 2000)
  feed.setItems([hooked, seen, bare], now)

  for (const slug of ['hooked', 'seen', 'bare']) {
    const row = feed.element.querySelector(`[data-slug="${slug}"]`)
    // A read row also carries its `.sr-only` word, after the two.
    assert.deepEqual(
      [...row.querySelector('.map-feed-body').children].slice(0, 2).map((n) => n.className),
      ['map-feed-title', 'map-feed-meta'],
      `${slug}: title, then place`,
    )
    assert.equal(row.querySelector('.map-feed-sub'), null)
    assert.doesNotMatch(row.textContent, /Police|Fighting/)
  }
})

test('a read story is greyed, never hidden or reordered', async () => {
  setupDom()
  const { createFeed } = await import(bundlePath)
  const feed = createFeed({ onSelect() {}, onHover() {}, isRead: () => true })
  const now = Date.now()
  feed.setItems([point('a', now), point('b', now - 1000), point('c', now - 2000)], now)

  // The rail captions the map. Dropping or demoting a story the reader has seen
  // would leave a beacon on the map with no row to match it.
  const order = [...feed.element.querySelectorAll('.map-feed-item')].map((li) => li.dataset.slug)
  assert.deepEqual(order, ['a', 'b', 'c'])
  assert.match(feed.element.querySelector('.map-feed-count').textContent, /3 stories/)
})

test('the refresh control is a sibling of the handle, not a child of it', async () => {
  setupDom()
  const { createFeed } = await import(bundlePath)
  let presses = 0
  const feed = createFeed({ onSelect() {}, onHover() {}, onRefresh: () => presses++ })

  // A <button> inside a <button> is invalid, and browsers resolve it by
  // dropping the inner one — which would have left refresh unclickable on the
  // phone layout, the one place the handle is a button at all.
  const refresh = feed.element.querySelector('.map-feed-refresh')
  assert.ok(refresh, 'refresh control exists')
  assert.equal(refresh.closest('button'), refresh, 'it is not nested inside another button')
  assert.equal(feed.element.querySelector('.map-feed-head').tagName, 'DIV')

  refresh.click()
  assert.equal(presses, 1)
})

test('refresh shows new stories or errors and resets silently on zero', async () => {
  setupDom()
  const { createFeed } = await import(bundlePath)
  let presses = 0
  const feed = createFeed({ onSelect() {}, onHover() {}, onRefresh: () => presses++ })
  const refresh = feed.element.querySelector('.map-feed-refresh')
  const label = () => feed.element.querySelector('.map-feed-refresh-label').textContent

  assert.equal(label(), 'Refresh')

  feed.setRefreshState('busy')
  assert.equal(refresh.getAttribute('aria-disabled'), 'true', 'a second press cannot land mid-flight')
  assert.equal(refresh.disabled, false, 'never `disabled`, which drops the focus to <body>')
  refresh.click()
  assert.equal(presses, 0, 'a press mid-flight does nothing')
  assert.ok(refresh.classList.contains('is-busy'))

  // The answer most presses deserve, and the one a spinner alone never gives:
  // without it, "found nothing" and "failed" look identical.
  feed.setRefreshState(0)
  assert.equal(refresh.getAttribute('aria-disabled'), 'false')
  assert.equal(label(), 'Refresh')

  feed.setRefreshState(3)
  assert.equal(label(), '+3 new')

  feed.setRefreshState('error')
  assert.equal(label(), 'Try again')
})

test('an empty list distinguishes zero matches from a failed load', async () => {
  setupDom()
  const { createFeed } = await import(bundlePath)
  const feed = createFeed({ onSelect() {}, onHover() {} })
  const empty = () => feed.element.querySelector('.map-feed-empty')?.textContent ?? ''
  const count = () => feed.element.querySelector('.map-feed-count').textContent

  feed.setItems([], Date.now())
  assert.equal(empty(), 'No matching stories')
  assert.equal(count(), '0 stories')

  feed.setLoadFailed(true)
  feed.setItems([], Date.now())
  assert.equal(empty(), 'Stories unavailable')
  assert.equal(count(), 'Stories unavailable')

  feed.setLoadFailed(false)
  feed.setItems([point('a')], Date.now())
  assert.equal(empty(), '')
})

// --- the keyboard: one Tab stop, the arrows, focus as hover ----------------

const key = (dom, target, k) =>
  target.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))

test('the list is one Tab stop, and the arrows walk it', async () => {
  const { dom } = setupDom()
  const { createFeed } = await import(bundlePath)
  const hovers = []
  const feed = createFeed({ onSelect() {}, onHover: (p) => hovers.push(p?.slug ?? null) })
  document.body.append(feed.element)
  const now = Date.now()
  feed.setItems([point('a', now), point('b', now - 1000), point('c', now - 2000), point('d', now - 3000)], now)

  const stops = () => [...feed.element.querySelectorAll('.map-feed-title')].filter((a) => a.tabIndex === 0)
  // 120 headlines were 120 Tab stops, between the map and the range chips.
  assert.deepEqual(stops().map((a) => a.closest('li').dataset.slug), ['a'], 'one stop, the first row')

  const focused = () => document.activeElement?.closest('.map-feed-item')?.getAttribute('data-slug')
  stops()[0].focus()
  assert.equal(focused(), 'a')
  assert.deepEqual(hovers, ['a'], 'a focused row lights its place, as hover does')

  key(dom, document.activeElement, 'ArrowDown')
  key(dom, document.activeElement, 'j')
  assert.equal(focused(), 'c')
  key(dom, document.activeElement, 'k')
  assert.equal(focused(), 'b')
  key(dom, document.activeElement, 'End')
  assert.equal(focused(), 'd')
  key(dom, document.activeElement, 'ArrowDown')
  assert.equal(focused(), 'd', 'the last row holds')
  key(dom, document.activeElement, 'Home')
  assert.equal(focused(), 'a')
  key(dom, document.activeElement, 'ArrowUp')
  assert.equal(focused(), 'a', 'the first row holds')
  assert.deepEqual(hovers, ['a', 'b', 'c', 'b', 'd', 'a'])

  // The stop follows the focus, so Tab back into the list lands where it left.
  key(dom, document.activeElement, 'ArrowDown')
  assert.deepEqual(stops().map((a) => a.closest('li').dataset.slug), ['b'])

  // Leaving the list puts the place out.
  const outside = document.createElement('button')
  document.body.append(outside)
  outside.focus()
  assert.equal(hovers.at(-1), null)

  // A rebuild keeps the stop on that row, and on the first when the row goes.
  feed.setItems([point('a', now), point('b', now - 1000), point('c', now - 2000)], now)
  assert.deepEqual(stops().map((a) => a.closest('li').dataset.slug), ['b'])
  feed.setItems([point('c', now - 2000), point('e', now - 4000)], now)
  assert.deepEqual(stops().map((a) => a.closest('li').dataset.slug), ['c'])
})

test('a row whose card charts a series prints its move on the meta line', async () => {
  setupDom()
  const { createFeed } = await import(bundlePath)
  const feed = createFeed({ onSelect() {}, onHover() {} })
  const now = Date.now()
  feed.setItems(
    [
      { ...point('strait', now), loc: 'Tehran', f: { l: 'Hormuz', m: -46.52 } },
      { ...point('rate', now - 1000), f: { l: 'Fed target rate', m: 0.25, u: 'pts' } },
      point('plain', now - 2000),
    ],
    now,
  )
  const fig = (slug) => feed.element.querySelector(`[data-slug="${slug}"] .map-feed-fig`)
  assert.match(feed.element.querySelector('[data-slug="strait"] .map-feed-meta').textContent, /^Tehran · .+ · Hormuz \u221246\.5%$/)
  assert.ok(fig('strait').classList.contains('is-neg'))
  assert.equal(fig('rate').textContent, ' · Fed target rate +0.25 pts')
  assert.ok(fig('rate').classList.contains('is-pos'))
  assert.equal(fig('plain'), null)

  // The age moves with the scrub head; the figure stays.
  feed.setItems([{ ...point('strait', now), loc: 'Tehran', f: { l: 'Hormuz', m: -46.52 } }], now + 7_200_000)
  assert.match(feed.element.querySelector('[data-slug="strait"] .map-feed-meta').textContent, /2h ago · Hormuz/)
})

test('a row draws its series where the map ships one, and only there', async () => {
  setupDom()
  const { createFeed } = await import(bundlePath)
  const feed = createFeed({ onSelect() {}, onHover() {} })
  const now = Date.now()
  feed.setItems(
    [
      { ...point('drawn', now), loc: 'Moscow', f: { l: 'Russian ruble', m: 0.89, s: [27, 0, 45, 99, 57] } },
      { ...point('figure', now - 1000), loc: 'Tehran', f: { l: 'Hormuz', m: -46.52 } },
      { ...point('big', now - 2000), b: 1 },
      point('plain', now - 3000),
    ],
    now,
  )
  const row = (slug) => feed.element.querySelector(`[data-slug="${slug}"]`)
  // The line sits between the series' name and its move, and adds no words.
  assert.match(row('drawn').querySelector('.map-feed-meta').textContent, /^Moscow · .+ · Russian ruble \+0\.9%$/)
  assert.ok(row('drawn').querySelector('.map-feed-line .spark-line'))
  assert.equal(row('drawn').querySelector('.spark-area'), null, 'at this size a fill is a smudge')
  // A payload from before `s` prints the figure as it did.
  assert.equal(row('figure').querySelector('.map-feed-line'), null)
  assert.match(row('figure').querySelector('.map-feed-meta').textContent, /Hormuz −46\.5%$/)
  // The day's most covered stories, and nobody else, are set larger.
  assert.deepEqual(
    [...feed.element.querySelectorAll('.is-wide')].map((li) => li.dataset.slug),
    ['big'],
  )
})

// --- the rail the page is printed with -------------------------------------

/** The page's own rail in a document, and the points it was printed from. */
const printPage = (points) => {
  document.body.innerHTML = printedFeed(points, () => '#e77b60')
  return document.querySelector('.map-feed')
}

test('the printed rows are the rows the rail writes, so taking over moves nothing', async () => {
  setupDom()
  const { createFeed } = await import(bundlePath)
  const now = Date.now()
  const points = [{ ...point('a', now - 3_600_000), b: 1 }, { ...point('b', now - 7_200_000), title: 'Rock & <Roll>' }, point('c', now - 3 * 86_400_000)]
  const shape = (rail) =>
    [...rail.querySelectorAll('.map-feed-list > li')].map((li) => {
      const copy = li.cloneNode(true)
      for (const el of copy.querySelectorAll('time')) el.replaceWith(el.textContent)
      for (const el of copy.querySelectorAll('a')) el.removeAttribute('tabindex')
      copy.normalize()
      // What the reader's clock decides, and the printed page cannot know.
      if (copy.matches('.map-feed-day')) copy.textContent = ''
      const when = copy.querySelector('.map-feed-when')
      if (when) when.textContent = when.textContent.split(' · ')[0]
      return copy.outerHTML.replace(/;?"/g, '"')
    })
  const printed = shape(printPage(points))
  const live = createFeed({ onSelect() {}, onHover() {} })
  live.setItems(points, now)
  assert.deepEqual(printed, shape(live.element))
})

test('the printed rail stops where the live one can carry on', () => {
  setupDom()
  const now = Date.now()
  const rail = printPage(Array.from({ length: PRINTED_ROWS + 20 }, (_, i) => point(`s${i}`, now - i * 60_000)))
  const rows = rail.querySelectorAll('.map-feed-item')
  assert.equal(rows.length, PRINTED_ROWS)
  assert.equal(rows[0].getAttribute('data-slug'), 's0', 'newest first')
})

test('the rail takes the printed list over in place, and keeps it until it has stories', async () => {
  setupDom()
  const { createFeed } = await import(bundlePath)
  const now = Date.now()
  const points = [point('a', now), point('b', now - 60_000)]
  const rail = printPage(points)
  const list = rail.querySelector('ol')
  const feed = createFeed({ onSelect() {}, onHover() {}, printed: rail })
  assert.equal(feed.element, rail)
  assert.equal(document.querySelector('#stories'), list, 'the skip link’s target never leaves the page')
  assert.deepEqual([...rail.children].map((n) => n.className), ['map-feed-head', 'map-feed-filters', 'map-feed-list'])
  assert.ok(rail.querySelector('.map-feed-refresh'), 'the live head replaced the blank one')

  // Nothing has landed, or the fetch failed: links to stories beat an apology.
  feed.setLoadFailed(true)
  feed.setItems([], now)
  assert.equal(rail.querySelectorAll('.map-feed-item').length, 2)
  assert.equal(rail.querySelector('.map-feed-empty'), null)

  const link = /** @type {HTMLElement} */ (rail.querySelector('[data-slug="b"] a'))
  link.focus()
  feed.setLoadFailed(false)
  feed.setItems([point('new', now + 1), ...points], now)
  assert.deepEqual([...rail.querySelectorAll('.map-feed-item')].map((li) => li.getAttribute('data-slug')), ['new', 'a', 'b'])
  assert.equal(document.activeElement?.closest('.map-feed-item')?.getAttribute('data-slug'), 'b', 'the reader’s row keeps the focus')
  // From here an empty slice is the reader's filter, and says so.
  feed.setItems([], now)
  assert.equal(rail.querySelector('.map-feed-empty').textContent, 'No matching stories')
})

test('filters that leave nothing say so, even pressed before the stories landed', async () => {
  setupDom()
  const { createFeed } = await import(bundlePath)
  const now = Date.now()
  const rail = printPage([point('a', now), point('b', now - 60_000)])
  const feed = createFeed({ onSelect() {}, onHover() {}, printed: rail })
  feed.setItems([], now)
  assert.equal(rail.querySelectorAll('.map-feed-item').length, 2, 'nothing has landed')
  feed.setLoadFailed(false)
  feed.setItems([], now)
  assert.equal(rail.querySelectorAll('.map-feed-item').length, 0)
  assert.equal(rail.querySelector('.map-feed-empty').textContent, 'No matching stories')
})

test('scrubbing back moves only the rows that come and go', async () => {
  const { dom } = setupDom()
  const { createFeed } = await import(bundlePath)
  const now = Date.now()
  const all = Array.from({ length: 60 }, (_, i) => point(`s${i}`, now - i * 3_600_000))
  const feed = createFeed({ onSelect() {}, onHover() {} })
  feed.setItems(all.slice(0, 40), now)
  let moves = 0
  const insert = dom.window.Node.prototype.insertBefore
  dom.window.Node.prototype.insertBefore = function (...a) {
    moves++
    return insert.apply(this, a)
  }
  feed.setItems(all.slice(2, 42), now)
  dom.window.Node.prototype.insertBefore = insert
  assert.ok(moves <= 4, `${moves} rows moved for two gone and two come`)
})

// --- the quick switcher's ranking ------------------------------------------

test('the switcher ranks a name that starts with the query first, and folds accents', async () => {
  setupDom()
  const { rankItems } = await import(bundlePath)
  const item = (kind, label, sub) => ({ kind, label, sub, run() {} })
  const items = [
    item('story', 'Bahrain Reports Iranian Strike', 'Manama'),
    item('story', 'Iran Says Tankers Hit Mines', 'Tehran'),
    item('story', 'Talks in Doha', 'Iranshahr'),
    item('country', 'Iran'),
    item('country', 'Türkiye'),
    item('country', 'Turkmenistan'),
    item('data', 'Metals'),
  ]
  const labels = (q) => rankItems(items, q).map((r) => r.item.label)
  assert.deepEqual(labels('iran'), [
    'Iran Says Tankers Hit Mines',
    'Bahrain Reports Iranian Strike',
    'Talks in Doha',
    'Iran',
  ])
  assert.deepEqual(labels('turk'), ['Türkiye', 'Turkmenistan'])
  const hit = rankItems(items, 'iran')[1].hit
  assert.deepEqual(hit, { at: 16, length: 4 }, 'the highlight is where the match is in the printed name')
  assert.deepEqual(labels('zzz'), [])
  assert.deepEqual(labels(''), ['Bahrain Reports Iranian Strike', 'Iran Says Tankers Hit Mines', 'Talks in Doha'])
})

// --- the scrubber's live edge ----------------------------------------------

test('a fresh scrubber knows it is live before anyone touches it', async () => {
  // The bug this pins, found by driving the real map. The island used to keep
  // its own `timelineLive` flag, written only from the scrubber's `onChange` —
  // which fires on a gesture and nothing else. So on a page nobody had scrubbed
  // yet, the flag was an assumption, and refresh read it as "the reader has
  // scrubbed away", declined to follow the new window, and left the new stories
  // outside the visible slice. The button reported "+1 new" over a rail that
  // did not contain it, which is the worst kind of wrong: it looked like it
  // worked.
  setupDom()
  const { createTimeline } = await import(bundlePath)
  const end = Date.UTC(2026, 6, 25, 21, 15)
  const start = end - 14 * 86_400_000

  const fresh = createTimeline({ start, end, onChange() {} })
  assert.equal(fresh.isLive(), true, 'a new scrubber is at the live edge')

  // And the other half: rebuilt with a held position, it reports scrubbed — so
  // a refresh leaves a reader who *has* scrubbed exactly where they were.
  const held = createTimeline({
    start,
    end,
    value: end - 3 * 86_400_000,
    onChange() {},
  })
  assert.equal(held.isLive(), false, 'a restored position is not the live edge')

  // A held position from an older window can sit before the new start once the
  // fortnight rolls forward; it clamps into the rail rather than going negative.
  const stale = createTimeline({ start, end, value: start - 5 * 86_400_000, onChange() {} })
  assert.equal(stale.isLive(), false)
})

test('an age is worded as the page and the app word it', async () => {
  const { relativeTime } = await import(await bundleIsland(dir, 'public/islands/_map/format.ts', 'format-ago.mjs'))
  // The page's own script, so the two cannot part again: `25h ago` on the map
  // stood over `1d ago` on the story it opened.
  const loader = readFileSync(new URL('../../public/island-loader.js', import.meta.url), 'utf8')
  const page = loader.match(/min < 1 \? [\s\S]*?d ago`/)?.[0]
  assert.ok(page, 'the loader words an age')
  const worded = new Function('min', `return ${page}`)
  for (const min of [0, 0.9, 1, 59, 60, 119, 1439, 1440, 1500, 2879, 10_080, 40_000]) {
    assert.equal(relativeTime(0, min * 60_000), worded(Math.floor(min)), `${min} minutes`)
  }
})

// --- the phone's drawer ----------------------------------------------------

/** A phone's `matchMedia`, turned on its side by `turn`. */
const phoneFeed = async (sideways = false) => {
  const { dom } = setupDom()
  const screen = { sideways }
  const match = (q) => ({
    get matches() {
      return q.includes('max-height') ? screen.sideways : q.includes('max-width')
    },
    addEventListener() {},
    removeEventListener() {},
  })
  globalThis.matchMedia = dom.window.matchMedia = /** @type {any} */ (match)
  const { createFeed } = await import(bundlePath)
  const toggles = []
  const feed = createFeed({ onSelect() {}, onHover() {}, onRefresh() {}, onToggle: (flying) => toggles.push(flying) })
  dom.window.document.body.append(feed.element)
  const at = () =>
    feed.element.classList.contains('is-open') ? 'open' : feed.element.classList.contains('is-closed') ? 'closed' : 'peek'
  const press = (sel) => feed.element.querySelector(sel).click()
  const pull = (by) => {
    const head = feed.element.querySelector('.map-feed-head')
    for (const [type, y] of [['pointerdown', 100], ['pointermove', 100 + by], ['pointerup', 100 + by]]) {
      const e = new dom.window.MouseEvent(type, { bubbles: true, clientY: y })
      Object.defineProperty(e, 'isPrimary', { value: true })
      head.dispatchEvent(e)
    }
  }
  return { feed, at, press, pull, toggles, turn: (to) => (screen.sideways = to) }
}

test('a phone opens on the headlines, and the bar takes the drawer up and down', async () => {
  const { feed, at, press, pull } = await phoneFeed()
  assert.equal(at(), 'peek')
  press('.map-feed-disclosure')
  assert.equal(at(), 'open')
  assert.equal(feed.element.querySelector('.map-feed-disclosure').getAttribute('aria-expanded'), 'true')
  press('.map-feed-disclosure')
  assert.equal(at(), 'peek')
  press('.map-feed-period')
  assert.equal(at(), 'closed')
  pull(-60)
  assert.equal(at(), 'peek')
  pull(-60)
  assert.equal(at(), 'open')
  pull(60)
  assert.equal(at(), 'peek')
  pull(10)
  assert.equal(at(), 'peek', 'a press that slips is no pull')
})

test('a pull that ends on a button of the bar does not press it', async () => {
  const { at, press, pull } = await phoneFeed()
  pull(-60)
  press('.map-feed-disclosure')
  assert.equal(at(), 'open')
  press('.map-feed-disclosure')
  assert.equal(at(), 'peek', 'and the next press is a press')
})

test('a card gets the map, and gives the headlines back only if it took them', async () => {
  const { feed, at, press, toggles } = await phoneFeed()
  feed.stepAside()
  assert.equal(at(), 'closed')
  assert.deepEqual(toggles, [true], 'the flight carries the padding')
  feed.comeBack()
  assert.equal(at(), 'peek')
  press('.map-feed-period')
  feed.stepAside()
  feed.comeBack()
  assert.equal(at(), 'closed', 'the reader had put them away')
})

test('the shut list keeps its place for when it rises', async () => {
  const { feed } = await phoneFeed()
  feed.setItems([point('a', Date.now()), point('b', Date.now() - 1000)], Date.now())
  const list = feed.element.querySelector('ol')
  // Shut, the list still has its foot's padding, and the row is far below it.
  Object.defineProperty(list, 'clientHeight', { value: 14 })
  list.getBoundingClientRect = () => ({ top: 0, bottom: 14 })
  feed.element.querySelector('[data-slug="b"]').getBoundingClientRect = () => ({ top: 60, bottom: 120 })
  feed.stepAside()
  feed.highlight('b')
  assert.equal(list.scrollTop, 0)
})

test('a phone on its side has no peek, and gets it back upright', async () => {
  const { feed, at, press, turn } = await phoneFeed(true)
  assert.equal(at(), 'closed')
  press('.map-feed-disclosure')
  assert.equal(at(), 'open')
  press('.map-feed-disclosure')
  assert.equal(at(), 'closed')
  feed.setDrawer('peek')
  assert.equal(at(), 'closed')
  turn(false)
  feed.comeBack(true, true)
  assert.equal(at(), 'peek')
  turn(true)
  feed.comeBack(true, true)
  assert.equal(at(), 'closed')
})

test('the bar says what stretch the headlines are of', async () => {
  const { feed } = await phoneFeed()
  feed.setPeriod('Past 3 days')
  assert.equal(feed.element.querySelector('.map-feed-period').textContent, 'Past 3 days')
})
