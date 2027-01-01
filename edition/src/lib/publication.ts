// Scheduling stays in UTC. The slot starting at 22:00 can finish after midnight.
const hours = [5, 10, 14, 18, 22]
export function schedule(made: Date) {
  const start = new Date(made)
  const index = hours.findLastIndex((hour) => hour <= made.getUTCHours())
  const slot = index < 0 ? hours.length - 1 : index
  start.setUTCHours(hours[slot], 0, 0, 0)
  if (index < 0) start.setUTCDate(start.getUTCDate() - 1)
  const next = new Date(start)
  next.setUTCHours(hours[slot + 1] ?? hours[0] + 24)
  return {
    of: hours.length,
    start: start.getTime(),
    next: next.toISOString(),
    serial: Math.floor(start.getTime() / 864e5) * hours.length + slot,
  }
}

const styles = {
  date: { dateStyle: 'full' },
  hijri: { calendar: 'islamic-umalqura', day: 'numeric', month: 'long', year: 'numeric' },
  day: { day: 'numeric', month: 'short' },
  clock: { timeStyle: 'short' },
  full: { dateStyle: 'medium', timeStyle: 'short' },
} satisfies Record<string, Intl.DateTimeFormatOptions>

export type Stamp = keyof typeof styles | 'story' | 'next'

// Format only publication instants. A vote date or a chart period has no time zone to convert.
export function publication(made: number, timeZone?: string) {
  const formats = new Map<keyof typeof styles, Intl.DateTimeFormat>()
  const format = (kind: keyof typeof styles, at: number) =>
    formats
      .getOrInsertComputed(kind, () => new Intl.DateTimeFormat('en-GB', { ...styles[kind], timeZone }))
      .format(at)
  const date = format('date', made)
  return (kind: Stamp, at: number) => {
    if (kind === 'story' || kind === 'next') {
      const prefix = format('date', at) === date ? '' : format('day', at) + ', '
      return prefix + format('clock', at)
    }
    return format(kind, at)
  }
}
