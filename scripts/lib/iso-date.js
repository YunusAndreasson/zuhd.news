// The app's date test, on this side of the wire.
//
// The shipped app holds every date in a layer to `isIsoDate`
// (`mobile/lib/data-freshness.ts`), and its validators take a layer whole or
// not at all: `alerts.every(isGdacsAlert)`, `events.every(isConflictEvent)`,
// and inside an event `sources.every(...)`. One alert whose `fromDate` is an
// empty string, or one reported source whose date slot holds half an outlet's
// name, and every installed app refuses the whole layer until that row ages
// out of the feed — with nothing logged on this side, because the fetcher
// thought it had published a good snapshot.
//
// So whatever a fetcher publishes as a date passes this first. It is the app's
// test to the letter; change neither alone.

/**
 * A real calendar day (`2026-10-09`), or a timestamp that begins with one and
 * parses (`2026-10-09T09:29:18`, with or without an offset).
 *
 * @param {unknown} value
 * @returns {value is string}
 */
export function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(value)) return false
  // Check the written day before applying a time zone offset.
  return (
    validCalendarDay(
      Number(value.slice(0, 4)),
      Number(value.slice(5, 7)),
      Number(value.slice(8, 10)),
    ) && Number.isFinite(Date.parse(value))
  )
}

// The app's `validCalendarDay` (`mobile/lib/time.ts`): an engine may roll
// 30 February into March rather than fail to parse it.
function validCalendarDay(year, month, day) {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  if (day <= 28) return true
  if (month === 2) return day === 29 && year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  return day <= 30 || ![4, 6, 9, 11].includes(month)
}
