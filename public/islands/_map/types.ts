// Shapes of the four feeds the map draws, and the one curve they all age on.
//
// These used to live next to the canvas renderer that consumed them. MapLibre
// replaced that renderer, but the payloads are unchanged — they are the build's
// published output — so the types outlived the drawing code and belong on their
// own rather than inside whichever module happens to read them.
//
// The three overlay feeds are *not* declared here. `/api/gdacs.json`,
// `/api/chokepoints.json` and `/api/conflict.json` are the same blobs the app
// reads, and `shared/types.ts` already describes them in full — down to the
// `${eventtype}:${eventid}` keying of the GDACS detail map and the units on
// `maxWave24hM`. What used to sit here was a hand-narrowed copy: it declared
// ten of GdacsAlert's nineteen fields and omitted `severityValue`, which is the
// number that tells an M6.2 from an M4.5. Re-exporting the real types means the
// map can only fall behind the payload if the payload's own type does.
export type {
  Chokepoint,
  ChokepointCounts,
  ChokepointWeather,
  ConflictEvent,
  GdacsAlert,
  GdacsDetail,
  GdacsEventType,
  VesselField,
} from '@shared/types'

// Same reasoning one layer over: `/api/genocide.json` is the build's published
// output of `GENOCIDE_MARKED`, so the map reads the record's own type rather
// than a copy of it that can fall behind.
export type { GenocideFinding, GenocideSituation } from '@shared/genocide'

import { DIVERGENCE_NOTABLE } from '@shared/source-framing'
import type { Chokepoint } from '@shared/types'

/** A story from `/api/map.json`. */
export interface MapPoint {
  lat: number
  lng: number
  /** Event time in ms — when the thing happened, not when we published. */
  t: number
  /** Raw eventCoverage. Kept for display; `w` is what drives the radius. */
  c: number
  cat: string
  slug: string
  title: string
  loc: string
  /** Number of sources the article cites. */
  n: number
  /**
   * Coverage as a 0..1 percentile rank across the window, computed at build
   * time. Absent when the story carries no coverage figure at all — which is
   * different from carrying a low one, and the map renders it differently.
   */
  w?: number
  /**
   * One of its day's most covered stories, for the list to set larger. Ranked
   * inside the day because coverage takes one to arrive: over the window, the
   * largest were never among the stories a reader sees first. Absent otherwise.
   */
  b?: 1
  /** Sentiment spread across the outlets covering the story, 0..~1. */
  d?: number
  /**
   * The move the story's card charts, for its row's meta line: the series'
   * short name (`l`), the move (`m`, a percentage, or points where `u` says
   * so). Built from the card's own series and model (`storyFigure`,
   * `build.js`); absent on a story with no series and on the archive's.
   * `s` is the line itself, thinned to a score of points on a 0–99 scale:
   * enough for a shape a word long, and no reading is taken off it. `p` is the
   * decimals a move in points is printed in (`SeriesModel.places`). `t` is a
   * record's reading, printed as it is and in no tone.
   */
  f?: { l: string; m: number; t?: string; u?: 'pts'; p?: number; s?: number[] }
  /**
   * The countries the story is about, ISO2, the one to show first in front
   * (`storyCountries`, `scripts/build/country-at.js`). Absent where the prose
   * names none and the dateline is at sea.
   */
  k?: string[]
}

/**
 * A chokepoint as *this* endpoint serves it.
 *
 * `scripts/build.js` enriches the shared snapshot with matching zuhd coverage
 * before writing `/api/chokepoints.json`, so the web payload is a superset of
 * the one the app reads. The extra field lives here rather than in `shared/`
 * because only the web build produces it.
 */
export interface MapChokepoint extends Chokepoint {
  relatedArticles?: Array<{
    slug: string
    title: string
    date?: string
    dateFormatted?: string
  }>
  /** The list is the stories `recent` was written from, not tag matches. */
  relatedCited?: boolean
}

/**
 * A stock exchange as `/api/markets.json` serves it.
 *
 * Declared here rather than re-exported from `shared/`, unlike the four feeds
 * above, because there is nothing in `shared/` to re-export: this payload is
 * assembled by `scripts/fetch-markets.js` from `scripts/lib/market-metadata.js`,
 * both plain JS, and the app does not read the endpoint. The rule in the header
 * is about not keeping a hand-narrowed *copy* of a type that already exists —
 * with no other declaration to fall behind, this is the declaration.
 *
 * Exchanges the catalog knows about but cannot source are absent from the
 * payload entirely. See `market-metadata.js` for which, and why.
 */
export interface MapExchange {
  id: string
  /** The institution — "Saudi Exchange". */
  name: string
  /** The index quoted — "TASI". These differ and the card shows both. */
  indexName: string
  /**
   * The city, already through `displayLocation` at build time — so this reads
   * `Yafa`, not `Tel Aviv`. The catalog keeps the untranslated string; only the
   * published payload is renamed, the same way map points are.
   */
  city: string
  iso2: string
  lat: number
  lng: number
  /** Most recent close, in `currency`. */
  level: number
  /** Signed percent change against the prior close. 1.25 means +1.25%. */
  changePct: number
  currency: string
  /** IANA zone, and the basis for whether the exchange is trading right now. */
  tz: string
  /** Local wall-clock "HH:MM" bounds of the regular session. */
  sessionStart: string
  sessionEnd: string
  /** Trading weekdays, `Date.getDay()` convention — 0 is Sunday. */
  days: number[]
  /**
   * `'islamic'` where the exchange shuts for the two Eids. Absent everywhere
   * else, because no other holiday is modelled — see `_map/hijri.ts`.
   */
  holidays?: string
  series: { periods: string[]; values: number[] }
  /** Date of the most recent close, `YYYY-MM-DD`. */
  asOf: string
  sourceLabel: string
  /** The catalog's hand-written sentence — why this exchange is worth watching.
   *  Written for someone who already knows the ticker, which is exactly the
   *  reader it does not serve. The fallback, not the card's first choice. */
  blurb: string
  /** What the index *is*, from the indicator dispatch. It used to be the blurb
   *  verbatim (`narrate-indicators.js` seeded it and never regenerated), so the
   *  card carried only one of the two; it is now written against the index
   *  rather than the exchange, because the card headlines `BIST 100` and the
   *  blurb answered about Borsa İstanbul. Absent on a build older than that. */
  standing?: string
  /** Why the index moved, tied to recent coverage. Joined on by `build.js`
   *  from the indicator dispatch; absent on an exchange the 04:00 stage has
   *  not reached, and on any build older than that stage. */
  recent?: string
  /** Set when the figure came from the fetcher's last-good cache. */
  stale?: boolean
  relatedArticles?: Array<{
    slug: string
    title: string
    date?: string
    dateFormatted?: string
  }>
  /** The list is the stories `recent` was written from, not tag matches. */
  relatedCited?: boolean
}

/**
 * One company out of `/api/companies.json`, the app's `largest companies`
 * list. The money block's `companies` row reads it; the app owns the contract.
 */
export interface MapCompany {
  id: string
  name: string
  /** What it does, in two or three words: `AI chips`. */
  about: string
  iso2: string
  currency: string
  level: number
  /** What the whole company is worth at that close, in US dollars. */
  marketValue?: number
  asOf: string
  series: { periods: string[]; values: number[] }
  sourceLabel?: string
  /** The catalog's sentence saying what the company is. */
  blurb?: string
  /** The desk's account of the share, where it wrote one. */
  recent?: string
  relatedArticles?: Array<{ slug: string; title: string }>
  /** True where `relatedArticles` are the stories `recent` was written from. */
  relatedCited?: boolean
}

/**
 * One lab out of `/api/ai-models.json`: the best score any of its models has
 * on Epoch AI's capability index, and that best at each release that raised
 * it. A lab, never a model: see `mobile/lib/ai-models.ts`.
 */
export interface AiLab {
  id: string
  name: string
  iso2: string
  blurb: string
  /** The model that holds the lab's best score. */
  model: string
  score: number
  /** The score's likely range, where the index gives one. */
  low?: number
  high?: number
  /** The day that model was released, `YYYY-MM-DD`. */
  asOf: string
  series: { periods: string[]; values: number[]; models: string[] }
}

export interface AiModels {
  generated: string
  source?: string
  license?: string
  labs: AiLab[]
}

/**
 * A thermal anomaly as `/api/firms.json` serves it.
 *
 * Declared here rather than re-exported from `shared/`, for the reason
 * `MapExchange` gives: there is nothing in `shared/` to fall behind. The payload
 * is assembled by `scripts/fetch-firms.js` from `scripts/lib/firms.js` and
 * joined to coverage by `build.js`. **The app reads it too** (since 2026-09-13),
 * so `near` and `relatedArticles` keep the app's shapes and the web's extras are
 * additive (`nearKm`, `related`).
 *
 * Every event in the published payload has at least one `relatedArticles` entry —
 * that is the layer's whole claim, and an anomaly with nothing to corroborate is
 * dropped at build time rather than drawn.
 */
export interface ThermalEvent {
  id: string
  lat: number
  lng: number
  /** Earliest acquisition in the cluster, ms. What the scrubber filters on. */
  t: number
  /** Latest acquisition, ms. Equal to `t` for a single-pass detection. */
  tEnd: number
  /** Total fire radiative power across the cluster, MW. Drives the mark's size. */
  frp: number
  /** The hottest single pixel, MW. */
  frpPeak: number
  /** Detections in the cluster. A 375 m pixel each. */
  pixels: number
  /** The best confidence in the cluster. Drives the mark's opacity. */
  confidence: 'low' | 'nominal' | 'high'
  /** Whether the peak pixel was a day or night pass. Night is the cleaner read. */
  daynight: 'D' | 'N'
  /**
   * Distinct days this location has been alight across the fetcher's window.
   *
   * 1 means it appeared on this pass. Anything at or above
   * `PERSIST_DROP_DAYS` only survives because it is burning far harder than its
   * own baseline — see `escalating`, and `lib/firms.js` for why a plain day count
   * would delete every large wildfire.
   */
  persistDays: number
  /** Set when a long-burning location was kept for burning above its baseline. */
  escalating?: boolean
  /** Which satellites' passes contributed. */
  satellites: string[]
  /** The nearest cited story's place name. A string because the app prints it. */
  near: string
  /** Slugs of the cited stories — the app's contract, `mobile/lib/overlays.ts`. */
  relatedArticles: string[]
  /** Distance from the anomaly to the nearest cited story, km. */
  nearKm: number
  /** The cited stories in full, for the web card. */
  related: Array<{
    slug: string
    title: string
    date?: string
    dateFormatted?: string
    /** Distance from the anomaly to that story's location, km. */
    km: number
  }>
}

/**
 * One IPC-classified area, from `/api/ipc.json`.
 *
 * A determination rather than an event, which is why there is no `t` on it and
 * why `ipc-marks` is absent from `applyTimeFilters`. What it carries instead is a
 * *vintage*: the analysis this classification came from, and how old it is.
 */
export interface IpcArea {
  /** `${iso3}:${area}` — assigned in build.js, resolved by the map's hit test. */
  id: string
  /** The IPC's own area name, which is the join key behind the scenes too. */
  area: string
  /** The admin-1 it sits in, where the analysis states one. Often empty. */
  level1: string
  iso3: string
  /** The country profile to link to, absent when the code is outside IPC's list. */
  iso2?: string
  /** 3, 4 or 5 — the IPC's `overall_phase`, read and never derived. */
  phase: number
  /** `Crisis` | `Emergency` | `Catastrophe`, as the IPC names them. */
  phaseName: string
  /** IPC's own 1–3 evidence rating, ascending. Absent when unstated. */
  confidence?: number
  /** Set where the analysis flags a protracted crisis. */
  prolongedCrisis?: boolean
  lat: number
  lng: number
  /** `"Nov 2025"` — the analysis, to the month, which is all IPC publishes. */
  vintage: string
  /** How many months old that analysis is. Drives the mark's opacity. */
  ageMonths: number
  /** The window the classification describes, ISO dates. */
  from: string | null
  to: string | null
  /** Population figures the card states. `null` where IPC published none. */
  pop: {
    total: number | null
    p3plus: number | null
    p4: number | null
    p5: number | null
  }
  /**
   * A projection from the same analysis that covers today.
   *
   * Reported on the card and never used to pick a phase — a projection has no
   * published `overall_phase`, so drawing one means deriving a classification.
   * Its presence is what tells a reader whether an eight-month-old analysis has
   * a forward statement behind it or simply ran out.
   */
  supersededBy?: { from: string; to: string }
}

/** One health zone of DR Congo's Ebola outbreak, `/api/outbreak.json`: confirmed
 *  cases to `asOf`, and as they stood four weeks `before`. */
export interface OutbreakZone {
  id: string
  name: string
  lat: number
  lng: number
  cases: number
  before: number
  asOf: string
}

/** A volcano in the Smithsonian's weekly report, `/api/volcanoes.json`. */
export interface EruptingVolcano {
  id: string
  name: string
  country: string
  lat: number
  lng: number
  at: string
  /** Its first week in the report, against one that has been erupting. */
  fresh: boolean
}

export const OUTBREAK_NOTE = 'Confirmed Ebola cases by health zone.'

/**
 * On the famine chip's `title`, and the head of its card.
 *
 * Three things a reader has to know before the mark means anything, and the third
 * is the one nothing else on this map has to say: **the bar is compound.** An area
 * appears at Phase 4 or worse, *or* where the IPC counts anyone in Catastrophe —
 * which is why Gaza is here at Phase 3. Without that sentence the layer looks
 * like it is drawing one thing and is drawing two.
 */
export const FAMINE_NOTE =
  'IPC Phase 4 or worse, or anyone in Phase 5. Can be months old.'

/**
 * On the chip's `title`, the way `PRAYER_NOTE` and `HIJRI_NOTE` sit on theirs.
 *
 * This is the short form; the card carries the fuller caveat, because a reader
 * who has clicked a mark has asked a more specific question than a reader
 * reading a legend. Both have to say the same thing about cause, which is the
 * one claim this layer must never make.
 */
export const THERMAL_NOTE =
  'Satellite heat within 75 km of a story. Heat, not its cause.'

/** One country's standing on a metric, from `/api/metric/{key}.json`. */
export interface MetricEntry {
  /**
   * Position on the land ramp, 0 (darkest) to 1 (lightest).
   *
   * The *value*, projected onto `scale` — not a percentile of the ordering,
   * which is what this was until it turned out that a uniform-by-construction
   * position meant every metric painted the same distribution of tones. See
   * `scripts/build/country-metrics.js` for the whole account.
   *
   * On the two `ascending` metrics the ramp is turned around, so the lightest
   * countries are the best ones. On the others,
   * light still means more of whatever the label names — `population` has no
   * better end and must not be given one. `domain` states both ends in the
   * metric's own units so the direction is read rather than assumed.
   */
  p: number
  /** The formatted value, as the country pages print it — "52.9", "$797". */
  v: string
  /** Rank, 1-based, in the metric's editorial order (see `getRanking`). */
  r: number
  /** The year the figure is of. Null where nobody recorded it. */
  y?: number | null
}

/** `/api/metric/{key}.json` — one metric across every country we can route. */
export interface MetricPayload {
  key: string
  label: string
  /** The scale and its direction, in a sentence. What the key prints. */
  description: string
  source: string
  sourceUrl: string
  /** The years the figures are of: `2024`, or `2015–2025`. */
  years?: string
  /** Lower is better, so the ramp runs the other way. */
  ascending: boolean
  /** How values are spaced across the ramp — `METRICS[key].scale`. */
  scale: 'linear' | 'log'
  /**
   * The values at each end of the ramp, formatted as the country pages print
   * them, printed either side of the legend's gradient.
   *
   * A gradient with nothing written on it is a scale with no units — the only
   * way to learn what a tone was worth was to already know the distribution.
   * These also carry the direction, which prose could when the ramp always
   * meant "more" and cannot now that two metrics turn it around.
   */
  domain: { dark: string; light: string }
  /** Countries with a figure for this metric, including unroutable ones. */
  total: number
  /** Countries the map can shade by it, of the ones it draws. */
  shaded?: number
  drawn?: number
  values: Record<string, MetricEntry>
}

/** `/api/metric/index.json` — enough to build the picker without 27 fetches. */
export interface MetricIndexEntry {
  key: string
  label: string
  count: number
}

/**
 * The metric the map opens on.
 *
 * Population, and the argument for it is the cluster count. A `7` over Tokyo
 * and a `7` over Reykjavík are the same numeral standing for two completely
 * different facts, and population is the denominator that separates them — so
 * the ground is answering a question the figure drawn on top of it raises,
 * which is the only job a default has.
 *
 * It was press freedom until 2026-07-30, on the reasoning that how free a
 * country's outlets are is context for every beacon assembled from them. That
 * is true and it is not a default. Three things were wrong with it:
 *
 *   - It is a **claim**, made about every country on earth, before the reader
 *     has asked anything. The site is entitled to hold RSF's index — it is in
 *     the picker, and one press of it says so — but opening on it makes an
 *     editorial position the ground the news is drawn on.
 *   - It covers **139 of the 169 countries that carry a code**, so the first
 *     view every reader gets is also the most hatched one the picker can
 *     produce: the United States, the United Kingdom, Saudi Arabia, South
 *     Korea and South Africa all arrive as diagonal lines. Population covers
 *     172 and hatches almost nothing.
 *   - It was one of the `ascending` metrics, so the ramp ran backwards
 *     against the reader's instinct on the one view they did not choose —
 *     the hardest case, as the default.
 *
 * Population is log-scaled, has no better end, and needs no sentence to
 * explain its direction: `57K ▬▬ 1.4B` is the whole legend.
 */
export const DEFAULT_METRIC = 'population'

/**
 * Story decay, as a half-life in hours.
 *
 * The canvas map used 18 hours, borrowed from the mobile globe, where the
 * window is 72 hours. Over this map's 14-day window that curve is far too
 * steep: it puts 85% of the corpus below 2% weight, so almost every beacon
 * bottoms out at the alpha floor and the recency channel collapses to
 * "today" versus "not today". A 72-hour half-life spends the visible range on
 * the window it actually has — a day-old story still reads as clearly hotter
 * than a week-old one — while two weeks still fades to an ember.
 */
export const DECAY_HALF_LIFE_HOURS = 72
export const DECAY_LAMBDA = Math.LN2 / DECAY_HALF_LIFE_HOURS

export const decayAt = (t: number, now: number) => {
  const ageHours = Math.max(0, (now - t) / 3_600_000)
  return Math.exp(-DECAY_LAMBDA * ageHours)
}

/**
 * Where a beacon's ring turns on: the sentiment spread across the outlets
 * covering a story.
 *
 * Lives here rather than in the island because both the canvas (which draws
 * the ring) and the story card (which has to explain it) need the same
 * threshold, and a ring that appears without the card accounting for it is
 * the map asking a question it then refuses to answer.
 *
 * The number is `shared/source-framing.ts`'s, where the sentence the card
 * prints for it is decided: one threshold for the ring, the sentence, the
 * article page and the app.
 */
export const CONTESTED_D = DIVERGENCE_NOTABLE

/**
 * The viewport width below which the map is laid out for a phone.
 *
 * Kept in step with the `max-width: 900px` block in style.css by hand. Almost
 * every consequence of that line is CSS and needs nothing here — which edge the
 * rail takes and how tall the drawer is are both read back off the geometry —
 * but three things cannot be measured after the fact: the zoom floor, which is a
 * number the island has to choose; whether the rail's header is a disclosure at
 * all, which decides what it may claim to assistive technology; and, since the
 * instrument rail stopped being gated on measured surplus width, which of the
 * two layouts the map is in at all (`syncWide`).
 */
export const NARROW_PX = 900
