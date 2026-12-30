import type { SwipeCard } from './cards/rank';
import { isIsoDate } from './data-freshness';

/**
 * A story's record: the official count of the very thing it reports. Deaths in
 * a country's war by month, an outbreak's cases, the rain at the town that
 * flooded. The published `/api/records.json`, one row for each a story draws
 * (`scripts/lib/records.js`), and the card a press on it opens.
 *
 * Reached from a story and nowhere else: no list, strip or globe. It has no
 * week and no direction to colour, since a toll that rose is not green and
 * one that fell is not red, so the card carries its yardstick in words
 * (`note`) where another carries a move.
 */
export interface StoryRecord {
  /** `rec:deaths-sd`, as `Article.chart` names it. */
  id: string;
  label: string;
  reading: string;
  /** What to measure it by: `the most since Jul 2026`. May be empty. */
  note: string;
  unit: string;
  /** What is counted, and by whom. */
  standing: string;
  sourceLabel: string;
  asOf: string;
  values: number[];
  periods: string[];
}

export interface RecordsSnapshot {
  generated: string;
  records: StoryRecord[];
}

const STRINGS = [
  'id',
  'label',
  'reading',
  'note',
  'unit',
  'standing',
  'sourceLabel',
  'asOf',
] as const;

/** Only the envelope: a malformed row costs its own story a chart
 *  (`recordCard`), and the other stories nothing. */
export function isRecordsSnapshot(v: unknown): v is RecordsSnapshot {
  if (!v || typeof v !== 'object') return false;
  const { generated, records } = v as Record<string, unknown>;
  return (
    typeof generated === 'string' &&
    Number.isFinite(Date.parse(generated)) &&
    Array.isArray(records)
  );
}

function isRecord(v: unknown): v is StoryRecord {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return (
    STRINGS.every((k) => typeof r[k] === 'string') &&
    isIsoDate(r.asOf) &&
    Array.isArray(r.values) &&
    Array.isArray(r.periods) &&
    r.values.length >= 2 &&
    r.values.length === r.periods.length &&
    r.values.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
    r.periods.every((p) => typeof p === 'string')
  );
}

export const isRecordId = (id: string): boolean => id.startsWith('rec:');

export function recordCard(
  snapshot: RecordsSnapshot | null | undefined,
  id: string,
): SwipeCard | null {
  const r: unknown = snapshot?.records.find((x) => x?.id === id);
  if (!isRecord(r)) return null;
  return {
    id: r.id,
    kind: 'reading',
    title: r.label,
    asOf: r.asOf,
    reading: r.reading,
    readingNote: r.note || undefined,
    why: r.standing,
    sourceLabel: r.sourceLabel,
    series: { values: r.values, periods: r.periods, label: r.label, unit: r.unit },
  };
}
