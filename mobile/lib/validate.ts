import { EVENT_TYPE_EYEBROW } from '@shared/gdacs';
import type {
  AnalysisSnapshot,
  Article,
  ArticleSource,
  Category,
  Chokepoint,
  ChokepointCounts,
  ChokepointSnapshot,
  ConflictEvent,
  ConflictSnapshot,
  FeedResponse,
  GdacsAlert,
  GdacsDetail,
  GdacsSnapshot,
  HeatmapPoint,
  Indicator,
  MetaResponse,
  TrendsSnapshot,
} from '@shared/types';
import type { Preferences } from '../constants/theme';
import type { Bookmark } from './bookmark-store';
import { FAMILY_EYEBROW, SUB_EVENT_LABEL } from './conflict';
import { isIsoDate } from './data-freshness';
import type { FamineSnapshot, GenocideSnapshot, ThermalSnapshot } from './overlays';

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const isStringArray = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((s) => typeof s === 'string');

const isNumberArray = (v: unknown): v is number[] => Array.isArray(v) && v.every(isFiniteNumber);

const isCategory = (v: unknown): v is Category =>
  v === 'politics' || v === 'economy' || v === 'science' || v === 'tech';

const isNullableString = (v: unknown): boolean => v == null || typeof v === 'string';
const isNullableNumber = (v: unknown): boolean => v == null || isFiniteNumber(v);

// `name` may be missing: the build forwards `s.name` as it finds it, and the
// readers skip a nameless source. Rejecting it would cost the whole feed.
export type WireSource = Omit<ArticleSource, 'name'> & { name?: string | null };
export const isArticleSource = (v: unknown): v is WireSource =>
  isObject(v) &&
  isNullableString(v.name) &&
  isNullableString(v.url) &&
  isNullableString(v.country) &&
  isNullableString(v.angle) &&
  isNullableNumber(v.sentiment);

const isArticle = (v: unknown): v is Article => {
  if (!isObject(v) || !Array.isArray(v.sources) || !v.sources.every(isArticleSource)) return false;
  if (v.sources.some((source) => typeof source.name !== 'string')) {
    v.sources = v.sources.filter((source) => typeof source.name === 'string');
  }
  return (
    typeof v.slug === 'string' &&
    typeof v.title === 'string' &&
    isIsoDate(v.date) &&
    isFiniteNumber(v.addedAt) &&
    isNullableString(v.location) &&
    isNullableString(v.source) &&
    isNullableString(v.sourceUrl) &&
    isNullableNumber(v.lat) &&
    isNullableNumber(v.lng) &&
    isNullableNumber(v.eventCoverage) &&
    isNullableNumber(v.sentimentDivergence) &&
    (v.publishedAt === undefined || isFiniteNumber(v.publishedAt)) &&
    (v.eventAt === undefined || isFiniteNumber(v.eventAt)) &&
    (v.chart === undefined || typeof v.chart === 'string') &&
    (v.entities === undefined ||
      (Array.isArray(v.entities) &&
        v.entities.every(
          (e) =>
            isObject(e) &&
            typeof e.mention === 'string' &&
            typeof e.indicatorId === 'string' &&
            // The build sends `kind` only where the article has one.
            (e.kind === undefined || typeof e.kind === 'string'),
        ))) &&
    isStringArray(v.concepts) &&
    isStringArray(v.sentences)
  );
};

const isBriefing = (v: unknown): boolean =>
  isObject(v) &&
  isIsoDate(v.date) &&
  typeof v.available === 'boolean' &&
  (v.duration === undefined || (isFiniteNumber(v.duration) && v.duration > 0)) &&
  (v.generated === undefined || typeof v.generated === 'string');

/**
 * Narrows a freshly parsed feed, pruning it in place: an article this build
 * cannot read, or a category it does not know, is dropped rather than failing
 * the feed. Every installed app reads the same file, so one bad article, or a
 * category added on the site, rejected the feed for all of them at once, and
 * each stayed on its cached copy without a word. A feed whose every article
 * was dropped is still rejected: that is a changed contract, not one story.
 */
export const isFeedResponse = (v: unknown): v is FeedResponse => {
  if (!isObject(v) || !isIsoDate(v.generated)) return false;
  if (!isObject(v.categories)) return false;
  const categories = v.categories;
  let offered = 0;
  let kept = 0;
  for (const [k, arr] of Object.entries(categories)) {
    if (!Array.isArray(arr)) return false;
    offered += arr.length;
    if (!isCategory(k)) {
      delete categories[k];
      continue;
    }
    const readable = arr.filter(isArticle);
    if (readable.length !== arr.length) categories[k] = readable;
    kept += readable.length;
  }
  if (offered > 0 && kept === 0) return false;
  if (v.briefing === undefined) v.briefing = null;
  if (v.briefing !== null && !isBriefing(v.briefing)) return false;
  return true;
};

export const isMetaResponse = (v: unknown): v is MetaResponse =>
  isObject(v) && isIsoDate(v.generated);

const isHeatmapPoint = (v: unknown): v is HeatmapPoint =>
  isObject(v) &&
  isFiniteNumber(v.lat) &&
  v.lat >= -90 &&
  v.lat <= 90 &&
  isFiniteNumber(v.lng) &&
  v.lng >= -180 &&
  v.lng <= 180 &&
  isFiniteNumber(v.c) &&
  v.c >= 0 &&
  isFiniteNumber(v.t) &&
  v.t >= 0 &&
  typeof v.l === 'string';

export interface HeatmapResponse {
  generated: string;
  points: HeatmapPoint[];
}

export const isHeatmapResponse = (v: unknown): v is HeatmapResponse =>
  isObject(v) &&
  isIsoDate(v.generated) &&
  Array.isArray(v.points) &&
  v.points.every(isHeatmapPoint);

const isCounts = (v: unknown): v is ChokepointCounts =>
  isObject(v) && Object.values(v).every(isFiniteNumber);

const isChokepointWeather = (v: unknown): boolean => {
  if (!isObject(v)) return false;
  if (!isIsoDate(v.asOf)) return false;
  if (!isFiniteNumber(v.maxWave24hM)) return false;
  if (v.alert !== null && v.alert !== 'rough' && v.alert !== 'very_rough') return false;
  return true;
};

const isChokepoint = (v: unknown): v is Chokepoint => {
  if (!isObject(v)) return false;
  if (typeof v.id !== 'string' || v.id.length === 0) return false;
  if (typeof v.name !== 'string' || v.name.length === 0) return false;
  if (typeof v.blurb !== 'string') return false;
  if (!isFiniteNumber(v.lat) || v.lat < -90 || v.lat > 90) return false;
  if (!isFiniteNumber(v.lng) || v.lng < -180 || v.lng > 180) return false;
  if (!isStringArray(v.topicTags)) return false;
  if (typeof v.primaryField !== 'string') return false;
  if (!isCounts(v.last7Avg) || !isCounts(v.baseline90Avg) || !isCounts(v.delta7vs90)) return false;
  if (!isObject(v.series)) return false;
  if (!isStringArray(v.series.periods) || !isNumberArray(v.series.total)) return false;
  if (v.series.periods.length !== v.series.total.length || v.series.total.length < 2) return false;
  if (!isIsoDate(v.asOf)) return false;
  if (v.weather !== undefined && !isChokepointWeather(v.weather)) return false;
  return true;
};

export const isChokepointSnapshot = (v: unknown): v is ChokepointSnapshot =>
  isObject(v) &&
  isIsoDate(v.generated) &&
  Array.isArray(v.chokepoints) &&
  v.chokepoints.every(isChokepoint);

/** `/api/analysis.json` — the day's movement analysis, keyed by indicator id.
 *  An entry with a blank `recent` is rejected rather than kept: the whole
 *  point of the field is that a card falls back to its definition on absence,
 *  and an empty string is absence wearing a value's clothes. */
export const isAnalysisSnapshot = (v: unknown): v is AnalysisSnapshot =>
  isObject(v) &&
  isIsoDate(v.generatedAt) &&
  (v.windowDays === null ||
    (isFiniteNumber(v.windowDays) && Number.isInteger(v.windowDays) && v.windowDays >= 0)) &&
  isObject(v.items) &&
  Object.values(v.items).every(
    (e) =>
      isObject(e) &&
      typeof e.recent === 'string' &&
      e.recent.trim().length > 0 &&
      (e.relatedArticles === undefined ||
        (Array.isArray(e.relatedArticles) && e.relatedArticles.every(isRelatedArticleRef))),
  );

const isRelatedArticleRef = (r: unknown): boolean =>
  isObject(r) && typeof r.slug === 'string' && typeof r.title === 'string';

/** The types, families and sub-events the app has words for. Each label table
 *  is a `Record` over its union, so it is complete by type: the validator
 *  accepts exactly what the sheets can name, and a value added to one cannot
 *  be missing from the other — which would reject the whole snapshot. */
const GDACS_EVENT_TYPES: ReadonlySet<string> = new Set(Object.keys(EVENT_TYPE_EYEBROW));
const GDACS_ALERT_LEVELS: ReadonlySet<string> = new Set(['Green', 'Orange', 'Red']);

const isGdacsAlert = (v: unknown): v is GdacsAlert => {
  if (!isObject(v)) return false;
  if (typeof v.eventid !== 'string' || v.eventid.length === 0) return false;
  if (typeof v.eventtype !== 'string' || !GDACS_EVENT_TYPES.has(v.eventtype)) return false;
  if (typeof v.alertlevel !== 'string' || !GDACS_ALERT_LEVELS.has(v.alertlevel)) return false;
  if (typeof v.name !== 'string') return false;
  if (typeof v.country !== 'string' || typeof v.iso3 !== 'string') return false;
  if (!isStringArray(v.affectedCountries)) return false;
  if (!isFiniteNumber(v.lat) || !isFiniteNumber(v.lng)) return false;
  if (!isIsoDate(v.fromDate) || !isIsoDate(v.modifiedDate)) return false;
  if (v.toDate !== null && !isIsoDate(v.toDate)) return false;
  if (typeof v.severityText !== 'string') return false;
  if (v.severityValue !== null && !isFiniteNumber(v.severityValue)) return false;
  if (typeof v.severityUnit !== 'string') return false;
  if (typeof v.description !== 'string') return false;
  if (typeof v.source !== 'string') return false;
  if (v.reportUrl !== null && typeof v.reportUrl !== 'string') return false;
  if (v.narrative !== undefined && typeof v.narrative !== 'string') return false;
  return true;
};

const isGdacsDetail = (v: unknown): v is GdacsDetail => {
  if (!isObject(v)) return false;
  if (v.criticalPopulation !== null && !isFiniteNumber(v.criticalPopulation)) return false;
  if (v.widerPopulation !== null && !isFiniteNumber(v.widerPopulation)) return false;
  if (typeof v.criticalClause !== 'string' || typeof v.widerClause !== 'string') return false;
  return true;
};

export const isGdacsSnapshot = (v: unknown): v is GdacsSnapshot => {
  if (!isObject(v)) return false;
  if (!isIsoDate(v.generated)) return false;
  if (!Array.isArray(v.alerts) || !v.alerts.every(isGdacsAlert)) return false;
  if (!isObject(v.details)) return false;
  for (const detail of Object.values(v.details)) {
    if (!isGdacsDetail(detail)) return false;
  }
  return true;
};

// Conflict-event validators. Used today against the bundled fixture in
// useConflictEvents; will be reused unchanged when the hook swaps to a
// network fetch from /api/conflict.json. Mirror the GDACS pair above.

const CONFLICT_FAMILIES: ReadonlySet<string> = new Set(Object.keys(FAMILY_EYEBROW));
const CONFLICT_SUB_EVENTS: ReadonlySet<string> = new Set(Object.keys(SUB_EVENT_LABEL));

const isOptionalString = (v: unknown): boolean => v === undefined || typeof v === 'string';
const isOptionalNonNegInt = (v: unknown): boolean =>
  v === undefined || (isFiniteNumber(v) && v >= 0);

const isConflictReportedSource = (v: unknown): boolean =>
  isObject(v) &&
  typeof v.outlet === 'string' &&
  isIsoDate(v.date) &&
  typeof v.headline === 'string';

const isConflictEvent = (v: unknown): v is ConflictEvent => {
  if (!isObject(v)) return false;
  if (typeof v.id !== 'string' || v.id.length === 0) return false;
  if (!isIsoDate(v.eventDate)) return false;
  if (typeof v.family !== 'string' || !CONFLICT_FAMILIES.has(v.family)) {
    return false;
  }
  if (typeof v.subEvent !== 'string' || !CONFLICT_SUB_EVENTS.has(v.subEvent)) {
    return false;
  }
  if (typeof v.actor1 !== 'string') return false;
  if (!isOptionalString(v.actor2)) return false;
  if (!isOptionalString(v.conflictName)) return false;
  if (typeof v.country !== 'string' || typeof v.iso3 !== 'string') return false;
  if (!isOptionalString(v.region)) return false;
  if (!isOptionalString(v.admin1)) return false;
  if (typeof v.location !== 'string') return false;
  if (!isOptionalString(v.locationDetail)) return false;
  if (!isFiniteNumber(v.lat) || !isFiniteNumber(v.lng)) return false;
  if (!isFiniteNumber(v.fatalities) || v.fatalities < 0) return false;
  if (!isOptionalNonNegInt(v.fatalitiesLow)) return false;
  if (!isOptionalNonNegInt(v.fatalitiesHigh)) return false;
  if (!isOptionalNonNegInt(v.deathsSideA)) return false;
  if (!isOptionalNonNegInt(v.deathsSideB)) return false;
  if (!isOptionalNonNegInt(v.deathsCivilians)) return false;
  if (!isOptionalNonNegInt(v.deathsUnknown)) return false;
  if (!isOptionalNonNegInt(v.numSources)) return false;
  if (v.dateEnd !== undefined && !isIsoDate(v.dateEnd)) return false;
  if (typeof v.notes !== 'string') return false;
  if (typeof v.source !== 'string') return false;
  if (!isOptionalString(v.sourceUrl)) return false;
  if (v.sources !== undefined) {
    if (!Array.isArray(v.sources) || !v.sources.every(isConflictReportedSource)) return false;
  }
  return true;
};

export const isConflictSnapshot = (v: unknown): v is ConflictSnapshot => {
  if (!isObject(v)) return false;
  if (!isIsoDate(v.generated)) return false;
  if (!isIsoDate(v.windowStart) || !isIsoDate(v.windowEnd)) return false;
  if (Date.parse(v.windowStart) > Date.parse(v.windowEnd)) return false;
  if (!Array.isArray(v.events) || !v.events.every(isConflictEvent)) return false;
  const windowStart = v.windowStart;
  const windowEnd = v.windowEnd;
  if (v.events.some((event) => event.eventDate < windowStart || event.eventDate > windowEnd)) {
    return false;
  }
  return true;
};

const isIndicator = (v: unknown): v is Indicator => {
  if (!isObject(v)) return false;
  if (typeof v.id !== 'string' || v.id.length === 0) return false;
  if (typeof v.label !== 'string' || v.label.length === 0) return false;
  if (typeof v.source !== 'string') return false;
  if (typeof v.sourceLabel !== 'string') return false;
  if (!Array.isArray(v.values) || !v.values.every(isFiniteNumber)) return false;
  if (!isStringArray(v.periods)) return false;
  if (v.values.length !== v.periods.length) return false;
  if (v.values.length < 2) return false;
  if (v.asOf !== undefined && !isIsoDate(v.asOf)) return false;
  if (v.cadence !== undefined && v.cadence !== 'daily' && v.cadence !== 'monthly') return false;
  // Polymarket publishes `null` here for a market with no day-old price, and
  // a validator that read null as malformed would drop the whole snapshot —
  // every market card — for one missing figure.
  if (v.change24h !== undefined && v.change24h !== null && !isFiniteNumber(v.change24h)) {
    return false;
  }
  if (v.outcomeLabel !== undefined && typeof v.outcomeLabel !== 'string') return false;
  return true;
};

const isTrendRelease = (v: unknown): boolean =>
  isObject(v) && isIsoDate(v.date) && typeof v.release === 'string' && v.release.length > 0;

const isTrendEvent = (v: unknown): boolean =>
  isObject(v) &&
  typeof v.id === 'string' &&
  v.id.length > 0 &&
  typeof v.title === 'string' &&
  v.title.length > 0 &&
  typeof v.institution === 'string' &&
  v.institution.length > 0 &&
  (v.kind === 'central-bank' ||
    v.kind === 'opec' ||
    v.kind === 'econ-release' ||
    v.kind === 'summit-election') &&
  isIsoDate(v.date);

export const isTrendsSnapshot = (v: unknown): v is TrendsSnapshot => {
  if (!isObject(v) || !isIsoDate(v.fetchedAt) || !isIsoDate(v.asOf)) return false;
  if (!Array.isArray(v.indicators) || !v.indicators.every(isIndicator)) return false;
  if (v.releaseCalendar !== undefined) {
    if (!Array.isArray(v.releaseCalendar) || !v.releaseCalendar.every(isTrendRelease)) return false;
  }
  if (v.events !== undefined) {
    if (!Array.isArray(v.events) || !v.events.every(isTrendEvent)) return false;
  }
  if (v.settled !== undefined) {
    if (!Array.isArray(v.settled) || !v.settled.every(isIndicator)) return false;
  }
  return true;
};

export const isBasePreferences = (v: unknown): v is Omit<Preferences, 'briefingSpeed'> => {
  if (!isObject(v)) return false;
  return (
    (v.fontSize === 'small' || v.fontSize === 'default' || v.fontSize === 'large') &&
    (v.appearance === 'dark' || v.appearance === 'light' || v.appearance === 'system') &&
    typeof v.haptics === 'boolean' &&
    typeof v.notifications === 'boolean'
  );
};

export const isBookmark = (v: unknown): v is Bookmark =>
  isObject(v) && isArticle(v.article) && isCategory(v.category) && typeof v.savedAt === 'number';

/** A slug → when map, as the read and known stores persist it. */
export const isTimestampMap = (v: unknown): v is Record<string, number> =>
  isObject(v) && Object.values(v).every((at) => typeof at === 'number');

// Hazard overlays ported from the web map. Narrow on purpose: each checks only
// the fields the app reads, so a field the web adds cannot fail the app's
// fetch. A malformed row fails the whole snapshot, like every validator here —
// a layer that silently drops marks is harder to notice than an empty one.

const isFamineArea = (v: unknown): boolean =>
  isObject(v) &&
  typeof v.id === 'string' &&
  typeof v.area === 'string' &&
  typeof v.iso3 === 'string' &&
  isFiniteNumber(v.phase) &&
  typeof v.phaseName === 'string' &&
  isFiniteNumber(v.lat) &&
  isFiniteNumber(v.lng) &&
  typeof v.vintage === 'string' &&
  isFiniteNumber(v.ageMonths);

export const isFamineSnapshot = (v: unknown): v is FamineSnapshot =>
  isObject(v) && Array.isArray(v.areas) && v.areas.every(isFamineArea);

const THERMAL_CONFIDENCE = new Set(['low', 'nominal', 'high']);

const isThermalEvent = (v: unknown): boolean =>
  isObject(v) &&
  typeof v.id === 'string' &&
  isFiniteNumber(v.lat) &&
  isFiniteNumber(v.lng) &&
  isFiniteNumber(v.t) &&
  isFiniteNumber(v.frp) &&
  isFiniteNumber(v.pixels) &&
  typeof v.confidence === 'string' &&
  THERMAL_CONFIDENCE.has(v.confidence) &&
  // `near` is printed as text: an object here (the endpoint emitted
  // `{loc, km}` until 2026-09-25) would crash the row it lands in.
  (v.near === undefined || typeof v.near === 'string') &&
  (v.nearKm === undefined || isFiniteNumber(v.nearKm)) &&
  (v.relatedArticles === undefined || isStringArray(v.relatedArticles));

export const isThermalSnapshot = (v: unknown): v is ThermalSnapshot =>
  isObject(v) && Array.isArray(v.events) && v.events.every(isThermalEvent);

const isGenocideSituation = (v: unknown): boolean =>
  isObject(v) &&
  typeof v.id === 'string' &&
  typeof v.name === 'string' &&
  isFiniteNumber(v.lat) &&
  isFiniteNumber(v.lng) &&
  (v.finding === 'determination' || v.finding === 'risk') &&
  typeof v.body === 'string' &&
  typeof v.document === 'string' &&
  typeof v.date === 'string' &&
  typeof v.summary === 'string';

export const isGenocideSnapshot = (v: unknown): v is GenocideSnapshot =>
  isObject(v) && Array.isArray(v.situations) && v.situations.every(isGenocideSituation);
