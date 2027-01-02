/** A native range keeps keyboard and assistive controls. Map the pointer to the
 * actual sample positions, including weekends and other gaps in trading. */
export function readPlot(
  input: HTMLInputElement,
  show: (index: number) => void,
  positions?: number[],
  preview = show,
) {
  const max = Number(input.max)
  const point = (event: PointerEvent) => {
    const { left, width } = input.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (event.clientX - left) / width))
    if (!positions) return Math.round(ratio * max)
    const next = positions.findIndex((x) => x >= ratio * 100)
    if (next < 0) return max
    return next && ratio * 200 < positions[next - 1] + positions[next] ? next - 1 : next
  }
  input.addEventListener('input', () => show(input.valueAsNumber))
  const select = (event: PointerEvent) => {
    input.valueAsNumber = point(event)
    show(input.valueAsNumber)
  }
  input.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return
    event.preventDefault()
    input.focus({ preventScroll: true })
    input.setPointerCapture(event.pointerId)
    select(event)
  })
  input.addEventListener('pointermove', (event) => {
    if (!event.isPrimary) return
    if (input.hasPointerCapture(event.pointerId)) select(event)
    else preview(point(event))
  })
}

export function linePath(
  values: (number | null)[],
  x: (i: number) => number,
  y: (v: number) => number,
  stepped = false,
  precision = 2,
) {
  return values
    .map((v, i) => {
      if (v === null) return ''
      const at = x(i).toFixed(precision)
      const command = !i || values[i - 1] === null ? 'M' : stepped ? 'H' + at + 'L' : 'L'
      return command + at + ' ' + y(v).toFixed(precision)
    })
    .join('')
}

/** What a figure needs between its point and the axis to stand under the one and clear of the other. */
export const FOOT = 21

/** Where the figure of a line's highest or lowest point stands: over the one and under the other, as near to its
 * own point as the drawing's edges let it. A low point too close to the axis has it over the line instead, on the
 * side where the line is flatter. */
export function figurePlace(
  point: { x: number; y: number; before?: number; after?: number },
  text: string,
  { high, right, base, size }: { high: boolean; right: number; base: number; size: number },
) {
  const half = text.length * size * 0.3
  const over = !high && base - point.y < FOOT - 1
  const climb = (y?: number) => (y === undefined ? Infinity : Math.abs(point.y - y))
  const lean = over ? (climb(point.after) <= climb(point.before) ? half : -half) : 0
  return {
    x: Math.min(Math.max(point.x + lean, half), right - half),
    y: point.y + (high || over ? -9 : 17),
  }
}
