import type { HeatmapPoint } from '@shared/types';
import { useIsRestoring, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { API_SNAPSHOTS } from '../lib/api-snapshots';
import { useSnapshotQuery } from './useApiJson';

const EMPTY_POINTS: HeatmapPoint[] = [];
const HEATMAP = API_SNAPSHOTS.heatmap;

interface HeatmapResult {
  points: HeatmapPoint[];
  /** True after the first cache or network attempt has completed. */
  ready: boolean;
}

/** Fetches `/api/heatmap.json` with TanStack Query persistence. Refetches
 *  silently when the feed's `generated` timestamp rotates (so the heatmap
 *  matches whatever's on screen). Graceful degrade: any failure leaves the
 *  layer empty. */
export function useHeatmap(feedGenerated: string | null): HeatmapResult {
  const queryClient = useQueryClient();
  const restoring = useIsRestoring();
  const query = useSnapshotQuery(HEATMAP);

  // Refetch when feed rotates — `generated` tagged on the snapshot lets us
  // skip refetching when the snapshot is still aligned with the current feed.
  const lastInvalidatedRef = useRef<string | null>(null);
  useEffect(() => {
    // The first-frame seed can predate a restored or background arrival.
    // Until restoration finishes this observer isn't subscribed to refetch.
    if (restoring || !feedGenerated) return;
    const dataGenerated = query.data?.generated ?? null;
    if (!dataGenerated) return;
    if (dataGenerated === feedGenerated) return;
    if (lastInvalidatedRef.current === feedGenerated) return;
    lastInvalidatedRef.current = feedGenerated;
    queryClient.invalidateQueries({ queryKey: HEATMAP.queryKey });
  }, [restoring, feedGenerated, query.data?.generated, queryClient]);

  return {
    points: query.data?.points ?? EMPTY_POINTS,
    ready: query.isFetched,
  };
}
