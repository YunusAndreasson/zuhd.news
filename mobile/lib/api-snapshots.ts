import { isMarketSignalsSnapshot } from '@shared/market-signals';
import type { QueryKey } from '@tanstack/react-query';
import { API_BASE } from '../constants/theme';
import { isAiModelsSnapshot } from './ai-models';
import { isCompaniesSnapshot } from './companies';
import { fetchJsonIfChanged } from './fetchJson';
import { isMarketsSnapshot } from './markets';
import { isRecordsSnapshot } from './records';
import {
  isAnalysisSnapshot,
  isChokepointSnapshot,
  isConflictSnapshot,
  isFamineSnapshot,
  isGdacsSnapshot,
  isGenocideSnapshot,
  isHeatmapResponse,
  isThermalSnapshot,
  isTrendsSnapshot,
} from './validate';

/**
 * Every build output the map screen reads beside the feed, in one list.
 *
 * A return to the app used to fetch these one at a time: the feed's probe
 * invalidated them, and each re-rendered the screen as it landed — the strip,
 * the marks and the odds shuffling for seconds after the stories had already
 * moved. An arrival (`fetchArrival`, `useArticles`) now fetches all of them
 * and applies them in one commit, and the background task fetches the same
 * list so a return can find them already on the device. The hooks read their
 * entry from here, so the list and what the screen reads cannot drift.
 */

/** The prefix every `useApiJson` query shares, so one invalidation reaches
 *  all of them. */
export const API_JSON_QUERY_KEY = ['fetch-json'] as const;

export interface ApiSnapshot<T> {
  queryKey: QueryKey;
  url: string;
  validate: (raw: unknown) => raw is T;
  timeoutMs?: number;
}

function snapshot<T>(path: `/api/${string}`, validate: (raw: unknown) => raw is T): ApiSnapshot<T> {
  const url = `${API_BASE}${path}`;
  return { queryKey: [...API_JSON_QUERY_KEY, url], url, validate };
}

export const API_SNAPSHOTS = {
  trends: snapshot('/api/trends.json', isTrendsSnapshot),
  analysis: snapshot('/api/analysis.json', isAnalysisSnapshot),
  chokepoints: snapshot('/api/chokepoints.json', isChokepointSnapshot),
  markets: snapshot('/api/markets.json', isMarketsSnapshot),
  marketSignals: snapshot('/api/market-signals.json', isMarketSignalsSnapshot),
  // Share prices of the largest companies. With the strip's other readings
  // since 2026-10-03: for half a day it was fetched only when the menu opened
  // — ~9KB gzipped, changing at every market close, for a list most sessions
  // never open — and then the user asked for the companies in the top strip,
  // which is on screen from launch and opens a card on a tap.
  companies: snapshot('/api/companies.json', isCompaniesSnapshot),
  // The AI labs' scores, for the menu's `AI models` list. ~3KB gzipped and
  // changing a few times a week; here rather than fetched when the menu
  // opens, because a menu row never appears while the menu is open.
  aiModels: snapshot('/api/ai-models.json', isAiModelsSnapshot),
  // The official counts the stories draw, one row for each: a story's chart
  // that arrives after the story is a line that pops into its text.
  records: snapshot('/api/records.json', isRecordsSnapshot),
  gdacs: snapshot('/api/gdacs.json', isGdacsSnapshot),
  conflict: snapshot('/api/conflict.json', isConflictSnapshot),
  famine: snapshot('/api/ipc.json', isFamineSnapshot),
  thermal: snapshot('/api/firms.json', isThermalSnapshot),
  genocide: snapshot('/api/genocide.json', isGenocideSnapshot),
  // Its own key, not the prefix: `useHeatmap` refetches it when the feed's
  // `generated` moves, and an arrival that carries it keeps that refetch from
  // landing as a commit of its own.
  heatmap: {
    queryKey: ['heatmap'],
    url: `${API_BASE}/api/heatmap.json`,
    validate: isHeatmapResponse,
    timeoutMs: 8000,
  },
} as const;

/** The validator's payload and its version travel through persistence together.
 * Older caches contain the plain payload; they remain readable, without a tag. */
export interface CachedSnapshot<T> {
  snapshot: T;
  etag: string | null;
}

export function snapshotData<T>(value: T | CachedSnapshot<T>): T {
  return isCachedSnapshot(value) ? (value.snapshot as T) : (value as T);
}

function isCachedSnapshot(value: unknown): value is CachedSnapshot<unknown> {
  return typeof value === 'object' && value !== null && 'snapshot' in value && 'etag' in value;
}

const failedSnapshots = new Set<string>();

/** A query's own load; TanStack persists its tag with the data. */
export async function fetchSnapshot<T>(
  snap: ApiSnapshot<T>,
  opts: { signal?: AbortSignal; cache?: RequestCache } = {},
  previous?: CachedSnapshot<T>,
): Promise<CachedSnapshot<T>> {
  try {
    const result = await fetchJsonIfChanged<T>(snap.url, snap.validate, {
      ...opts,
      etag: isCachedSnapshot(previous) ? previous.etag : null,
      ...(snap.timeoutMs ? { timeoutMs: snap.timeoutMs } : {}),
    });
    let value: CachedSnapshot<T>;
    if (result.changed) value = { snapshot: result.data, etag: result.etag };
    else if (previous && isCachedSnapshot(previous)) value = previous;
    else throw new Error(`Unexpected 304 from ${snap.url}`);
    failedSnapshots.delete(snap.url);
    return value;
  } catch (error) {
    if (!opts.signal?.aborted) failedSnapshots.add(snap.url);
    throw error;
  }
}

export interface FetchedSnapshot {
  queryKey: QueryKey;
  data: unknown;
}

/**
 * Every snapshot that changed since the copy the app holds, fetched side by
 * side. Unchanged ones answer 304 with no body and are left out, as are ones
 * that fail — either way the screen keeps what it had.
 *
 * Every build used to download all twelve, ~120KB gzipped, whether they had
 * moved or not, and the background task did it hourly for someone who might
 * not open the app all day.
 */
export async function fetchAllSnapshots(
  cached: (queryKey: QueryKey) => unknown,
  onlyFailed = false,
  signal?: AbortSignal,
): Promise<FetchedSnapshot[]> {
  const all: ApiSnapshot<unknown>[] = Object.values(API_SNAPSHOTS).filter(
    (snap) => !onlyFailed || failedSnapshots.has(snap.url),
  );
  const settled = await Promise.allSettled(
    all.map((snap) => {
      const previous = cached(snap.queryKey);
      return fetchJsonIfChanged(snap.url, snap.validate, {
        cache: 'no-store',
        signal,
        etag: isCachedSnapshot(previous) ? previous.etag : null,
        ...(snap.timeoutMs ? { timeoutMs: snap.timeoutMs } : {}),
      });
    }),
  );
  if (signal?.aborted) throw new Error('Snapshot fetch cancelled');
  const out: FetchedSnapshot[] = [];
  settled.forEach((result, i) => {
    const snap = all[i];
    if (!snap) return;
    if (result.status === 'rejected') {
      failedSnapshots.add(snap.url);
      return;
    }
    failedSnapshots.delete(snap.url);
    if (result.value.changed) {
      out.push({
        queryKey: snap.queryKey,
        data: { snapshot: result.value.data, etag: result.value.etag },
      });
    }
  });
  return out;
}
