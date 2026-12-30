// The detail sheet.
//
// Reuses the site's existing native-<dialog> pattern (`.island-sheet` in
// style.css) rather than introducing a second modal system. Built imperatively
// with textContent throughout: nothing here reaches innerHTML.
//
// ── Peek and pinned are two densities, not one card shown twice ────────────
//
// The sheet has always had two modes: hover opens it non-modally (`show()`),
// a click promotes it to a modal (`showModal()`). Until now both rendered the
// *same* nodes, so the mode carried nothing but modality and every fact had to
// justify itself against the shortest possible glance. That is why the layer
// payloads went mostly unread — there was no rung to put a second fact on.
//
// Now the mode picks the density. `peek` answers the one question a pointer
// resting on a marker is asking — how bad, how far off normal, how many dead —
// and stops. `pinned` is for a reader who has committed, and carries the rest:
// prose, provenance, the series behind the number, related coverage. This also
// keeps peek clear of `.map-sheet.is-peek`'s 55vh ceiling, above which content
// is clipped rather than scrolled.

import { detailKey, displaySourceName, EVENT_TYPE_EYEBROW, parseSeverityHero } from '@shared/gdacs'
import { priced } from '@shared/currency'
import { el } from '../_dom'
import { appPrompt } from '../_app-prompt'
import { createChart, type ChartOptions, type RangeChoice } from '../_chart'
import * as fmt from './format'
import { fetchEntity } from '../_entity-panel'
import {
  daysUntilEvent,
  eventCountdown,
  exchangeMember,
  exchangeReading,
  lastTradedDay,
  marketDirection,
  nisab,
  readingOf,
  ribbonPoints,
  sparkInput,
  straitReading,
  straitSeries,
  type SparkReading,
  type TickerEntry,
  type TrendEvent,
} from './markets'
import { patternLabel, patternLine, type MarketSignal } from './signals'
import { hijriLabel } from './hijri'
import { comingMarks, dayWord, nextPrayers, ramadanDay, untilLabel } from './makkah'
import { PRICE_RECORD, TRAFFIC_RECORD, recordLine, type RecordWords } from '@shared/chart/record'
import type { SeriesMark } from '@shared/chart/series'
import { DAY_MS, citedMarks, contextDays, seriesDates, windowPoints } from './series-window'
import type {
  ConflictEvent,
  GdacsAlert,
  GdacsDetail,
  EruptingVolcano,
  GenocideSituation,
  IpcArea,
  MapChokepoint,
  MapExchange,
  OutbreakZone,
  ThermalEvent,
  VesselField,
} from './types'

export interface AmbientMark {
  source: 'conflict' | 'famine' | 'thermal' | 'gdacs' | 'outbreak' | 'volcanoes'
  id: string
}

export interface Sheet {
  element: HTMLDialogElement
  showGdacs(alert: GdacsAlert, detail: GdacsDetail | null, pinned: boolean, docked?: boolean): void
  /**
   * `docked` opens the card as a box beside the rail instead of a modal.
   *
   * A backdrop makes the page inert and takes focus, which is the right
   * ceremony for a document and far too much for one series read off a row the
   * reader is still standing on — the same objection the markets panel already
   * makes about `showModal()`. On the desktop no card takes one: a card from
   * a rail row stands beside the row, and a card pinned from a mark on the map
   * is docked with no row (`dockTo(null)`) and stands where its peek stood,
   * over a live map, as a story's card does. On a phone the card is the sheet.
   */
  showChokepoint(cp: MapChokepoint, pinned: boolean, docked?: boolean): void
  /**
   * Which row a docked card should open beside. Cleared with `null`, in which
   * case the stylesheet's own position stands.
   */
  dockTo(anchor: HTMLElement | null): void
  /**
   * `rangeDays` is the money rail's window, carried in so the card opens on the
   * period the reader was already looking at. Absent — a card opened from a map
   * mark rather than from the rail — means the whole published series, which is
   * what these cards have always drawn.
   */
  /**
   * `rangeDays` is the rail's range when the card was opened from the rail: it
   * windows the chart. `heroDays` is the range the hero's move is over, when
   * that is not `rangeDays`: a card opened from a mark keeps the whole quarter
   * on its chart and still leads with the move the mark was drawn from.
   *
   * `signal` is the run this exchange was flagged for, when it was
   * (`_map/signals.ts`): the card names the run and leads with its account.
   */
  showMarket(
    exchange: MapExchange,
    pinned: boolean,
    rangeDays?: number,
    docked?: boolean,
    opts?: { heroDays?: number; signal?: MarketSignal | undefined },
  ): void
  showIndicator(entry: TickerEntry, pinned: boolean, rangeDays?: number, docked?: boolean): void
  /**
   * An upcoming calendar event — a central-bank decision, an OPEC+ meeting, a
   * major non-US release, a summit. No `rangeDays`: unlike an indicator this
   * has no time series, so there is no window for a card to open on.
   */
  showEvent(entry: TrendEvent, pinned: boolean, docked?: boolean): void
  showConflict(
    event: ConflictEvent,
    window: string | null,
    pinned: boolean,
    docked?: boolean,
  ): void
  showGenocide(situation: GenocideSituation, pinned: boolean, docked?: boolean): void
  showThermal(event: ThermalEvent, pinned: boolean, docked?: boolean): void
  showFamine(area: IpcArea, pinned: boolean, docked?: boolean): void
  showOutbreak(zone: OutbreakZone, pinned: boolean, docked?: boolean): void
  showVolcano(volcano: EruptingVolcano, pinned: boolean, docked?: boolean): void
  /**
   * Makkah, the map's centre: the next prayers there and the days to the
   * year's markers, all calculated (`_map/makkah.ts`). Its countdown runs
   * while the card is open.
   */
  showMakkah(now: number, pinned: boolean, docked?: boolean): void
  /* There was a `showPanel` here, for the layer switches. It is gone (2026-08-07)
     along with `is-panel`: a `showModal()` over the whole page to reveal seven
     toggles is the ceremony this file already rejects for a ticker glance and a
     docked card, and worse here, because a layer switch is watched *on the map*.
     They are a disclosure inside `.map-mapctl` now. Every `show*` left answers
     "what is this thing on the map", which is what this interface is for. */
  close(): void
  isOpen(): boolean
  isPinned(): boolean
  destroy(): void
}


/**
 * The shortest window a card's **chart** is allowed to draw, in days.
 *
 * The rail's bottom rung is a single day, and a single day of daily closes is
 * two points — which is a legible *slope* in a 100×20 box beside a figure and
 * is not a chart. Given an axis, three date labels, rings on the extremes and a
 * y-gutter, two observations produce a diagonal in a large frame that looks
 * like a rendering fault.
 *
 * ── It used to floor the hero too, and that was a wrong number (2026-08-07) ──
 *
 * This docblock said "the reader loses nothing by it: the hero above the chart
 * prints the day's move, which is the number they pressed" — which stopped being
 * true the day the hero was rewritten to derive from `sparkInput`, and nothing
 * noticed for as long as the row also carried a *line* the reader could compare
 * shapes with. Measured on the built page at the default 3d: the rail printed
 * **+26 pts** for a ceasefire market and the card it opened printed **+43 pts**.
 * Two numbers about one thing, disagreeing about the period, which is precisely
 * the failure that hero block was written to end — arriving through this
 * constant instead.
 *
 * It bites much harder now that the rows draw no shape, because the figure *is*
 * the row's whole reading and "the shape is one press away" is the argument the
 * lines were removed on. So the hero answers over the window the reader
 * selected, and the chart draws more than that and lights the part the hero is
 * about (`contextDays`, `SeriesOptions.focus`): its rule stands where that part
 * began and its readout states the hero's own move. It used to draw a week with
 * its rule at the week's open, so a card opened at 3d led with −7.8% over a
 * chart whose readout said −34.0%.
 *
 * What is left to this constant is a card with no range behind it.
 */
const CARD_DAYS = 7

/** The chart's caption on a card whose row reads over its own period, by how
 *  the series steps (`TickerEntry.step`). */
const STEP_CAPTION: Record<string, string> = {
  months: 'Monthly',
  releases: 'Each release that raised the lab’s best score',
}

/**
 * How much of a series a card's chart opens on, as the point count
 * `createChart` takes: the reader's range and what came before it.
 *
 * `0` — draw everything — when the rail has no opinion, which is a card opened
 * from a mark on the map rather than from a row of the money block.
 */
const cardWindow = (
  periods: string[] | undefined,
  asOf: string | undefined,
  rangeDays: number | undefined,
): number => (rangeDays === undefined ? 0 : windowPoints(periods, asOf, contextDays(rangeDays)))

/**
 * How many of a series' last observations the card's hero is about, counted
 * from the date the hero's own reading opens on (`SparkInput.start`). Counted
 * from the range instead, a series two days behind would light two days more
 * than the figure over it covers.
 */
const litPoints = (
  periods: string[] | undefined,
  asOf: string | undefined,
  start: number | undefined,
): number | undefined => {
  const dates = start === undefined ? null : seriesDates(periods, asOf)
  return dates && start !== undefined ? dates.filter((d) => d >= start).length : undefined
}

/**
 * A chart's own range control, in the words the page's is in: `30d`, `90d`.
 *
 * The chart's default steps are counts, and `30` on an exchange is six weeks.
 * A step that would cut next to nothing is not offered, and `all` alone is no
 * choice at all.
 */
const cardRanges = (periods: string[] | undefined, asOf: string | undefined): RangeChoice[] => {
  const total = periods?.length ?? 0
  const steps = [30, 90].flatMap((days): RangeChoice[] => {
    const points = windowPoints(periods, asOf, days)
    return points >= 8 && points <= total - 8
      ? [{ label: `${days}d`, points, name: `the past ${days} days` }]
      : []
  })
  return steps.length ? [...steps, { label: 'all', points: 0, name: 'the whole series' }] : []
}

/** A card's opening paragraph: what happened, or what the thing is where nothing did. */
const ledBy = (recent: string | undefined, definition: string | undefined): Node[] =>
  recent
    ? [el('p', 'map-sheet-lead', recent)]
    : definition
      ? [el('p', 'map-sheet-standing', definition)]
      : []

/**
 * Fire radiative power, in the precision the figure deserves.
 *
 * FRP across a real snapshot runs from 5 MW to 17,000. A decimal is the whole
 * difference between two small fires and is noise on a large one, so the rule is
 * magnitude-based — the same argument `axisDecimals` makes for a chart's gutter.
 */
/** `25 Dec`, by the day the source names, whatever the reader's zone. */
const dayLabel = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

const thermalPower = (mw: number): string =>
  mw >= 100 ? fmt.grouped(Math.round(mw)) : mw.toFixed(1)

/**
 * A pass time in Makkah, like every other time this map states.
 *
 * Mixing frames on one surface puts two different days on one card for most of
 * the world — see `MAKKAH_TZ` in `_map/format.ts`, and the header clock, the
 * scrubber readout and the Hijri date that all already answer to it.
 */
const makkahClock = (t: number): string =>
  `${new Date(t + fmt.zoneOffset(t, fmt.MAKKAH_TZ)).toISOString().slice(11, 16)} ${fmt.MAKKAH_LABEL}`

/** Which vessel class `primaryField` names, in words a reader can use. */
const VESSEL_NOUN: Record<VesselField, string> = {
  n_total: 'vessels',
  n_tanker: 'tankers',
  n_container: 'container ships',
  n_dry_bulk: 'dry-bulk carriers',
  n_cargo: 'cargo ships',
  n_general_cargo: 'general-cargo ships',
  n_roro: 'ro-ro ships',
}

/**
 * IPC's own 1–3 evidence rating, in words.
 *
 * Ascending in reliability, and stated rather than printed as a numeral: "2" on a
 * card is a number with no scale attached, and the reader has no way to know
 * whether it is two of three or two of ten.
 */
const FAMINE_CONFIDENCE: Record<number, string> = {
  1: 'limited',
  2: 'moderate',
  3: 'strong',
}

const WEATHER_PHRASE: Record<string, string> = {
  rough: 'rough seas',
  very_rough: 'very rough seas',
}

/**
 * The dyad.
 *
 * UCDP records an event as a pair: `actor1` is the party that acted, `actor2`
 * the party acted upon. The sheet used to title an event `"6 killed · JNIM"`,
 * dropping `actor2` entirely — which reads as though JNIM lost six people when
 * the six were civilians it killed. Both actors are on every event in the feed,
 * so there was never a reason for the card to name only one.
 */
const dyad = (e: ConflictEvent): string => (e.actor2 ? `${e.actor1} → ${e.actor2}` : e.actor1)

/**
 * `conflictName` is usually just the two actors joined by a hyphen
 * ("JNIM - Civilians"), in which case printing it under a title that already
 * names both is the same fact twice. It earns its line only when UCDP has
 * given the conflict a proper geopolitical name the dyad doesn't already say.
 */
const distinctConflictName = (e: ConflictEvent): string | null => {
  const name = e.conflictName?.trim()
  if (!name) return null
  const joined = e.actor2 ? `${e.actor1} - ${e.actor2}` : e.actor1
  return name.toLowerCase() === joined.toLowerCase() ? null : name
}

/** Fatalities, with the civilian share when UCDP broke it out. */
const casualtyLine = (e: ConflictEvent): string => {
  const dead = e.fatalities || 0
  if (dead <= 0) return e.subEvent.replace(/_/g, ' ')
  const civ = e.deathsCivilians ?? 0
  if (civ >= dead) return `${fmt.grouped(dead)} killed, all civilians`
  if (civ > 0)
    return `${fmt.grouped(dead)} killed, ${fmt.grouped(civ)} civilian${civ === 1 ? '' : 's'}`
  return `${fmt.grouped(dead)} killed`
}

export function createSheet(onMark?: (mark: AmbientMark | null) => void): Sheet {
  const dialog = document.createElement('dialog')
  dialog.className = 'island-sheet map-sheet'
  // Every card names itself by its title (`render`); this is for one that has
  // none, since a dialog with no name is announced as just "dialog".
  dialog.setAttribute('aria-label', 'Details')

  const closeForm = el('form', 'island-sheet-close-form')
  closeForm.method = 'dialog'
  const closeBtn = el('button', 'island-sheet-close', '×')
  closeBtn.type = 'submit'
  closeBtn.setAttribute('aria-label', 'Close')
  closeForm.append(closeBtn)

  const inner = el('div', 'island-sheet-inner')
  dialog.append(closeForm, inner)
  document.body.append(dialog)

  let pinned = false
  /** The Makkah card's countdown, running only while that card is open. */
  let makkahTick: ReturnType<typeof setInterval> | undefined
  const stopMakkah = () => {
    if (makkahTick !== undefined) clearInterval(makkahTick)
    makkahTick = undefined
  }
  /** Whether the open card is the non-modal, rail-anchored kind. */
  let isDocked = false
  /** The row it was opened from, which decides where it sits. */
  let dockAnchor: HTMLElement | null = null

  /**
   * Put a docked card beside the row that opened it.
   *
   * It was pinned to the bottom-left of the canvas, which is where the *peek*
   * card lives — and a peek is a card about a mark the pointer is resting on,
   * so it has nowhere better to be. This one is about a row, and the row is on
   * screen: opening a card at the far corner from the thing pressed makes the
   * reader find it, and on a tall rail the pressed row can be six hundred
   * pixels from where the answer appeared.
   *
   * The same arithmetic the markets panel uses, and the same division of
   * labour: **the row decides the top, the row's own left edge decides the
   * side.** That edge is the rail's inner edge — the anchor is always a rail
   * row — so the card needs to know nothing about the layout to sit against it.
   * The top is clamped back inside the window, because a row near the foot of a
   * scrolled rail would otherwise open a card whose bottom is off-screen and
   * this dialog does not scroll the page.
   */
  const placeDocked = () => {
    if (!isDocked || !dialog.open || !dockAnchor) return
    const r = dockAnchor.getBoundingClientRect()
    const gap = 10
    const h = dialog.offsetHeight
    // The rail's edge and not the row's: a row is inset by the rail's padding,
    // so the card ended 7px inside the rail while the group panel, measured
    // from the rail, stopped 10px short of it.
    const edge = (dockAnchor.closest('.map-hud') ?? dockAnchor).getBoundingClientRect().left
    // The range chips set the window this card reads, so it stops above them.
    const floor =
      document.querySelector('.map-timeline-controls')?.getBoundingClientRect().top ??
      window.innerHeight
    dialog.style.left = 'auto'
    dialog.style.bottom = 'auto'
    dialog.style.right = `${Math.round(Math.max(gap, window.innerWidth - edge + gap))}px`
    dialog.style.top = `${Math.round(Math.max(gap, Math.min(r.top, floor - h - gap)))}px`
  }
  // The card is fixed to a measured point, so anything that moves what it is
  // pointing at moves it too.
  const onReflow = () => placeDocked()
  window.addEventListener('resize', onReflow, { passive: true })
  // `close` is *queued*, not dispatched synchronously — so a bare
  // `pinned = false` here fired one task after the promotion below had already
  // set `pinned = true`, and silently unpinned a sheet the reader had just
  // clicked. The symptom was that pinning did nothing: the sheet still
  // dismissed itself 260ms after the pointer left the marker, because the
  // island's `isPinned()` said it was still a hover peek. Reading the dialog's
  // own state is what makes this event mean "the sheet is shut" rather than
  // "a close call happened at some point".
  dialog.addEventListener('close', () => {
    if (!dialog.open) {
      pinned = false
      onMark?.(null)
      stopMakkah()
    }
  })

  // Hover opens the sheet non-modally, so the map underneath stays live and
  // the pointer can move straight to the next beacon. Clicking promotes the
  // same sheet to a real modal — committed reading, backdrop and all. A
  // pinned sheet ignores hover entirely, so it never vanishes mid-read.
  /** The inline offsets `placeDocked` writes. They belong to a card beside a
   *  rail row and to nothing else, so every other way of opening drops them. */
  const clearOffsets = () => {
    for (const side of ['top', 'right', 'left', 'bottom']) dialog.style.removeProperty(side)
  }

  const open = (pin: boolean, docked = false) => {
    if (pin) {
      // `showModal` throws on an already-open dialog, so a peek has to be shut
      // before it can be promoted.
      if (dialog.open) dialog.close()
      pinned = true
      isDocked = docked
      dialog.classList.remove('is-peek')
      dialog.classList.toggle('is-docked', docked)
      // Docked with no row to stand beside: a card pinned from a mark on the
      // map. It takes the corner its peek stood in (`.is-corner`), and the
      // offsets an earlier card measured off a rail row must not hold it there.
      const corner = docked && !dockAnchor
      dialog.classList.toggle('is-corner', corner)
      if (corner) clearOffsets()
      // `show()` leaves the map live and the page interactive; the platform
      // then stops doing three things for us, and they are wired below.
      if (docked) {
        dialog.show()
        // After `show()`, so `offsetHeight` is the card's real height rather
        // than zero — the clamp needs it and a hidden dialog has none.
        placeDocked()
      } else {
        // Inline offsets belong to the docked mode alone; left behind they
        // would fight the modal's own centring.
        clearOffsets()
        dialog.showModal()
      }
    } else {
      isDocked = false
      dialog.classList.remove('is-docked', 'is-corner')
      dialog.classList.add('is-peek')
      // A peek stands in its corner by its class. With a rail card's offsets
      // still on the dialog it opened beside the rail at that row's height,
      // and the click that pinned it moved it to the corner.
      clearOffsets()
      if (!dialog.open) dialog.show()
    }
  }

  /**
   * Escape and the light dismiss, which `show()` does not give us.
   *
   * Registered once at construction rather than per open, and both no-ops
   * unless a docked card is up. `stopImmediatePropagation` on Escape is
   * load-bearing: the island listens for the same key to reset the camera, and
   * a reader shutting a card has not asked to be sent back to the whole world.
   * All three listeners are on `document`, where `stopPropagation` stops
   * nothing. Same ordering the markets panel relies on — `createSheet` runs
   * before `createMarketStrip`, and both before the island's own listener, so
   * this runs first, and one press shuts one thing.
   *
   * The dismiss is `pointerdown` in the capture phase. It cannot close the card
   * that is being opened, because at the pointerdown that precedes that click
   * the dialog is not yet open and the guard returns; pressing a *different*
   * row while one is up closes the first and opens the second, which is the
   * behaviour a column of peers should have.
   */
  const onDocKey = (e: KeyboardEvent) => {
    if (!isDocked || !dialog.open || e.key !== 'Escape') return
    e.stopImmediatePropagation()
    dialog.close()
  }
  const onDocDown = (e: Event) => {
    if (!isDocked || !dialog.open) return
    const t = e.target
    if (t instanceof Node && dialog.contains(t)) return
    // A card pinned from a mark is about the map, so a press on the map does
    // not shut it: the reader turns the globe under it, as under a story's
    // card, and a click on open water closes both (the island's `click`).
    const at =
      t instanceof Node ? (t.nodeType === Node.ELEMENT_NODE ? (t as Element) : t.parentElement) : null
    if (dialog.classList.contains('is-corner') && at?.closest('.map-canvas-host')) return
    dialog.close()
  }
  document.addEventListener('keydown', onDocKey)
  document.addEventListener('pointerdown', onDocDown, true)

  const render = (nodes: Node[], pin: boolean, docked = false, mark: AmbientMark | null = null) => {
    if (pinned && !pin) return
    stopMakkah()
    // The app line used to hang off the story sheet, which the map no longer
    // opens — stories now read in a popup anchored to their own coordinate. It
    // belongs on whichever sheet the reader has actually committed to, and only
    // once they have opened enough of them to have found the map useful. The
    // counter it reads is shared with the story card (`_app-prompt.ts`), so
    // four overlay sheets and four stories are the same four opens rather than
    // two independent tallies both waiting to fire.
    if (pin) {
      const app = appPrompt()
      if (app) nodes = [...nodes, app]
    }
    inner.replaceChildren(...nodes)
    // Each card builds its own title, so the name is read off what was built.
    const title = inner.querySelector('.island-sheet-title')
    if (title) {
      title.id = 'map-sheet-title'
      dialog.setAttribute('aria-labelledby', title.id)
    } else {
      dialog.removeAttribute('aria-labelledby')
    }
    open(pin, docked)
    onMark?.(mark)
  }

  const kicker = (parts: Array<string | null | undefined>) =>
    el('p', 'map-sheet-kicker', parts.filter(Boolean).join(' · '))

  /** The focal number, with its supporting clause beside it. */
  const hero = (focal: string, secondary?: string, tone?: 'pos' | 'neg') => {
    const p = el('p', 'map-sheet-hero')
    p.append(el('strong', `map-sheet-hero-focal${tone ? ` is-${tone}` : ''}`, focal))
    if (secondary) p.append(el('span', 'map-sheet-hero-note', secondary))
    return p
  }

  /**
   * The same thing over a day, a week and a month, side by side.
   *
   * The hero is one move over one range. A card is where a reader asks whether
   * that is a blip or the shape of a decline, and the app answers it with these
   * three. Each is the reading the rail would print at that range; a range the
   * series does not reach keeps its place with a dash, so the columns do not
   * shift between cards. `current` marks the one the hero is.
   */
  const MOVE_DAYS = [1, 7, 30] as const
  const movesRow = (read: (days: number) => SparkReading | null, current?: number) => {
    const row = el('dl', 'map-sheet-moves')
    for (const days of MOVE_DAYS) {
      const reading = read(days)
      const dir = reading ? marketDirection(reading.pct) : 0
      const cell = el('div', 'map-sheet-move')
      if (days === current) cell.setAttribute('aria-current', 'true')
      cell.append(
        el('dt', '', days === 1 ? '1 day' : `${days} days`),
        el(
          'dd',
          dir < 0 ? 'is-neg' : dir > 0 ? 'is-pos' : '',
          reading ? reading.figure : '—',
        ),
      )
      row.append(cell)
    }
    return row
  }

  /**
   * `Highest since Aug 12.` under the moves, when the newest reading is a
   * record that has stood about a month of observations. See
   * `shared/chart/record.ts`.
   */
  const recordNote = (
    values: number[],
    periods: string[],
    asOf: string | undefined,
    words: RecordWords,
  ): Node[] => {
    const dates = seriesDates(periods, asOf)
    const first = dates?.[0]
    const last = dates?.[dates.length - 1]
    const line = recordLine(values, periods, words, {
      spanDays: first != null && last != null ? (last - first) / DAY_MS : undefined,
    })
    return line ? [el('p', 'map-sheet-flag', line)] : []
  }

  const readMore = (href: string, label: string) => {
    const a = el('a', 'map-sheet-link', label)
    a.href = href
    return a
  }

  /**
   * A chart on a card.
   *
   * The three sheets that draw one built their own `<figure>` and
   * `<figcaption>` around a bare SVG; the chart now owns both, because the
   * caption is one of the things the range control changes the meaning of and
   * a caption the chart cannot see is a caption that goes stale. Returns an
   * empty list for a series too short to draw, which is what keeps a
   * single-observation exchange from rendering an empty box.
   */
  const chartFigure = (opts: ChartOptions): Node[] => {
    const chart = createChart({ ...opts, className: 'map-sheet-figure' })
    return chart ? [chart.element] : []
  }

  /**
   * Which indicator card is current, so a fetch that lands late cannot fill it.
   *
   * The rail is a column of rows a reader scans by pressing several in a row,
   * and `/api/entity/{id}.json` is a network call — without this, pressing Brent
   * and then VIX inside one round trip fills the VIX card with Brent's prose.
   */
  let indicatorSeq = 0

  /**
   * A class's week against its ninety days, to the percent. The sign is the
   * printed figure's: a class 0.4% under its normal is `0%`, not `−0%`.
   */
  const classDelta = (d: number): string => {
    const pct = Math.round(Math.abs(d) * 100)
    return `${pct === 0 ? '' : d > 0 ? '+' : '−'}${pct}%`
  }

  /** How many of a card's stories its list shows. */
  const RELATED_ROWS = 5

  const relatedList = (
    items: Array<{ slug: string; title: string }>,
    label: string,
    /** The number a story carries on the chart above, by slug. See `citedOn`. */
    numbers?: Map<string, string>,
  ): Node[] => {
    if (!items.length) return []
    const list = el('ul', 'map-sheet-more')
    for (const a of items.slice(0, RELATED_ROWS)) {
      const li = el('li')
      const n = numbers?.get(a.slug)
      if (n) li.append(el('span', 'map-sheet-more-n', n))
      const link = el('a', 'map-sheet-more-link', a.title)
      link.href = `/a/${a.slug}`
      li.append(link)
      list.append(li)
    }
    return [el('p', 'map-sheet-more-label', label), list]
  }

  /**
   * The stories a card's account was written from, placed on its chart.
   *
   * An account says the index fell after a result or a strike; the chart shows
   * a fall; and nothing joined the two. Each story the list shows that falls
   * on an observation gets a number, in list order: a mark on the line for the
   * chart, and the same number beside its row for the list. A story with no
   * observation that day keeps its row and takes no number.
   */
  const citedOn = (
    periods: string[] | undefined,
    asOf: string | undefined,
    cited: Array<{ slug: string; date?: string | undefined }>,
    /**
     * How many trailing observations the chart opens on, 0 for all of them:
     * what the card hands the chart as `window`. A story before it has no dot
     * when the card opens, so it takes no number either. Numbered from the
     * whole series, a card opened at three days listed 1, 2, 3 under a chart
     * showing 2 and 3.
     */
    window = 0,
  ): { marks: SeriesMark[]; numbers: Map<string, string> } => {
    const shown = cited.slice(0, RELATED_ROWS)
    const marks: SeriesMark[] = []
    const numbers = new Map<string, string>()
    const first = window > 0 ? (periods?.length ?? 0) - window : 0
    citedMarks(seriesDates(periods, asOf), shown).forEach((index, i) => {
      const story = shown[i]
      if (index == null || index < first || !story) return
      const label = String(marks.length + 1)
      marks.push({ index, label })
      numbers.set(story.slug, label)
    })
    return { marks, numbers }
  }

  const makkahTime = (t: number) =>
    new Date(t + fmt.zoneOffset(t, fmt.MAKKAH_TZ)).toISOString().slice(11, 16)

  const showMakkah = (now: number, pin: boolean, docked = false) => {
    // A hover over a pinned card draws nothing (`render` returns early), and
    // must start nothing either: the countdown would write into that card and
    // replace it when the prayer entered.
    if (pinned && !pin) return
    const tz = fmt.MAKKAH_TZ
    const prayers = nextPrayers(now)
    const next = prayers[0]
    const nodes: Node[] = []
    nodes.push(kicker(['the map’s centre', hijriLabel(now, tz)]))
    nodes.push(el('h2', 'island-sheet-title', fmt.MAKKAH_LABEL))
    if (next) nodes.push(hero(`${next.name} ${makkahTime(next.at)}`, untilLabel(next.at - now)))
    // The coming five in the order they come, the next one marked, in the
    // three-column row's grammar at five.
    if (prayers.length) {
      const row = el('dl', 'map-sheet-moves is-five')
      for (const p of prayers) {
        const cell = el('div', 'map-sheet-move')
        if (p === next) cell.setAttribute('aria-current', 'true')
        cell.append(el('dt', '', p.name), el('dd', '', makkahTime(p.at)))
        row.append(cell)
      }
      nodes.push(row)
    }
    const fast = ramadanDay(now, tz)
    const marks = comingMarks(now, tz)
      .slice(0, 2)
      .map((m) => `${m.name} ${dayWord(m.days)}`)
    const lines = [fast ? `Ramadan, day ${fast}` : null, ...marks].filter(Boolean)
    if (lines.length) nodes.push(el('p', 'map-sheet-meta', lines.join(' · ')))
    if (pin) {
      nodes.push(
        el(
          'p',
          'map-sheet-note',
          `${makkahTime(now)} in Makkah · Umm al-Qura, calculated`,
        ),
      )
    }
    render(nodes, pin, docked)
    if (!next) return
    // The countdown moves on its own; the card is drawn again only when the
    // prayer it counts to has entered.
    const note = inner.querySelector('.map-sheet-hero-note')
    makkahTick = setInterval(() => {
      const t = Date.now()
      if (!dialog.open) return stopMakkah()
      if (t >= next.at) showMakkah(t, pinned, isDocked)
      else if (note) note.textContent = untilLabel(next.at - t)
    }, 30_000)
  }

  return {
    element: dialog,

    showGdacs(alert, detail, pin, docked) {
      const nodes: Node[] = []
      // The event type was previously spent only on the marker glyph, leaving
      // the kicker to say "disaster" — a word that adds nothing to a reader who
      // has just moused over the disaster layer.
      const type = EVENT_TYPE_EYEBROW[alert.eventtype]?.toLowerCase() ?? 'disaster'
      const others = (alert.affectedCountries?.length ?? 0) - 1
      const where = alert.country
        ? others > 0
          ? `${alert.country} +${others}`
          : alert.country
        : null
      nodes.push(kicker([type, alert.alertlevel?.toLowerCase(), where]))
      nodes.push(el('h2', 'island-sheet-title', alert.name || 'Disaster alert'))

      const { focal, secondary } = parseSeverityHero(alert)
      if (focal) nodes.push(hero(focal, secondary))

      // Exposure, from the `details` map the map downloaded on every load and
      // never opened. Only EQ and TC carry one, so this is silent on the
      // wildfires that make up most of the feed — absent, not broken.
      const population =
        detail?.criticalPopulation && detail.criticalPopulation > 0
          ? { n: detail.criticalPopulation, clause: detail.criticalClause }
          : detail?.widerPopulation && detail.widerPopulation > 0
            ? { n: detail.widerPopulation, clause: detail.widerClause }
            : null

      // A narrative already inlines these figures in prose, so on a pinned
      // sheet it replaces the exposure line rather than repeating it. Peek is
      // too short a glance for three sentences, and takes the number instead.
      if (pin && alert.narrative) {
        nodes.push(el('p', 'map-sheet-lead', alert.narrative))
      } else if (population) {
        const p = el('p', 'map-sheet-stat')
        p.append(
          el('strong', undefined, `≈${fmt.population(population.n)}`),
          ` people ${population.clause}`,
        )
        nodes.push(p)
      }

      if (pin) {
        if ((alert.affectedCountries?.length ?? 0) > 1) {
          nodes.push(el('p', 'map-sheet-meta', `Affects ${alert.affectedCountries.join(', ')}`))
        }
        nodes.push(
          el(
            'p',
            'map-sheet-meta',
            [displaySourceName(alert.source), fmt.shortDate(alert.fromDate)]
              .filter(Boolean)
              .join(' · '),
          ),
        )
        if (alert.reportUrl) {
          const a = readMore(alert.reportUrl, 'GDACS report')
          a.target = '_blank'
          a.rel = 'noopener noreferrer'
          nodes.push(a)
        }
      }
      render(nodes, pin, docked, { source: 'gdacs', id: detailKey(alert) })
    },

    showChokepoint(cp, pin, docked) {
      const nodes: Node[] = []
      const field = cp.primaryField
      const delta = cp.delta7vs90?.[field]
      nodes.push(kicker(['chokepoint', typeof delta === 'number' ? fmt.deltaLabel(delta) : null]))
      nodes.push(el('h2', 'island-sheet-title', cp.name))

      // The ratio alone says how far from normal without ever saying what is
      // moving. These are the counts it was computed from.
      const recent = cp.last7Avg?.[field]
      const base = cp.baseline90Avg?.[field]
      if (typeof recent === 'number') {
        const noun = VESSEL_NOUN[field]
        nodes.push(
          hero(
            `${fmt.vessels(recent)} ${noun}/day`,
            typeof base === 'number' ? `${fmt.vessels(base)} on the 90-day baseline` : undefined,
          ),
        )
      }

      if (pin) {
        // What happened leads, and the blurb — which *is* this card's
        // `standing` — closes the card, or leads where there is no account.
        // The order `showIndicator` keeps. No fetch, unlike there: the account
        // rides `/api/chokepoints.json`.
        nodes.push(...ledBy(cp.recent, cp.blurb))
        // The week's mean, which is the series the label on the map, the rail's
        // row and the indicator page all read: a day's count is noise.
        const week = straitSeries(cp)
        // Only where there is an account and the list is the stories it was
        // written from (`relatedCited`). Without an account the list is tag
        // matches, and it is tag matches again where an account's citations no
        // longer resolve: a dot for a story that merely mentions the strait
        // would claim a cause nobody wrote.
        const cited =
          cp.recent && cp.relatedCited
            ? citedOn(week?.periods, cp.asOf, cp.relatedArticles ?? [])
            : undefined
        nodes.push(movesRow((days) => straitReading(cp, days)))
        if (week) nodes.push(...recordNote(week.values, week.periods, cp.asOf, TRAFFIC_RECORD))


        // The week's mean of transits, with the baseline drawn across them. The
        // sheet could already state the delta; the line is what shows whether
        // it is a step change or the tail of a spike — and the cursor is what
        // lets a reader put a number on the day it turned. It drew the raw
        // daily counts, which on a strait running at four ships a day is a
        // comb, and beside moves read off the week's mean it would be a second
        // series under one heading.
        nodes.push(
          ...chartFigure({
            values: week?.values ?? [],
            periods: week?.periods ?? [],
            marks: cited?.marks,
            reference: cp.baseline90Avg?.n_total,
            referenceLabel: 'the 90-day average',
            // The line is all traffic, so its tone is all traffic's. It took
            // the headline class's: a strait short of tankers and over its
            // average in ships drew a falling line that ended above its rule.
            direction: cp.delta7vs90?.n_total,
            palette: 'straits',
            unit: 'vessels',
            step: 'days',
            ranges: cardRanges(week?.periods, cp.asOf),
            label: `Vessel transits a day at ${cp.name}, seven-day mean`,
            // The series is undifferentiated traffic — PortWatch publishes the
            // per-class split only as averages, never as a time series — so the
            // caption must stop it being read as the headline vessel class.
            caption: 'All vessel traffic, 7-day mean, against its 90-day average',
          }),
        )

        // What is moving, by class. PortWatch publishes the split as the two
        // averages the hero is drawn from, so this is those, per class: the
        // week, and how far it sits from that class's own 90 days. A blockade
        // and a slow week for bulk carriers are the same total and different
        // tables.
        const classes = (Object.keys(VESSEL_NOUN) as VesselField[]).filter(
          (f) => f !== 'n_total' && (cp.baseline90Avg?.[f] ?? 0) >= 1,
        )
        if (classes.length > 1) {
          const table = el('dl', 'map-sheet-classes')
          // The two columns, named once. `fmt.deltaLabel` spells the baseline
          // out on every figure, which is right for a kicker and four lines
          // deep in a column.
          const head = el('div', 'map-sheet-class is-head')
          head.append(el('dt', ''), el('dd', '', 'this week'), el('dd', 'map-sheet-class-delta', 'vs 90 days'))
          table.append(head)
          for (const f of classes) {
            const now7 = cp.last7Avg?.[f]
            const d = cp.delta7vs90?.[f]
            const row = el('div', 'map-sheet-class')
            row.append(
              el('dt', '', VESSEL_NOUN[f]),
              el('dd', '', typeof now7 === 'number' ? `${fmt.vessels(now7)}/day` : '—'),
              el(
                'dd',
                'map-sheet-class-delta',
                typeof d === 'number' ? classDelta(d) : '',
              ),
            )
            table.append(row)
          }
          nodes.push(table)
        }

        const phrase = cp.weather?.alert ? WEATHER_PHRASE[cp.weather.alert] : null
        if (phrase && cp.weather) {
          nodes.push(
            el(
              'p',
              'map-sheet-meta',
              `${phrase} — peak ${cp.weather.maxWave24hM} m in the past 24h`,
            ),
          )
        }

        nodes.push(
          el(
            'p',
            'map-sheet-meta',
            ['IMF PortWatch', fmt.shortDate(cp.asOf), fmt.lagLabel(cp.asOf)]
              .filter(Boolean)
              .join(' · '),
          ),
        )
        nodes.push(...relatedList(cp.relatedArticles ?? [], 'Related coverage', cited?.numbers))
        if (cp.recent && cp.blurb) nodes.push(el('p', 'map-sheet-standing', cp.blurb))
      }
      render(nodes, pin, docked)
    },

    showMarket(ex, pin, rangeDays, docked, opts) {
      const nodes: Node[] = []
      // The kicker carries freshness, because on a world map that is the first
      // ambiguity: at any given moment most exchanges are shut, and "+0.8%"
      // means something different twenty minutes into a session than it does
      // fourteen hours after one.
      // And, on a flagged exchange, what it was flagged for: the doubled tick
      // the reader pointed at is the question, and this is the answer a peek
      // has room for.
      const signal = opts?.signal
      nodes.push(
        kicker([
          'markets',
          fmt.sessionLabel(ex),
          ex.stale ? 'cached' : null,
          signal ? patternLabel(signal.pattern) : null,
        ]),
      )
      nodes.push(el('h2', 'island-sheet-title', ex.name))
      // The move is the focal, not the level.
      //
      // It was the other way round, and the card was contradicting its own map:
      // the mark is drawn from the move and nothing else, so the reader clicked
      // a percentage and was answered with an index level. `level` spans 1,086
      // to 3,319,522 across twenty-one currencies and is comparable with nothing
      // — including its own past, unless you already know the index. The move
      // is the only cross-comparable figure on the card. So Seoul's +4.40%, the
      // largest single-day move on earth that day, was set in small grey type
      // beside the index name while `7,096.89 KRW` took the headline.
      //
      // And it is the move the mark and the panel row state: over the range the
      // timeline is set to, through `exchangeReading`. With no range, or no
      // reading for it, it is the day's move off the payload. Tinted as the
      // tick is, flat included: a level day used to tint green.
      const heroDays = opts?.heroDays ?? rangeDays
      const reading = heroDays == null ? null : exchangeReading(ex, heroDays)
      const move = reading?.pct ?? ex.changePct
      const dir = marketDirection(move)
      nodes.push(
        hero(
          fmt.pctChange(move),
          [
            ex.indexName,
            fmt.indexLevel(ex.level, ex.currency),
            // The period, where it is not the day: nothing else on a card
            // opened from a mark says which one the figure is over. Only of a
            // reading over that period. With none the figure above is the last
            // session's move, and captioned `7 days` it was a day's fall
            // wearing a week's label over a row of dashes.
            reading && heroDays != null && heroDays > 1 ? `${heroDays} days` : null,
          ]
            .filter(Boolean)
            .join(' · '),
          dir < 0 ? 'neg' : dir > 0 ? 'pos' : undefined,
        ),
      )

      if (pin) {
        // The run itself, in its own figures and dates. The hero above is the
        // move over the timeline's range; a run is over its own sessions, and
        // a month-long slide read at the 3d step is a small number above a
        // large one unless the second is said to be a different thing.
        if (signal) {
          const p = signal.pattern
          nodes.push(
            el(
              'p',
              'map-sheet-flag',
              `${patternLine(p)} · ${fmt.shortDate(p.startDate)} to ${fmt.shortDate(p.endDate)}`,
            ),
          )
        }

        // One account per card. A flagged run's `commentary` is written about
        // that run from the stories it cites, so where there is one it is the
        // account and its citations are the list; the two are a pair. It is
        // often empty (the desk writes a cause only where the coverage carries
        // one), and then the card is the exchange's own, as before.
        const account = signal?.commentary || ex.recent
        // The dispatch's `standing` first, the catalog blurb behind it: the
        // hero prints `BIST 100`, `standing` is written against the index, and
        // the blurb answers about Borsa İstanbul.
        const definition = ex.standing || ex.blurb
        nodes.push(...ledBy(account, definition))
        nodes.push(movesRow((days) => exchangeReading(ex, days), heroDays))
        nodes.push(
          ...recordNote(ex.series?.values ?? [], ex.series?.periods ?? [], ex.asOf, PRICE_RECORD),
        )

        // A quarter of closes, with a rule where the drawn window started — the
        // same job the 90-day baseline does on a chokepoint. A day's move says
        // nothing about whether it is a blip or the shape of a decline.
        //
        // The tint follows the *window*, not the day. It used to take
        // `ex.changePct` while the rule sat at `values[0]`, which is two
        // different horizons in one chart: an index down 12% over the quarter
        // and up 0.3% today drew green, with its own line ending below its own
        // rule. The chart describes the line against the rule it draws, and the
        // hero above already states the day.
        //
        // `'open'` and `'window'` rather than the two figures, because the range
        // control moves what "the window" means. Computing them here would pin
        // both to the full quarter and leave a 30-session view drawing a rule at
        // a price outside its own domain, under a caption still claiming it was
        // the open.
        const values = ex.series?.values ?? []
        // The stories the card's one account was written from, on the line.
        // The run's citations where the run's commentary is the account, the
        // exchange's own where its `recent` is, and none where there is no
        // account: see the strait card.
        const window = cardWindow(ex.series?.periods, ex.asOf, rangeDays)
        const member = exchangeMember(ex)
        const lit =
          member && heroDays != null
            ? litPoints(
                member.periods,
                ex.asOf,
                sparkInput([member], heroDays, Date.now(), lastTradedDay([member]))?.start,
              )
            : undefined
        const cited = signal?.commentary
          ? citedOn(ex.series?.periods, ex.asOf, signal.citations, window)
          : ex.recent && ex.relatedCited
            ? citedOn(ex.series?.periods, ex.asOf, ex.relatedArticles ?? [], window)
            : undefined
        nodes.push(
          ...chartFigure({
            values,
            periods: ex.series?.periods ?? [],
            marks: cited?.marks,
            window,
            focus: lit,
            ranges: cardRanges(ex.series?.periods, ex.asOf),
            reference: 'open',
            referenceLabel: 'the window’s open',
            direction: 'window',
            palette: 'signed',
            // The same unit the hero prints beside the level, so the readout
            // and the card agree about what a number on this chart is.
            unit: ex.currency,
            step: 'sessions',
            label: `${ex.indexName} daily closes`,
            // The change and its dates are the readout's and the axis's, which
            // state them for whatever is actually drawn.
            caption: 'Daily closes',
          }),
        )

        nodes.push(
          el(
            'p',
            'map-sheet-meta',
            [ex.city, ex.sourceLabel, fmt.shortDate(ex.asOf), fmt.lagLabel(ex.asOf)]
              .filter(Boolean)
              .join(' · '),
          ),
        )
        nodes.push(
          ...(signal?.commentary
            ? relatedList(signal.citations, 'Read from', cited?.numbers)
            : relatedList(ex.relatedArticles ?? [], 'Related coverage', cited?.numbers)),
        )
        if (account && definition) nodes.push(el('p', 'map-sheet-standing', definition))
      }
      render(nodes, pin, docked)
    },

    /**
     * A currency, a metal or a coin from the ribbon.
     *
     * The ribbon can only afford a three-letter code, and a three-letter code is
     * not something most readers can place — PKR and IDR least of all. So the
     * card does the naming: it leads with what the thing is actually called, and
     * carries the quarter of closes behind the day's move, which is the only way
     * to tell a blip from a slide. Same shape as the exchange card, because it
     * is the same kind of fact.
     */
    showIndicator(entry, pin, rangeDays, docked) {
      const nodes: Node[] = []
      // A monthly series is stamped the first of its month, and `1 Sep` is read
      // as the day it was taken: the month, then, as the hero under it says.
      const when = !entry.asOf
        ? null
        : entry.step === 'months'
          ? fmt.monthLabel(entry.asOf)
          : fmt.shortDate(entry.asOf)
      nodes.push(kicker([entry.group, when]))
      nodes.push(el('h2', 'island-sheet-title', `${entry.flag} ${entry.name}`.trim()))

      /**
       * The hero states the same change, over the same window, in the same
       * units as the row that opened it — and until a browser was pointed at it
       * it stated none of the three.
       *
       * Measured on the live page: the rail printed `+35 pts` for a ceasefire
       * market and the card it opened printed **`+140.00%`** in green. Two
       * numbers about one thing, disagreeing about the unit (a percentage of a
       * percentage — the error `ribbonPoints` exists to end), about the period
       * (`entry.pct` is last-against-previous, while the row and the chart below
       * both draw the window the reader selected), and about whether a war
       * becoming likelier is good news.
       *
       * So it is derived from `sparkInput` — the rail's own arithmetic, over the
       * card's own window — rather than read off a field that answers a
       * different question.
       */
      // **The rail's window, not the chart's.** The chart draws more than this
      // and lights this part of it; floored to what the chart draws, the hero
      // printed a figure the row that opened it did not — see `CARD_DAYS`.
      const days = rangeDays ?? CARD_DAYS
      // A row that reads over a period of its own (`TickerEntry.own`: a monthly
      // rate, a lab's score) states that reading and names its period. The
      // rail's range holds no two observations of it, and measured against one
      // the hero printed a percentage of a percentage.
      const own = entry.own
      // `entry.edge` too, or the card and the row it opened from window against
      // two different right edges — the disagreement this hero was rewritten to
      // end, coming back through the other door.
      const drawn = own ? null : sparkInput([entry], days, Date.now(), entry.edge)
      const ends = drawn?.ends
      const windowPct = own
        ? own.pct
        : ends && ends[0] !== 0
          ? ((ends[1] - ends[0]) / Math.abs(ends[0])) * 100
          : entry.pct
      const focal = own
        ? own.figure
        : entry.unit === '%' && ends
          ? ribbonPoints(ends[1] - ends[0])
          : fmt.pctChange(windowPct)
      const level = Number.isFinite(entry.level) ? fmt.quoteLevel(entry.level, entry.unit) : null
      const heroTone = marketDirection(
        own ? own.pct : ((drawn && readingOf(drawn, entry.unit)?.pct) ?? windowPct),
      )
      /**
       * The same sign the row already carries.
       *
       * `sparkInto` tints every `.map-markets-move` by `toneClass(pct)` —
       * green, red or the flat grey-blue — with no exemption for `odds` or
       * `attention`; there is no `--cat` override for those two blocks
       * anywhere in this stylesheet. So a card that went neutral for exactly
       * those two groups was disagreeing with the row that opened it: a
       * reader saw a coloured move on the rail and pressed through to find it
       * gone, on the two rows most likely to prompt a closer look.
       */
      // A question's figure is its probability, as it is on the rail: how far it
      // came is second to where it stands.
      const leads = entry.group === 'odds' && level ? level : focal || level || ''
      nodes.push(
        hero(
          // A row with no move to state leads with what it stands at.
          leads,
          [
            // The label is dropped where it is merely the name shortened — a
            // question repeated under its own heading is not a second fact.
            entry.name.startsWith(entry.label) ? null : entry.label,
            [focal, level].find((figure) => figure && figure !== leads) ?? null,
            // `%` is already on the level, and so is a bare `$`; anything else
            // says what the level is measured in and is worth the characters.
            entry.unit === '%' || priced(entry.unit)?.per === '' ? null : entry.unit,
            own?.period,
            // A weekly series has no pair of observations inside a range under
            // two weeks, and the figure above is then its last step: a week.
            !own && !ends && entry.step === 'weeks' ? 'on the week' : null,
          ]
            .filter(Boolean)
            .join(' · '),
          // The row's tone, by the row's reading and its flat band: a
          // currency at `+0.02%` was green here and neutral on the rail.
          leads === level || heroTone === 0 ? undefined : heroTone < 0 ? 'neg' : 'pos',
        ),
      )

      // Before the chart, because a reader who cannot name the instrument
      // cannot read the line either. Since 2026-08-08 this is normally the
      // dispatch's `standing`, written per row — see `TickerEntry.note`.
      //
      // `.map-sheet-standing` rather than `.map-sheet-lead`: this sentence is
      // definitional ("what a Polymarket contract is"), not a claim about the
      // world, and the reader's actual answer — the figure above and the chart
      // and table below — is what the card exists to show. Full body weight on
      // a paragraph of background reads as though the definition outranks the
      // data it is only there to make legible.
      //
      // **What happened takes this place where there is an account of it**, and
      // the definition goes to the card's foot (2026-12-25). It stood here
      // always, so a card on Iran opened by explaining Wikipedia readership and
      // ended on the blockade. The one paragraph is swapped for the other, so
      // an account that arrives after the card is open moves nothing below it
      // by more than a line.
      const about = entry.note ? el('p', 'map-sheet-standing', entry.note) : null
      const lead = el('div', 'map-sheet-account')
      const foot = el('div', 'map-sheet-foot')
      if (about) lead.append(about)
      nodes.push(lead)
      const tell = (recent: string | undefined): void => {
        if (!recent) return
        lead.replaceChildren(el('p', 'map-sheet-lead', recent))
        if (about) foot.replaceChildren(about)
      }

      if (pin) {
        // A monthly row's reading is its last month against the one before, so
        // that step is what its chart lights. A lab's is over ninety days of
        // releases, which no count of them is.
        const lastStep = !!own?.figure && entry.step === 'months'
        const lit =
          own || rangeDays === undefined
            ? undefined
            : litPoints(entry.periods, entry.asOf, drawn?.start)
        nodes.push(
          ...chartFigure({
            values: entry.values,
            periods: entry.periods,
            // The whole published line for a row with a period of its own, and
            // tinted the way its hero went: there is no window to draw a rule
            // at the open of, and `'window'` would colour two years of a rate
            // by where it began, against a hero about its last month.
            // Whichever branch: a row that states its step in points draws a
            // table and a readout in points. Left out, the chart takes it from
            // the unit, so a `%` row is never a percentage of a percentage.
            change: entry.change,
            ...(own
              ? {
                  window: 0,
                  direction: Math.sign(own.pct),
                  ...(lastStep ? { focus: 2, reference: 'open' as const } : {}),
                }
              : {
                  window: cardWindow(entry.periods, entry.asOf, rangeDays),
                  focus: lit,
                  ranges: cardRanges(entry.periods, entry.asOf),
                  reference: 'open' as const,
                  referenceLabel: 'the window’s open',
                  direction: 'window' as const,
                }),
            palette: 'signed',
            // Without this the readout said "4,057.62" and the hero two lines
            // above said "$/oz" — the card naming the unit once and then
            // quoting thirty values that could have been anything.
            // The series' own unit where it has one: an inverted currency's line
            // is the reciprocal of the level the hero states.
            unit: entry.seriesUnit ?? entry.unit,
            step: entry.step ?? 'days',
            label: entry.name,
            caption: own
              ? (STEP_CAPTION[entry.step ?? ''] ?? '')
              : entry.step === 'weeks'
                ? 'Weekly'
                : 'Daily',
          }),
        )

        // On the metals, the threshold the price is actually being read for.
        // Nothing else on this card answers it, and the arithmetic is already
        // sitting in the hero figure directly above.
        const n = nisab(entry)
        if (n) {
          nodes.push(
            el(
              'p',
              'map-sheet-meta',
              `Zakat nisab · $${fmt.grouped(n.value[0])} – $${fmt.grouped(n.value[1])}`,
            ),
          )
          nodes.push(
            el(
              'p',
              'map-sheet-note',
              `${n.grams[0]}–${n.grams[1]} g of ${n.metal}: the schools differ on the weight`,
            ),
          )
        }

        // A company's market value, a lab's likely range: what the card's one
        // number does not say about it.
        for (const fact of entry.facts ?? []) nodes.push(el('p', 'map-sheet-meta', fact))

        if (entry.sourceLabel) nodes.push(el('p', 'map-sheet-meta', entry.sourceLabel))

        // The provenance disclosure, where the block carries one. Below the
        // chart rather than above it: it qualifies the number, and putting it
        // where `standing` goes would make the card open on a disclaimer.
        if (entry.caveat) nodes.push(el('p', 'map-sheet-note', entry.caveat))

        /**
         * What has actually happened, and the stories it was read from.
         *
         * **This is the crossreference the rail did not have.** The chokepoint,
         * exchange and conflict cards have all carried a related-coverage list
         * for a long time; the indicator card rendered kicker → title → hero →
         * note → chart → source and stopped, on a surface whose ids are exactly
         * the ones the entity pages are keyed on. A reader could see that Brent
         * had moved 14% and had no route from that number to a single word
         * about why.
         *
         * Fetched rather than carried on the rail's payload because it is only
         * ever wanted once a card is open, and `/api/entity/{id}.json` is the
         * blob the article strip and the story card already fetch through the
         * same in-memory cache. The card renders complete without it and grows
         * when it lands, so a slow network costs a paragraph rather than the
         * card.
         */
        const seq = ++indicatorSeq
        const host = el('div', 'map-sheet-dispatch')
        nodes.push(host, foot)
        // An account carried on the row's own payload (a company's) is printed
        // as it stands. There is no entity record behind such a row, so the
        // fetch below would be a request that can only miss.
        const account = entry.account
        tell(account?.recent)
        if (account?.related?.length) {
          // `Read from` only where the build says the list is that account's
          // citations: an account can outlive them, and then the list is the
          // stories about the company.
          host.append(
            ...relatedList(
              account.related,
              account.recent && account.cited ? 'Read from' : 'Related coverage',
            ),
          )
        }
        if (!account) void fetchEntity(entry.id).then((record) => {
          // A second row pressed while this was in flight owns the sheet now.
          // Same guard, and for the same reason, as `_disclosure.ts`'s.
          if (!record || seq !== indicatorSeq || !host.isConnected) return
          const grown: Node[] = []
          tell(record.recent)
          // The cited stories, which are the ones the sentence above was built
          // from — not every article mentioning the instrument. `mentions` is
          // that, and this card does not carry it: a "Full record →" link used
          // to send a reader from here to the standalone `/e/{id}` page, which
          // leaves the map for a full, differently-themed document — the
          // ceremony this whole interface exists to avoid for a card opened in
          // place. Removed rather than converted to an in-place disclosure,
          // since `mentions` is not the crossreference this card is answering
          // (that is `cited`, above); a reader who wants the full record can
          // still reach it from an article's own entity strip.
          const cited = record.cited ?? []
          if (cited.length) grown.push(...relatedList(cited, 'Read from'))
          host.replaceChildren(...grown)
          // The card grew after `placeDocked` last measured it — the fetch above
          // resolves well after `open()`'s own clamp, so the dispatch paragraph
          // and the related list landed below whatever `window.innerHeight`
          // allowed at open time. Re-clamping is a no-op off `isDocked`/`dialog.open`
          // for a peek or a card the reader has since closed.
          placeDocked()
        })
      }
      render(nodes, pin, docked)
    },

    /**
     * An upcoming calendar event. No chart path is invoked anywhere in here —
     * see `TrendEvent` and `eventRow` in `markets.ts` for why: there is no
     * series, so there is nothing for `chartFigure`/`sparkInput` to draw.
     * `standing`, `recent` and `relatedArticles` all ride the list payload
     * already, unlike an indicator's — so unlike `showIndicator` this needs no
     * `fetchEntity` round trip; the card renders complete on the first paint.
     */
    showEvent(entry, pin, docked) {
      const nodes: Node[] = []
      const daysUntil = daysUntilEvent(entry.date)
      // `hero()` is sized for the card's defining figure — a price, a level, a
      // casualty count — and a countdown is not that: it is a second reading of
      // the date the kicker already states, in the same three characters the
      // rail row prints it in. At `h2` it dwarfed the event's own title, so it
      // joins the kicker as its third clause instead, on the row's own words —
      // but only inside `eventCountdown`'s relative range (`in Nd`, "today",
      // "tomorrow"). Past 13 days out the function falls back to a short date,
      // which would just restate `fullDate` a second time on the same line.
      const countdown = eventCountdown(daysUntil, entry.date)
      const relative = daysUntil <= 13
      nodes.push(kicker([entry.institution, fmt.fullDate(entry.date), relative ? countdown : null]))
      nodes.push(el('h2', 'island-sheet-title', entry.title))

      // Definitional, same reasoning as the indicator card above: what an FOMC
      // decision *is* stays true for years, and is not why a reader opened
      // this card today. `entry.recent` — why *this* occurrence matters — is
      // the actual claim about the world, so it keeps full weight below.
      // So on the open card it follows the account, and stands alone on a peek.
      const definition = entry.standing ? el('p', 'map-sheet-standing', entry.standing) : null
      if (pin && entry.recent) nodes.push(el('p', 'map-sheet-lead', entry.recent))
      else if (definition) nodes.push(definition)
      if (pin) {
        nodes.push(...relatedList(entry.relatedArticles ?? [], 'Related coverage'))
        if (entry.recent && definition) nodes.push(definition)
      }
      render(nodes, pin, docked)
    },

    showConflict(event, windowLabel, pin, docked) {
      const nodes: Node[] = []
      nodes.push(
        kicker(['conflict', event.subEvent?.replace(/_/g, ' ') || null, event.country || null]),
      )
      nodes.push(el('h2', 'island-sheet-title', dyad(event)))
      nodes.push(hero(casualtyLine(event)))

      if (pin) {
        const proper = distinctConflictName(event)
        if (proper) nodes.push(el('p', 'map-sheet-meta', proper))
        if (event.notes) nodes.push(el('p', 'map-sheet-lead', event.notes))
        const sources = event.numSources ?? 0
        const meta: Array<string | null> = ['UCDP', event.eventDate ? fmt.shortDate(event.eventDate) : null, event.location || null]
        if (sources > 0) meta.push(`${sources} source${sources === 1 ? '' : 's'}`)
        if (windowLabel) meta.push(windowLabel)
        nodes.push(el('p', 'map-sheet-meta', meta.filter(Boolean).join(' · ')))
        // The conflict feed trails real time by months. Saying so in the sheet is
        // the difference between a dated record and a false "now".
        nodes.push(el('p', 'map-sheet-note', 'Not live: records are published on a lag'))
      }
      render(nodes, pin, docked, { source: 'conflict', id: event.id })
    },

    /**
     * The genocide card.
     *
     * Different from every other sheet here in one way that matters: there is
     * no number. The others open on a magnitude — dead, displaced, vessels a
     * day, percent off baseline — because the reader's first question is how
     * big. Here the reader's first question is *who says so*, and answering it
     * with a casualty figure would put the map in the position of arguing the
     * case rather than reporting a finding. So the hero line is the body that
     * made the determination, the card carries the document, the date and the
     * finding in the body's own terms, and the link goes to where it can be
     * read in full. The map asserts nothing it did not source.
     */
    showGenocide(situation, pin, docked) {
      const nodes: Node[] = []
      nodes.push(kicker(['genocide', `UN finding · ${fmt.fullDate(situation.date)}`]))
      nodes.push(el('h2', 'island-sheet-title', situation.name))
      // Not `hero()`. That treatment is sized for a figure — three characters
      // and a unit — and the body's name is thirteen words, which at h2 became
      // the largest thing on a card whose subject is the place. It is still
      // the first line after the title, because who made the finding is the
      // first question; it just does not have to be set in display type to be.
      nodes.push(el('p', 'map-sheet-authority', situation.body))
      nodes.push(
        el('p', 'map-sheet-meta', `Ongoing since ${fmt.monthLabel(situation.since)}`),
      )

      if (pin) {
        nodes.push(el('p', 'map-sheet-lead', situation.summary))
        nodes.push(el('p', 'map-sheet-meta', situation.document))
        const links = el('p', 'map-sheet-links')
        links.append(readMore(situation.url, 'Read the finding'))
        if (situation.iso2 && situation.profile) {
          links.append(readMore(`/country/${situation.iso2}`, `${situation.profile} in profile`))
        }
        nodes.push(links)
      }
      render(nodes, pin, docked)
    },

    /**
     * A thermal anomaly.
     *
     * The card's whole job is to state what the instrument saw and stop, because
     * the one thing a thermal detection cannot tell you is what was burning. A
     * strike, a wildfire, a crop fire and a refinery flare are the same reading —
     * so the mark is drawn only where a story stands beside it, and the card says
     * how far away that story is rather than implying the two are the same thing.
     *
     * Peek answers what a resting pointer is asking: how hot, how far, how long.
     * Pinned adds the caveat, the provenance, and a route to the pass itself, so
     * a reader can check the claim against NASA's own map rather than taking it
     * from us.
     */
    showThermal(event, pin, docked) {
      const nodes: Node[] = []
      nodes.push(
        kicker([
          'thermal',
          event.daynight === 'N' ? 'night pass' : 'day pass',
          `${event.confidence} confidence`,
        ]),
      )
      nodes.push(
        el(
          'h2',
          'island-sheet-title',
          event.near ? `Heat near ${event.near}` : 'Heat signature',
        ),
      )

      // Radiative power is the figure, and the pixel count is what makes it
      // legible: 40 MW over one pixel and over twenty are very different fires.
      const pixels = `${fmt.grouped(event.pixels)} pixel${event.pixels === 1 ? '' : 's'}`
      const distance = Number.isFinite(event.nearKm) ? `${event.nearKm} km from the story` : null
      nodes.push(hero(`${thermalPower(event.frp)} MW`, [pixels, distance].filter(Boolean).join(' · ')))

      // How long this place has been alight. "First seen on this pass" is the
      // common case and worth saying outright — it is the difference between a
      // new event and something the map has been watching for days.
      const spell = el('p', 'map-sheet-stat')
      if (event.persistDays <= 1) {
        spell.append(el('strong', undefined, 'First seen'), ' on this pass')
      } else {
        spell.append(
          el('strong', undefined, `${event.persistDays} days`),
          event.escalating ? ' alight, and burning well above its own baseline' : ' alight',
        )
      }
      nodes.push(spell)

      if (pin) {
        nodes.push(
          el(
            'p',
            'map-sheet-lead',
            'Heat, not its cause: a strike, a wildfire and a gas flare read the same',
          ),
        )
        nodes.push(
          el(
            'p',
            'map-sheet-meta',
            [
              'NASA FIRMS',
              event.satellites?.length ? `VIIRS/${event.satellites.join(', ')}` : 'VIIRS',
              '375 m pixels',
              `${makkahClock(event.t)} · ${fmt.relativeTime(event.t)}`,
            ]
              .filter(Boolean)
              .join(' · '),
          ),
        )
        // The pass itself, on NASA's own map, so the reader can check us. Zoomed
        // in enough to see the individual detections this event was clustered
        // from rather than the region they sit in.
        const link = readMore(
          `https://firms.modaps.eosdis.nasa.gov/map/#d:24hrs;@${event.lng},${event.lat},9z`,
          'This pass on FIRMS',
        )
        link.target = '_blank'
        link.rel = 'noopener noreferrer'
        nodes.push(link)
        // The stories that make this mark publishable. The nearest one's distance
        // is already in the hero, which is the calibration that matters — the
        // join is 75 km wide and the card has to admit it.
        nodes.push(...relatedList(event.related ?? [], 'Reported near here'))
      }
      render(nodes, pin, docked, { source: 'thermal', id: event.id })
    },

    /**
     * An IPC-classified area.
     *
     * Two things make this card different from every other one here, and both are
     * about the gap between what the mark says and what the reader will assume.
     *
     * **It leads with the classification, then immediately dates it.** Every other
     * overlay on this map is a statement about now — a strait running today, an
     * exchange that moved this morning, a pass a satellite made this afternoon.
     * This is a determination made on a month that can be eleven months back, and
     * a reader who takes "Emergency" as current without knowing that is reading
     * the mark wrong. So the vintage is not provenance filed at the bottom; it is
     * the line under the figure.
     *
     * **And where the phase and the caseload disagree, the caseload leads.** Gaza's
     * four areas classify at Phase 3 while the same analysis counts tens of
     * thousands of people in Phase 5 — because an area phase is a threshold on the
     * whole population, so a district can hold a Catastrophe caseload and classify
     * at Crisis. That is a correct use of the scale and it is the single most
     * misleading thing this card could print without comment, since a mark drawn
     * for its Catastrophe caseload would otherwise read as the mildest on the
     * layer. `publishable` in `scripts/lib/ipc.js` carries the same argument for
     * why the mark exists at all.
     */
    showFamine(area, pin, docked) {
      const nodes: Node[] = []
      const catastrophe = area.pop?.p5 ?? 0
      nodes.push(
        kicker([
          'famine',
          // "IPC Phase 4", not "IPC emergency" — lowercasing the phase name turns
          // a classification into a description, and "IPC emergency" reads as an
          // emergency *at* the IPC. The name in full is on the line below.
          `IPC Phase ${area.phase}`,
          // Not "8.9 months" — the analysis is published to the month, so a
          // decimal claims a precision the source does not have.
          `analysis ${area.vintage}`,
        ]),
      )
      nodes.push(el('h2', 'island-sheet-title', area.area))

      // The hero is the caseload the mark is really about, which is not always the
      // one the phase names. Where the IPC counts anyone in Catastrophe that is
      // the figure; otherwise it is the Emergency caseload the phase refers to.
      if (catastrophe > 0) {
        nodes.push(
          hero(fmt.grouped(catastrophe), `in Phase 5 · Catastrophe — of ${
            fmt.grouped(area.pop?.total ?? 0)
          } assessed`),
        )
      } else if ((area.pop?.p4 ?? 0) > 0) {
        nodes.push(
          hero(fmt.grouped(area.pop.p4 ?? 0), `in Phase 4 · Emergency — of ${
            fmt.grouped(area.pop?.total ?? 0)
          } assessed`),
        )
      }

      // The classification, and the window it describes. Printed together because
      // apart they are each half a fact: "Emergency" with no window is undated,
      // and a window with no phase is a date range with nothing in it.
      const standing = el('p', 'map-sheet-stat')
      standing.append(
        el('strong', undefined, `Phase ${area.phase} · ${area.phaseName}`),
        area.from && area.to ? ` for ${fmt.monthLabel(area.from)} – ${fmt.monthLabel(area.to)}` : '',
      )
      nodes.push(standing)

      if (pin) {
        // The sentence that stops the mark being misread. Only where the two
        // disagree — printing it everywhere would make the exception look like the
        // rule, and on a Phase 4 area with no Catastrophe caseload it says nothing.
        if (catastrophe > 0 && area.phase < 5) {
          nodes.push(
            el(
              'p',
              'map-sheet-lead',
              `Phase ${area.phase} is the area as a whole. Some people in it are in Phase 5.`,
            ),
          )
        }
        // Whether the same analysis has a forward statement covering now. This is
        // the difference between a classification that ran out and one that was
        // extended, which is exactly what a reader weighing an old vintage needs.
        const forward = el('p', 'map-sheet-stat')
        if (area.supersededBy) {
          forward.append(
            el('strong', undefined, 'Projected'),
            ` through ${fmt.monthLabel(area.supersededBy.to)} by the same analysis`,
          )
        } else {
          forward.append(el('strong', undefined, 'No current projection'))
        }
        nodes.push(forward)

        nodes.push(
          el(
            'p',
            'map-sheet-meta',
            [
              'IPC / Cadre Harmonisé, via OCHA HDX',
              area.level1 || null,
              // IPC's own 1–3 evidence rating, in words. A bare "2" on a card is a
              // number with no scale attached to it.
              area.confidence ? `${FAMINE_CONFIDENCE[area.confidence] ?? '—'} evidence` : null,
              area.prolongedCrisis ? 'protracted crisis' : null,
              `${area.ageMonths < 1 ? 'under a month' : `${Math.round(area.ageMonths)} months`} old`,
            ]
              .filter(Boolean)
              .join(' · '),
          ),
        )
        const links = el('p', 'map-sheet-links')
        const ipcLink = readMore(
          `https://www.ipcinfo.org/ipc-country-analysis/en/?country=${area.iso3}`,
          'This analysis on IPC',
        )
        ipcLink.target = '_blank'
        ipcLink.rel = 'noopener noreferrer'
        links.append(ipcLink)
        if (area.iso2) links.append(readMore(`/country/${area.iso2}`, 'Country in profile'))
        nodes.push(links)
      }
      render(nodes, pin, docked, { source: 'famine', id: area.id })
    },

    /** A health zone's confirmed cases, and how many are of the last four weeks. */
    showOutbreak(zone, pin, docked) {
      const nodes: Node[] = [
        kicker(['Ebola', 'health zone', `to ${dayLabel(zone.asOf)}`]),
        el('h2', 'island-sheet-title', zone.name),
        hero(fmt.grouped(zone.cases), zone.cases === 1 ? 'confirmed case' : 'confirmed cases'),
      ]
      const added = zone.cases - zone.before
      const recent = el('p', 'map-sheet-stat')
      recent.append(el('strong', undefined, added > 0 ? fmt.grouped(added) : 'None'), ' in the last four weeks')
      nodes.push(recent)
      if (pin) {
        nodes.push(el('p', 'map-sheet-meta', 'DR Congo Ministry of Health, INRB-UMIE, via OCHA HDX · boundaries DSNIS, ODbL'))
        const links = el('p', 'map-sheet-links')
        links.append(readMore('/country/CD', 'DR Congo in profile'))
        nodes.push(links)
      }
      render(nodes, pin, docked, { source: 'outbreak', id: zone.id })
    },

    showVolcano(volcano, pin, docked) {
      const nodes: Node[] = [
        kicker(['volcano', volcano.country]),
        el('h2', 'island-sheet-title', volcano.name),
      ]
      const state = el('p', 'map-sheet-stat')
      state.append(el('strong', undefined, volcano.fresh ? 'New activity' : 'Still erupting'), ` · ${dayLabel(volcano.at)}`)
      nodes.push(state)
      if (pin) {
        nodes.push(el('p', 'map-sheet-meta', 'Smithsonian / USGS Weekly Volcanic Activity Report'))
        const link = readMore(`https://volcano.si.edu/volcano.cfm?vn=${volcano.id}`, 'This volcano at the Smithsonian')
        link.target = '_blank'
        link.rel = 'noopener noreferrer'
        nodes.push(link)
      }
      render(nodes, pin, docked, { source: 'volcanoes', id: volcano.id })
    },

    close() {
      pinned = false
      if (dialog.open) dialog.close()
    },
    isOpen: () => dialog.open,
    isPinned: () => pinned,
    showMakkah,
    dockTo(anchor) {
      dockAnchor = anchor
    },
    destroy() {
      stopMakkah()
      window.removeEventListener('resize', onReflow)
      // The two the docked mode wired by hand. `show()` gave us the card
      // without the platform's Escape or light dismiss, and a listener left on
      // `document` outlives the island that needed it.
      document.removeEventListener('keydown', onDocKey)
      document.removeEventListener('pointerdown', onDocDown, true)
      dialog.remove()
    },
  }
}
