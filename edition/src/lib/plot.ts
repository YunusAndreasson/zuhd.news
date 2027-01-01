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
