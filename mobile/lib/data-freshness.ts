import type { Indicator } from '@shared/types';
import { DAY_MS, validCalendarDay } from './time';

/** A timestamp field may be a date-only observation or a full ISO timestamp. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value)) return false;
  // Check the written day before applying a time zone offset.
  return (
    validCalendarDay(
      Number(value.slice(0, 4)),
      Number(value.slice(5, 7)),
      Number(value.slice(8, 10)),
    ) && Number.isFinite(Date.parse(value))
  );
}

/**
 * `current` is a claim about the observation, not the file download. Three
 * calendar days covers weekends and publication timezone edges without
 * presenting last week's measurement as today's development.
 *
 * `maxAgeDays` is the source's publication lag, not a taste. The default fits
 * a price fetched the day it was quoted; a source that publishes a week in
 * arrears passes its own window, or nothing it says can ever be current.
 */
export function isCurrentObservation(
  asOf: string | undefined,
  now: Date = new Date(),
  maxAgeDays = 3,
): boolean {
  if (!asOf || !isIsoDate(asOf)) return false;
  const observed = Date.parse(asOf);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const age = (today - observed) / DAY_MS;
  return age >= -1 && age <= maxAgeDays;
}

/** Oldest input wins for a derived reading: it is only as current as its
 * stalest constituent (for example gold against silver). */
export function oldestObservation(...values: (string | undefined)[]): string | undefined {
  let oldest: string | undefined;
  let earliest = Infinity;
  for (const value of values) {
    if (!isIsoDate(value)) continue;
    const time = Date.parse(value);
    if (time < earliest) {
      earliest = time;
      oldest = value;
    }
  }
  return oldest;
}

export function indicatorObservation(
  indicator: Pick<Indicator, 'asOf'>,
  snapshotAsOf: string,
): string | undefined {
  return isIsoDate(indicator.asOf)
    ? indicator.asOf
    : isIsoDate(snapshotAsOf)
      ? snapshotAsOf
      : undefined;
}

let observationFormat: Intl.DateTimeFormat | undefined;

/** The observation date alone — "Sep 3". A card's kicker line prints this:
 *  it is one of three items on the single line of metadata a card carries,
 *  and "data through" spent half of that line saying what the position
 *  already said. */
export function observationDate(asOf: string | undefined): string {
  if (!asOf || !isIsoDate(asOf)) return '';
  // One formatter for every call: `toLocaleDateString` builds one each time,
  // ~9 ms on Android, and a list of the menu's rows prints one date a row.
  observationFormat ??= new Intl.DateTimeFormat('en', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
  return observationFormat.format(new Date(asOf));
}

/** Quiet, explicit provenance copy for the detail sheets, where it sits in a
 *  source footer and the phrase has room to be a phrase. */
export function observationLabel(asOf: string | undefined): string {
  const date = observationDate(asOf);
  return date ? `data through ${date}` : '';
}
