import { API_SNAPSHOTS } from '../lib/api-snapshots';
import { useApiJson } from './useApiJson';

/** The records the stories draw (`lib/records.ts`), one of the snapshots an
 *  arrival carries. Null on a site from before the endpoint. */
export function useRecords() {
  return useApiJson(API_SNAPSHOTS.records);
}
