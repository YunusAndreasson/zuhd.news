// Dependency-free time math. No React Native, native modules, or d3 — safe to
// import from anywhere (including the perf-sensitive globe import graph) and to
// test in jsdom. Single home for the day-in-ms literal that was previously
// spelled five different ways across the data layer.

/** Milliseconds in one hour. */
export const HOUR_MS = 3_600_000;

/** Milliseconds in one day. */
export const DAY_MS = 24 * HOUR_MS;

/**
 * Whole-and-fractional days elapsed since a parseable ISO timestamp. Returns 0
 * for unparseable input or future dates so borderline data still renders at
 * full opacity. Shared by GDACS alert and UCDP conflict age-fade math.
 */
export function ageDaysFromIso(iso: string, now: number = Date.now()): number {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return 0;
  return Math.max(0, (now - t) / DAY_MS);
}

/** Calendar day of an instant, independent of the device's time zone. */
export function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Reject calendar overflow before Date.UTC silently rolls into another month.
 * The month is one-based, as in ISO dates. */
export function validCalendarDay(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  if (day <= 28) return true;
  if (month === 2) return day === 29 && year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return day <= 30 || ![4, 6, 9, 11].includes(month);
}
