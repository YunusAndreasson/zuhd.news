// A subject's weekly bars, made to answer for whichever week is pointed at.
//
// The page ships the figure whole (`scripts/build/pulse-html.js`): the bars,
// the months, and a sentence about the busiest week. This rewrites that one
// sentence for the week under the pointer, a finger or the arrow keys, so that
// running along the bars reads out the subject's year in headlines.
//
// The sentence and the mark stay on the last week asked for. It holds a link, and a link
// that vanished as the pointer went to it would be one nobody could follow.
// On a mouse the bar itself is the way in as well: a click opens the week's
// story. On a touch screen a tap is how a week is pointed at, so there it only
// points.

import { el } from './_dom'

const DAY_MS = 86_400_000
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** A week with nothing in it is `0`; otherwise its count, its story and where that is. */
type Week = 0 | [count: number, title: string, href: string]

const weekWords = (start: number, i: number) => {
  const d = new Date(start + i * 7 * DAY_MS)
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
}

export function mount(figure: HTMLElement): void {
  const source = figure.querySelector('.pulse-weeks')?.textContent
  const plot = figure.querySelector<HTMLElement>('.pulse-bars')
  const readout = figure.querySelector<HTMLElement>('.pulse-readout')
  if (!source || !plot || !readout) return
  const { start, weeks } = JSON.parse(source) as { start: string; weeks: Week[] }
  const first = Date.parse(start)
  const bars = [...plot.children]
  let at = Math.max(0, bars.findIndex((b) => b.classList.contains('peak')))

  const sentence = (i: number) => {
    const week = weeks[i]
    const n = week ? week[0] : 0
    return `The week of ${weekWords(first, i)}, ${n === 0 ? 'no stories' : n === 1 ? '1 story' : `${n} stories`}`
  }

  const show = (i: number) => {
    if (i < 0 || i >= weeks.length) return
    bars[at]?.classList.remove('at')
    at = i
    bars[i]?.classList.add('at')
    const week = weeks[i]
    readout.textContent = sentence(i)
    if (week) {
      const link = el('a', undefined, week[1])
      link.href = week[2]
      readout.append(week[0] === 1 ? ': ' : ', among them ', link)
    }
    plot.setAttribute('aria-valuenow', String(i + 1))
    plot.setAttribute('aria-valuetext', week ? `${sentence(i)}: ${week[1]}` : sentence(i))
  }

  const weekAt = (x: number) => {
    const box = plot.getBoundingClientRect()
    return Math.min(weeks.length - 1, Math.max(0, Math.floor(((x - box.left) / box.width) * weeks.length)))
  }

  // It was one image with a label; it is a control now, and says which week.
  plot.setAttribute('aria-label', `${plot.getAttribute('aria-label')?.split(',')[0]}, by week`)
  plot.setAttribute('role', 'slider')
  plot.setAttribute('aria-valuemin', '1')
  plot.setAttribute('aria-valuemax', String(weeks.length))
  plot.setAttribute('aria-valuenow', String(at + 1))
  plot.setAttribute('aria-valuetext', readout.textContent ?? '')
  plot.tabIndex = 0
  figure.classList.add('is-live')

  plot.addEventListener('pointermove', (e) => {
    const i = weekAt(e.clientX)
    if (i !== at) show(i)
  })
  plot.addEventListener('pointerdown', (e) => show(weekAt(e.clientX)))
  plot.addEventListener('focus', () => plot.matches(':focus-visible') && show(at))

  const open = () => {
    const week = weeks[at]
    if (week) location.href = week[2]
  }
  plot.addEventListener('click', (e) => {
    if ((e as PointerEvent).pointerType === 'mouse') open()
  })
  plot.addEventListener('keydown', (e) => {
    const to = { ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, Home: 0, End: weeks.length - 1 }[e.key]
    if (to !== undefined) {
      e.preventDefault()
      show(Math.min(weeks.length - 1, Math.max(0, to)))
    } else if (e.key === 'Enter') open()
  })
}
