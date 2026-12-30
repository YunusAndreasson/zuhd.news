// The left event rail.
//
// A map alone tells you where but never what; every operational display worth
// copying pairs the map with a running list. This is also what brings a
// reading surface back to the homepage after the old split-pane reader was
// retired — the list is scannable on its own, and each row is a link.

import { APP_ANDROID, APP_IOS } from '@shared/share'
import { appPlatform } from '../_app-prompt'
import { pointsChange, signedPct } from '@shared/chart/series'
import { NARROW_PX, type MapPoint } from './types'
import { CATEGORY_COLOUR, FALLBACK_CATEGORY_COLOUR } from './style'
import { MAKKAH_TZ, relativeTime, zoneOffset } from './format'
import { sparkline } from '../_spark'

export interface Feed {
  element: HTMLElement
  /**
   * Where the category filters go.
   *
   * They used to sit in the instrument rail, under a `stories` heading, between
   * the readings and the layers. That put the one control on the page that
   * decides *which stories exist* two panes away from the list of them — and in
   * a column whose every other member is a fact about the world rather than a
   * choice about the news. Here it sits directly over the list it filters and
   * beside the map beacons it filters, which is the whole of the argument.
   *
   * A host owned by the feed rather than an element the island inserts, because
   * the position matters: **outside the scrolling `<ol>` and under the head**,
   * so the filters do not scroll away from the rows they are acting on.
   */
  filterHost: HTMLElement
  setItems(points: MapPoint[], now: number): void
  /** Scrolls to and marks a row, e.g. when its marker is clicked on the map. */
  highlight(slug: string | null): void
  /** Grey a row out without rebuilding the list. */
  setRead(slug: string): void
  /** Give the focus back to a row, when a card opened from it closes. */
  focusRow(slug: string): void
  /**
   * Put the focus on the list: its last focused row, else its first. What a
   * reader who jumps to the stories lands on.
   */
  focusList(): void
  /**
   * What the refresh control is doing. `idle` restores the button; `busy`
   * disables it; positive counts briefly show how many stories arrived.
   */
  setRefreshState(state: 'idle' | 'busy' | 'error' | number): void
  /**
   * The stories themselves never arrived, so an empty list says that and not
   * that a filter emptied it. Takes effect at the next `setItems`.
   */
  setLoadFailed(failed: boolean): void
  /** Phone layout only: whether the list has the screen. A desktop's is a column. */
  isExpanded(): boolean
  /**
   * Phone layout only. Slides the drawer, or with `instant` leaves it at its
   * final height before this returns, for a caller about to measure or to fly.
   */
  setDrawer(to: Drawer, instant?: boolean): void
  /**
   * Phone layout only. Down to its bar while a card has the map, at once: the
   * card needs the room, and the flight to it needs the map's final size.
   */
  stepAside(): void
  /**
   * Back to the headlines, if it was not the reader who put them away; and on a
   * screen turned on its side, away with them. `flying` as `onToggle` has it.
   */
  comeBack(flying?: boolean, instant?: boolean): void
  /** What stretch of time the list holds, for the phone's bar. */
  setPeriod(text: string): void
  destroy(): void
}

/**
 * Where the phone's drawer stands: `peek` holds the newest headlines under the
 * globe and is where the page opens, `closed` is its bar, with the timeline and
 * the markets in the room it leaves, and `open` is the whole list.
 */
export type Drawer = 'closed' | 'peek' | 'open'

export interface FeedOptions {
  /** `keyboard`: pressed with Enter, so the card should take the focus. */
  onSelect: (point: MapPoint, keyboard: boolean) => void
  onHover: (point: MapPoint | null) => void
  /**
   * The drawer is going to a new height, and the layout already says which.
   * `flying`: the camera is about to move on its own account.
   */
  onToggle?: (flying: boolean) => void
  /** The refresh control was pressed. */
  onRefresh?: () => void
  /** Has this reader already opened the story? Drives the greyed-out state. */
  isRead?: (slug: string) => boolean
  /** The quick switcher's affordance was pressed. No option, no affordance. */
  onSearch?: () => void
  /** The rail the page was printed with (`scripts/build/printed-feed.js`), to
   *  take over where it stands: its scroll and its focus are the reader's. */
  printed?: HTMLElement | null
}

/** A row's figure as its card states it (`sparkMove`), from what `map.json` carries of it. */
export const figureText = (f: NonNullable<MapPoint['f']>): string =>
  f.t ?? (f.u === 'pts' ? pointsChange(f.m, f.p ?? 2).text : signedPct(f.m))

/** `⌘K` where the reader's keyboard has a Command key, `Ctrl K` elsewhere. */
export const switcherKeys = (): string =>
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '\u2318K' : 'Ctrl K'

const MAX_ROWS = 120

export function createFeed(opts: FeedOptions): Feed {
  const root = opts.printed ?? document.createElement('aside')
  root.className = 'map-feed'
  root.setAttribute('aria-label', 'Latest stories')

  const count = document.createElement('span')
  count.className = 'map-feed-count sr-only'
  // Changing a range or a category rewrites the map and this number, and
  // says nothing out loud. Announcing the new count is the one piece of
  // feedback that confirms the control did anything at all.
  count.setAttribute('aria-live', 'polite')
  count.setAttribute('aria-atomic', 'true')

  const list = root.querySelector('ol') ?? document.createElement('ol')
  /** Printed rows are standing in: the rail has yet to be given a story. */
  let standIn = list.childElementCount > 0
  list.className = 'map-feed-list'
  // The skip link's target (`templates/index.html`): the rail is after the
  // map's controls and the instrument rail in the tab order. The list, not the
  // rail, so the next Tab is a story and not the rail's refresh and filters.
  list.id = 'stories'
  list.tabIndex = -1

  // The store link and story drawer are separate targets in the phone bar.
  const app = document.createElement('a')
  app.className = 'map-feed-app'
  app.textContent = 'Get the app'
  const platform = appPlatform()
  app.href = platform === 'ios' ? APP_IOS : platform === 'android' ? APP_ANDROID : '/get'

  const head = document.createElement('div')
  head.className = 'map-feed-head'

  const disclosure = document.createElement('button')
  disclosure.type = 'button'
  disclosure.className = 'map-feed-disclosure'

  const chevron = document.createElement('span')
  chevron.className = 'map-feed-chevron'
  chevron.setAttribute('aria-hidden', 'true')
  chevron.innerHTML =
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" focusable="false">' +
    '<path d="M3.5 10 8 5.5 12.5 10"/></svg>'

  const disclosureLabel = document.createElement('span')
  disclosureLabel.className = 'map-feed-disclosure-label'
  disclosureLabel.textContent = 'Stories'
  disclosure.append(disclosureLabel, chevron)

  // The peek's other end: the stretch the headlines are of, which is also the
  // way to the timeline that sets it, under the drawer.
  const period = document.createElement('button')
  period.type = 'button'
  period.className = 'map-feed-period'

  /**
   * Check for new stories without leaving the page.
   *
   * The map is a view a reader builds — a camera position, a time slice, a set
   * of categories, maybe an open card — and reloading to see whether anything
   * broke throws all of it away. So this asks the one question a reload was
   * being used for and answers it in place.
   *
   * It is a glyph and a label, not a glyph alone: an unlabelled circular arrow
   * on a news page is as easily read as "reset" as "reload", and the two would
   * have opposite consequences for the view the reader has set up.
   */
  const refresh = document.createElement('button')
  refresh.type = 'button'
  refresh.className = 'map-feed-refresh'
  refresh.title = 'Check for new stories'

  const refreshIcon = document.createElement('span')
  refreshIcon.className = 'map-feed-refresh-icon'
  refreshIcon.setAttribute('aria-hidden', 'true')
  refreshIcon.innerHTML =
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" ' +
    'stroke-linecap="round" focusable="false">' +
    '<path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9"/><path d="M13.6 2.2v2.9h-2.9"/></svg>'

  const refreshLabel = document.createElement('span')
  refreshLabel.className = 'map-feed-refresh-label'
  refreshLabel.textContent = 'Refresh'

  // The result replaces the label, and a reader who cannot see it must hear it.
  refreshLabel.setAttribute('aria-live', 'polite')

  refresh.append(refreshIcon, refreshLabel)
  refresh.addEventListener('click', () => {
    if (refresh.getAttribute('aria-disabled') === 'true') return
    opts.onRefresh?.()
  })

  /**
   * The quick switcher's door: a glass and the key that opens it, in the band
   * beside refresh on the desktop. Quiet on purpose: the keys are the way in,
   * and this says they exist. The word is the button's name, not its face:
   * spelled out it met the wordmark in a 21rem rail.
   */
  const search = document.createElement('button')
  search.type = 'button'
  search.className = 'map-feed-search'
  const searchIcon = document.createElement('span')
  searchIcon.className = 'map-feed-search-icon'
  searchIcon.setAttribute('aria-hidden', 'true')
  searchIcon.innerHTML =
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" ' +
    'stroke-linecap="round" focusable="false"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3"/></svg>'
  const searchKeys = document.createElement('kbd')
  searchKeys.className = 'map-feed-search-keys'
  searchKeys.textContent = switcherKeys()
  search.append(searchIcon, searchKeys)
  search.setAttribute('aria-label', 'Search the map')
  search.title = `Search the map (${switcherKeys()} or /)`
  search.setAttribute('aria-keyshortcuts', 'Meta+K Control+K /')
  search.addEventListener('click', () => opts.onSearch?.())

  head.append(count, app, disclosure, ...(opts.onSearch ? [search] : []), refresh, period)

  // Between the head and the list, and outside both: see `filterHost`.
  const filterHost = document.createElement('div')
  filterHost.className = 'map-feed-filters'

  // Around the list, which stays where it is: a list that moves loses its scroll.
  for (const box of root.querySelectorAll(':scope > div')) box.remove()
  if (!list.parentElement) root.append(list)
  list.before(head, filterHost)

  let resultTimer = 0
  const setRefreshState = (state: 'idle' | 'busy' | 'error' | number) => {
    clearTimeout(resultTimer)
    refresh.classList.toggle('is-busy', state === 'busy')
    // `aria-disabled`, not `disabled`: a disabled button drops the focus of
    // the reader who pressed it to `<body>`.
    refresh.setAttribute('aria-disabled', String(state === 'busy'))
    if (state === 'busy') {
      refreshLabel.textContent = 'Checking'
      return
    }
    if (state === 'idle' || state === 0) {
      refreshLabel.textContent = 'Refresh'
      return
    }
    refreshLabel.textContent = state === 'error' ? 'Try again' : `+${state} new`
    resultTimer = self.setTimeout(() => {
      refreshLabel.textContent = 'Refresh'
    }, 4000)
  }

  /** A phone on its side has room for the globe or the headlines: no peek. */
  const shortQuery = matchMedia('(max-height: 480px)')
  let drawer: Drawer = shortQuery.matches ? 'closed' : 'peek'
  root.classList.toggle('is-closed', drawer === 'closed')
  /** The peek was put away for a card or a short screen, and is owed back. */
  let owed = shortQuery.matches

  /**
   * Whether the header is a disclosure at all.
   *
   * On a desktop the rail is a column that is always open and the header is a
   * caption — so `aria-expanded="false"` there would announce a collapsed list
   * that is in fact fully on screen, which is worse than saying nothing. The
   * attributes are added and removed with the layout rather than left standing
   * and hoped over, and the stylesheet's breakpoint is the one that decides.
   */
  const narrowQuery = matchMedia(`(max-width: ${NARROW_PX}px)`)

  const syncDisclosure = () => {
    if (!narrowQuery.matches) {
      disclosure.removeAttribute('aria-expanded')
      disclosure.removeAttribute('aria-controls')
      // Desktop has a permanent story list. The drawer handle is phone-only.
      disclosure.tabIndex = -1
      return
    }
    disclosure.removeAttribute('tabindex')
    disclosure.setAttribute('aria-controls', 'stories')
    disclosure.setAttribute('aria-expanded', String(drawer === 'open'))
  }

  /**
   * The final height is laid out first, so `onToggle` measures where the drawer
   * will stand and the camera moves with it. Then the drawer is put back where
   * it was and let go, and the stylesheet's transition carries it over.
   */
  const setDrawer = (to: Drawer, instant = false, flying = false) => {
    owed = to === 'peek' && shortQuery.matches
    if (owed) to = 'closed'
    if (to === drawer || !narrowQuery.matches) return
    const from = root.offsetHeight
    drawer = to
    root.classList.add('is-instant')
    root.classList.toggle('is-closed', to === 'closed')
    root.classList.toggle('is-open', to === 'open')
    syncDisclosure()
    void root.offsetHeight
    opts.onToggle?.(flying)
    if (!instant) {
      root.style.height = `${from}px`
      void root.offsetHeight
    }
    root.classList.remove('is-instant')
    root.style.height = ''
  }

  const step = (by: 1 | -1) => {
    const stands: Drawer[] = shortQuery.matches ? ['closed', 'open'] : ['closed', 'peek', 'open']
    const to = stands[stands.indexOf(drawer) + by]
    if (to) setDrawer(to)
  }

  // Up from the bar or the peek, and down again from the whole list.
  disclosure.addEventListener('click', () => step(drawer === 'open' ? -1 : 1))
  period.addEventListener('click', () => {
    setDrawer('closed')
    // The button goes with the peek, and the focus must not go with it.
    disclosure.focus({ preventScroll: true })
  })

  /** A pull on the bar is a step in its direction; a press is the buttons' own. */
  const PULL = 24
  let pulledFrom: number | null = null
  let pulled = false
  head.addEventListener('pointerdown', (e) => {
    pulledFrom = e.isPrimary && narrowQuery.matches ? e.clientY : null
    pulled = false
  })
  head.addEventListener('pointermove', (e) => {
    if (pulledFrom === null || !e.isPrimary) return
    const by = e.clientY - pulledFrom
    if (Math.abs(by) < PULL) return
    pulledFrom = null
    pulled = true
    step(by < 0 ? 1 : -1)
  })
  for (const end of ['pointerup', 'pointercancel']) {
    head.addEventListener(end, () => {
      pulledFrom = null
    })
  }
  head.addEventListener(
    'click',
    (e) => {
      if (!pulled) return
      pulled = false
      e.preventDefault()
      e.stopPropagation()
    },
    true,
  )

  syncDisclosure()
  narrowQuery.addEventListener('change', syncDisclosure)

  const rows = new Map<string, HTMLLIElement>()

  /**
   * Mark a row read, in both channels a reader might have.
   *
   * The greying is colour and the hollow dot is shape, and neither reaches
   * somebody listening to the page — so the state is also said in words. Once:
   * `is-read` guards the insert so a rebuild over an already-marked row cannot
   * stack them.
   */
  const applyRead = (li: HTMLLIElement) => {
    if (li.classList.contains('is-read')) return
    li.classList.add('is-read')
    const note = document.createElement('span')
    note.className = 'sr-only'
    note.textContent = ' (read)'
    li.querySelector('.map-feed-body')?.append(note)
  }

  /**
   * The list is patched in place now, not rebuilt (2026-08-03).
   *
   * Measured with a 40-move scrubber drag against the built page: this list was
   * torn down and rebuilt **17 times**, and a rebuild is 120 rows x 4 elements x
   * 3 listeners — about 2,000 nodes and 6,000 listeners created and discarded
   * per gesture. That is the rail's flicker: `replaceChildren` drops scroll
   * anchoring, any running transition, the hover the pointer is sitting on and
   * the `is-active` mark, so the rail strobes under the cursor while the map
   * underneath moves smoothly.
   *
   * **The first attempt was to skip identical rebuilds, and it collected
   * nothing**, which is the useful part of the record: scrubbing changes the set
   * on every frame by construction — the head moves, so the count moves and the
   * newest row drops out — so all 17 rebuilds were "necessary" and every one of
   * them re-made 120 rows to change one. The waste was never redundancy, it was
   * that the unit of work was the whole list.
   *
   * So: a keyed patch. Rows are reused by slug, their mutable text is written
   * only when it differs, survivors are moved into place and the rest removed.
   * Scrubbing back takes rows off the top and adds them at the bottom, so nearly
   * every row survives every frame and the DOM work per frame goes from 2,000
   * nodes to a handful.
   *
   * **`moveBefore` where it exists** — the state-preserving move (Chrome 133+):
   * `insertBefore` unloads and reloads the node it moves, which restarts CSS
   * transitions and drops focus, and a row being moved is exactly a row the
   * reader may be pointing at. `insertBefore` is the fallback and is correct,
   * just less kind.
   */
  const moveInto = (parent: Element, node: Element, before: Node | null) => {
    // `moveBefore` throws if the node is not already in a document; a fresh row
    // has to be inserted the ordinary way. Feature-detected per call rather than
    // once, because the check is a property read and the branch is predictable.
    if (typeof parent.moveBefore === 'function' && node.isConnected) parent.moveBefore(node, before)
    else parent.insertBefore(node, before)
  }

  /**
   * Days, in Makkah's frame like every date on the map. A range of three to
   * ninety days was one undivided column, and "9h ago" under "1d ago" is the
   * only place a reader could find where yesterday began.
   */
  const dayRows = new Map<string, HTMLLIElement>()
  const DAY_MS = 86_400_000
  const dayKey = (t: number) => new Date(t + zoneOffset(t, MAKKAH_TZ)).toISOString().slice(0, 10)
  const dayName = new Intl.DateTimeFormat('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: MAKKAH_TZ,
  })
  // Against the wall clock, not the scrub head: "today" is the reader's today.
  const dayLabel = (key: string, t: number) => {
    const wall = Date.now()
    if (key === dayKey(wall)) return 'Today'
    if (key === dayKey(wall - DAY_MS)) return 'Yesterday'
    return dayName.format(t)
  }
  const dayRowFor = (key: string, t: number): HTMLLIElement => {
    let li = dayRows.get(key)
    if (!li) {
      li = document.createElement('li')
      li.className = 'map-feed-day'
      li.dataset.day = key
      dayRows.set(key, li)
    }
    const label = dayLabel(key, t)
    if (li.textContent !== label) li.textContent = label
    return li
  }

  const metaOf = (p: MapPoint, now: number) =>
    [p.loc, relativeTime(p.t, now)].filter(Boolean).join(' \u00b7 ')

  /**
   * The meta line: `place · age`, and the card's figure after it where the
   * story has a series (`Tehran · 14h ago · Hormuz −46.5%`). The figure is its
   * own span, toned by sign as every move on the map is, and never rewritten:
   * only the age moves with the scrub head.
   */
  const metaFor = (p: MapPoint, now: number): HTMLParagraphElement => {
    const meta = document.createElement('p')
    meta.className = 'map-feed-meta'
    const when = document.createElement('span')
    when.className = 'map-feed-when'
    when.textContent = metaOf(p, now)
    meta.append(when)
    const figure = p.f ? figureText(p.f) : ''
    if (p.f && figure) {
      const fig = document.createElement('span')
      const tone = p.f.t ? '' : figure.startsWith('+') ? ' is-pos' : figure.startsWith('\u2212') ? ' is-neg' : ''
      fig.className = `map-feed-fig${tone}`
      fig.append(' \u00b7 ', `${p.f.l} `)
      const line = p.f.s ? sparkline({ values: p.f.s, window: p.f.s.length, area: false }) : null
      if (line) {
        const box = document.createElement('span')
        box.className = 'map-feed-line'
        box.append(line.element)
        fig.append(box)
      }
      const value = document.createElement('span')
      value.className = 'map-feed-fig-value'
      value.textContent = figure
      fig.append(value)
      meta.append(fig)
    }
    return meta
  }

  /**
   * The points currently on screen, by slug.
   *
   * This exists because the row listeners are **delegated to the list** rather
   * than bound per row. Three listeners on 120 rows is 360 registrations thrown
   * away on every rebuild, and — worse for a patch — a per-row closure captures
   * the `MapPoint` it was built with, so a reused row would go on reporting the
   * object it first saw. One listener reading the live map cannot go stale.
   */
  const points = new Map<string, MapPoint>()

  let emptyRow: HTMLLIElement | null = null
  let loadFailed = false
  let landed = false

  const rowFor = (p: MapPoint, now: number): HTMLLIElement => {
    const existing = rows.get(p.slug)
    if (existing) {
      // Only the part that can change. `title` and `href` are fixed for a
      // slug; the dateline moves because `relativeTime` is relative to the
      // scrub head, and writing it unconditionally would dirty the row on
      // every frame.
      const when = existing.querySelector<HTMLElement>('.map-feed-when')
      const text = metaOf(p, now)
      if (when && when.textContent !== text) when.textContent = text
      if (opts.isRead?.(p.slug)) applyRead(existing)
      return existing
    }

    const li = document.createElement('li')
    li.className = `map-feed-item${p.b ? ' is-wide' : ''}`
    li.dataset.slug = p.slug

    const dot = document.createElement('span')
    dot.className = 'map-feed-dot'
    // Handed in as `--cat` rather than written straight to `background`, the
    // same way the HUD chips take their layer's colour — so a read row can
    // switch the dot from a disc to a ring in the stylesheet without the
    // stylesheet ever naming a category hue.
    dot.style.setProperty('--cat', CATEGORY_COLOUR[p.cat] ?? FALLBACK_CATEGORY_COLOUR)

    const body = document.createElement('div')
    body.className = 'map-feed-body'

    const link = document.createElement('a')
    link.className = 'map-feed-title'
    link.href = `/a/${p.slug}`
    link.textContent = p.title
    // Out of the Tab order until it is the list's one stop (`syncRoving`).
    link.tabIndex = -1

    const meta = metaFor(p, now)

    // The headline and where it happened, and no sentence between them: the
    // rail is scanned for a story to open, and the story's card has its prose.
    body.append(link, meta)
    li.append(dot, body)

    // Already opened. Greyed rather than hidden or reordered: the rail is a
    // chronological record of what happened, and dropping a story because
    // this reader has seen it would make the list disagree with the map it
    // is captioning — the beacon stays exactly where it was.
    if (opts.isRead?.(p.slug)) applyRead(li)

    rows.set(p.slug, li)
    return li
  }

  /**
   * The list is one Tab stop (roving tabindex).
   *
   * 120 headlines were 120 stops, so a reader tabbing to the range chips under
   * the map pressed Tab 178 times. One row holds `tabindex=0`, the last one
   * focused or else the first, and the arrows, `j`/`k`, Home and End move
   * between rows. Written only where it changes: a scrub patches the slice on
   * every frame.
   */
  let rovingSlug: string | null = null
  let rovingLink: HTMLAnchorElement | null = null
  const linkOf = (li: HTMLLIElement | undefined) =>
    li?.querySelector<HTMLAnchorElement>('.map-feed-title') ?? null
  const firstSlug = (): string =>
    list.querySelector<HTMLElement>('.map-feed-item')?.dataset.slug ?? ''
  const rovingRow = () => (rovingSlug ? rows.get(rovingSlug) : undefined) ?? rows.get(firstSlug())
  const syncRoving = () => {
    const link = linkOf(rovingRow())
    if (link === rovingLink) return
    if (rovingLink) rovingLink.tabIndex = -1
    if (link) link.tabIndex = 0
    rovingLink = link
  }

  /**
   * Bring a row into the list's view, scrolling the list alone: see
   * `highlight` for why never `scrollIntoView`. The sticky day heading covers
   * the list's top, so a row is in view only below it.
   */
  const reveal = (li: HTMLElement) => {
    if (list.clientHeight === 0) return
    const view = list.getBoundingClientRect()
    const row = li.getBoundingClientRect()
    const day = list.querySelector<HTMLElement>('.map-feed-day')
    const top = view.top + (day?.offsetHeight ?? 0)
    if (row.top < top) list.scrollTop += row.top - top
    else if (row.bottom > view.bottom) list.scrollTop += row.bottom - view.bottom
  }

  const focusItem = (li: HTMLLIElement | undefined) => {
    const link = linkOf(li)
    if (!li || !link) return
    rovingSlug = li.dataset.slug ?? null
    syncRoving()
    // `preventScroll`, then the list alone: a focus scroll walks every
    // ancestor, and on this page one of them is the map.
    link.focus({ preventScroll: true })
    reveal(li)
  }

  const build = (sorted: MapPoint[], now: number) => {
    const shown = sorted.slice(0, MAX_ROWS)
    // Nothing has landed yet, or nothing will: the printed rows are links to
    // the same stories, and better than a line saying there are none. Once
    // stories have landed, an empty slice is what the reader's filters left.
    if (standIn && !landed && !shown.length) return
    const at = list.scrollTop
    const held = standIn ? (document.activeElement?.closest<HTMLElement>('.map-feed-item')?.dataset.slug ?? null) : null
    if (standIn) list.replaceChildren()

    points.clear()
    for (const p of shown) points.set(p.slug, p)

    // What has left the slice goes first. Left in place, a row gone from the top
    // made the walk below lift every row that stayed past it: scrubbing back
    // moved the whole list at every step.
    for (const [slug, li] of rows) {
      if (points.has(slug)) continue
      li.remove()
      rows.delete(slug)
    }
    const days = new Set(shown.map((p) => dayKey(p.t)))
    for (const [key, li] of dayRows) {
      if (days.has(key)) continue
      li.remove()
      dayRows.delete(key)
    }

    // Walk the wanted order against the DOM's order, moving only what is out of
    // place. `cursor` is the node the next row should land before; when it is
    // already the right row, nothing is touched at all.
    let cursor = list.firstChild
    const place = (li: HTMLLIElement) => {
      if (cursor === li) cursor = li.nextSibling
      else moveInto(list, li, cursor)
    }
    let day = ''
    for (const p of shown) {
      const key = dayKey(p.t)
      if (key !== day) {
        day = key
        place(dayRowFor(key, p.t))
      }
      place(rowFor(p, now))
    }

    if (standIn) {
      standIn = false
      list.scrollTop = at
      if (held) linkOf(rows.get(held))?.focus({ preventScroll: true })
    }
    if (sorted.length) emptyRow?.remove()
    else {
      // The live count already announces this state to screen readers.
      emptyRow ??= document.createElement('li')
      emptyRow.className = 'map-feed-empty'
      emptyRow.setAttribute('aria-hidden', 'true')
      emptyRow.textContent = loadFailed ? 'Stories unavailable' : 'No matching stories'
      list.append(emptyRow)
    }

    syncRoving()
    // A row the pointer or the focus was on has left the slice. The island
    // puts its place out itself (`applyRefresh`), so this only forgets it.
    if (pointed && !points.has(pointed)) pointed = null
    if (focused && !points.has(focused)) focused = null
    if (hovered && !points.has(hovered)) hovered = null

    const n = sorted.length
    // The count describes the map; the rail stops at MAX_ROWS. Saying "722
    // stories" over a list that ends at 120 makes the reader think they have
    // reached the end of the corpus, so the cap is stated rather than hidden.
    const label =
      !n && loadFailed
        ? 'Stories unavailable'
        : n > MAX_ROWS
          ? `${n} stories \u00b7 newest ${MAX_ROWS} listed`
          : `${n} ${n === 1 ? 'story' : 'stories'}`
    // Guarded because `count` is an `aria-live` region: writing the same text
    // back into it re-announces it, and a scrub would then read the story count
    // aloud on every frame.
    if (count.textContent !== label) count.textContent = label
  }

  /**
   * One set of listeners on the list, resolving the row from the event.
   *
   * See `points` for why these are not per row. `closest` walks at most four
   * levels here and only on events the reader actually generates.
   */
  const pointAt = (target: EventTarget | null): MapPoint | null => {
    const li = (target as Element | null)?.closest?.('.map-feed-item')
    const slug = (li as HTMLElement | null)?.dataset?.slug
    return slug ? points.get(slug) ?? null : null
  }

  // Clicking anywhere in the row — headline included — flies to the story and
  // opens it on the map rather than navigating away. The href stays a real URL
  // so Cmd-click, middle-click and right-click still open the full page, and
  // the link works with JS disabled.
  // Whether the click that follows was made by Enter. Gecko gives a keyed
  // click a `detail` of 1, so that cannot say.
  let keyed = false
  list.addEventListener('keydown', (e) => {
    keyed = e.key === 'Enter'
  })
  list.addEventListener('pointerdown', () => {
    keyed = false
  })
  list.addEventListener('click', (e) => {
    const keyboard = keyed || e.detail === 0
    keyed = false
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    const p = pointAt(e.target)
    if (!p) return
    e.preventDefault()
    opts.onSelect(p, keyboard)
  })
  // `mouseover`/`mouseout` rather than `mouseenter`/`mouseleave`: the enter pair
  // does not bubble, so it cannot be delegated. The guard is that a move
  // *within* one row reports the same slug, so the hover is only re-sent when
  // the row under the pointer actually changes.
  //
  // Focus does what hover does: a row the keyboard is on lights its place on
  // the map as a row under the pointer does. The pointer wins while both are
  // on the list, because it is the one that just moved.
  let pointed: string | null = null
  let focused: string | null = null
  let hovered: string | null = null
  const sendHover = () => {
    const slug = pointed ?? focused
    if (slug === hovered) return
    hovered = slug
    opts.onHover(slug ? (points.get(slug) ?? null) : null)
  }
  list.addEventListener('mouseover', (e) => {
    pointed = pointAt(e.target)?.slug ?? null
    sendHover()
  })
  list.addEventListener('mouseleave', () => {
    pointed = null
    sendHover()
  })
  list.addEventListener('focusin', (e) => {
    const slug = pointAt(e.target)?.slug ?? null
    focused = slug
    if (slug) {
      rovingSlug = slug
      syncRoving()
    }
    sendHover()
  })
  list.addEventListener('focusout', (e) => {
    if (list.contains(e.relatedTarget as Node | null)) return
    focused = null
    sendHover()
  })

  /**
   * ↑/↓ and `j`/`k` step a row, Home and End jump to the ends. Instantly: the
   * highlight is the keyboard's cursor, and a cursor that animates lags a key
   * held down. Enter is the link's own, read by the click handler above.
   */
  const STEPS: Record<string, number> = {
    ArrowDown: 1,
    j: 1,
    ArrowUp: -1,
    k: -1,
    Home: Number.NEGATIVE_INFINITY,
    End: Number.POSITIVE_INFINITY,
  }
  list.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const step = STEPS[e.key]
    if (!step) return
    const items = [...list.querySelectorAll<HTMLLIElement>('.map-feed-item')]
    if (!items.length) return
    const current = (e.target as Element | null)?.closest?.('.map-feed-item') as HTMLLIElement | null
    const at = current ? items.indexOf(current) : -1
    const next = Math.min(items.length - 1, Math.max(0, Number.isFinite(step) ? at + step : step))
    e.preventDefault()
    focusItem(items[next])
  })

  return {
    element: root,
    filterHost,
    setItems(points, now) {
      build([...points].sort((a, b) => b.t - a.t), now)
    },
    setRead(slug) {
      const li = rows.get(slug)
      if (li) applyRead(li)
    },
    setRefreshState,
    setLoadFailed(failed) {
      loadFailed = failed
      landed ||= !failed
    },
    highlight(slug) {
      for (const [key, li] of rows) li.classList.toggle('is-active', key === slug)
      if (!slug) return
      const li = rows.get(slug)
      // Only when the list can be seen. Collapsed, the list has its foot's
      // padding and no more, so a row scrolled into it left the list a row
      // down when the drawer rose again; and the browser walks up to the nearest scrollable ancestor
      // instead — which on the map page is the document, and the document is
      // the map.
      // And the list alone, by hand: `scrollIntoView` scrolls every ancestor
      // too, `overflow: hidden` ones included. On a phone the drawer has just
      // snapped shut round the row, so the row is below the screen, and the
      // call scrolled `.map-shell` 152px up at 390x844: the map, its beacon
      // and the story card with it, while MapLibre still placed the card in
      // the unscrolled frame. The card's head sat 85px above the screen.
      if (!li || (drawer === 'closed' && narrowQuery.matches) || list.clientHeight === 0) return
      const view = list.getBoundingClientRect()
      const row = li.getBoundingClientRect()
      if (row.top < view.top) list.scrollTop += row.top - view.top
      else if (row.bottom > view.bottom) list.scrollTop += row.bottom - view.bottom
    },
    focusRow(slug) {
      focusItem(rows.get(slug))
    },
    focusList() {
      const li = rovingRow()
      if (li) focusItem(li)
      else list.focus()
    },
    isExpanded: () => drawer === 'open',
    setDrawer: (to, instant) => setDrawer(to, instant),
    stepAside: () => {
      if (drawer === 'closed' || !narrowQuery.matches) return
      setDrawer('closed', true, true)
      owed = true
    },
    comeBack: (flying, instant) => {
      if (owed || drawer === 'peek') setDrawer('peek', instant, flying)
    },
    setPeriod(text) {
      period.textContent = text
      period.setAttribute('aria-label', `${text}, change`)
    },
    destroy() {
      clearTimeout(resultTimer)
      narrowQuery.removeEventListener('change', syncDisclosure)
      root.remove()
      rows.clear()
      points.clear()
    },
  }
}
