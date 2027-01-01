import { desks, earlier, plain, url, type Desk } from '../lib/edition'
import { shortDay } from '../lib/format'

// Only requested when the reader explicitly searches beyond the current edition.
export const GET = () =>
  Response.json(
    earlier
      .toSorted((a, b) => b.report.date.localeCompare(a.report.date))
      .map(({ slug, report }) => ({
        href: url({ slug }),
        title: report.title,
        location: report.location,
        date: shortDay(report.date) + ' ' + report.date.slice(0, 4),
        desk: desks[report.category as Desk] ?? report.category,
        text: report.text.map(plain).join(' '),
      })),
  )
