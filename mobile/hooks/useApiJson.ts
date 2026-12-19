import { useQuery } from '@tanstack/react-query';
import { type ApiSnapshot, fetchSnapshot, snapshotData } from '../lib/api-snapshots';

// Mount loads a missing layer. Once cached, the feed coordinates all
// refreshes so a foreground or reconnect event never downloads it twice.
export function useSnapshotQuery<T>(snapshot: ApiSnapshot<T>) {
  return useQuery({
    queryKey: snapshot.queryKey,
    queryFn: ({ client, signal }) =>
      fetchSnapshot(snapshot, { signal }, client.getQueryData(snapshot.queryKey)),
    select: snapshotData<T>,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
    refetchOnReconnect: false,
  });
}

/** Keep the last good copy through refresh errors. */
export function useApiJson<T>(snapshot: ApiSnapshot<T>): T | null {
  return useSnapshotQuery(snapshot).data ?? null;
}
