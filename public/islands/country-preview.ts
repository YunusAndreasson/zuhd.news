// Country preview — a small <dialog> opened from the country links in an
// article's prose.
//
// UX contract:
//   - One sheet is open at a time. Another country replaces it.
//   - Dismiss via the close button, Escape or a press on the backdrop.
//   - Body remains scrolled in place — the sheet is a popover, not a
//     route change.
//   - Browser nav (Cmd-click / middle-click / right-click) still works
//     against the <a href> that triggered us. Island-loader respects
//     modifier keys; only plain primary clicks open this sheet.

import { rankStrip } from '@shared/chart/rank-strip'
import type { Standout } from '@shared/countries/country-standouts'
import { el } from './_dom'
import { metricName, rank } from './_map/format'

interface CountryPreviewData {
  iso2: string
  name: string
  flag: string
  region: string
  metaLine: string
  /** Absent from a payload cached before it, which has `highlights`. */
  standouts?: Standout[]
  highlights: Array<{ label: string; value: string | number; rank: number | null; total: number }>
  coverage: Array<{ slug: string; title: string; dateFormatted: string; category: string }>
}

interface Props {
  iso: string
  href?: string
}

const section = (className: string, title: string, list: HTMLElement): HTMLElement => {
  const node = el('section', className)
  node.append(el('h3', 'label country-preview-section-title', title), list)
  return node
}

const headerOf = (data: CountryPreviewData): HTMLElement => {
  const header = el('header', 'country-preview-header')
  const flag = el('span', 'country-preview-flag', data.flag)
  flag.setAttribute('aria-hidden', 'true')
  const block = el('div', 'country-preview-titleblock')
  const name = el('h2', 'island-sheet-title country-preview-name', data.name)
  name.id = 'country-preview-name'
  block.append(
    el('span', 'label country-preview-region', data.region.toUpperCase()),
    name,
    el('p', 't-caption country-preview-meta', data.metaLine),
  )
  header.append(flag, block)
  return header
}

const highlightsOf = (data: CountryPreviewData): HTMLElement => {
  const list = el('ul', 'country-preview-metric-list')
  for (const h of data.highlights) {
    const row = el('li', 'country-preview-metric')
    const strip = el('span', 'country-preview-metric-strip')
    strip.setAttribute('aria-hidden', 'true')
    const fill = el('span', 'country-preview-metric-fill')
    fill.style.setProperty('--fill', rankStrip(h.rank, h.total).css)
    strip.append(fill)
    row.append(
      el('span', 'country-preview-metric-label', metricName(h.label)),
      el('span', 'country-preview-metric-value t-tabular', String(h.value)),
      strip,
    )
    if (h.rank != null) row.append(el('span', 'country-preview-metric-rank t-tabular', rank(h.rank, h.total)))
    list.append(row)
  }
  return section('country-preview-highlights', 'Highlights', list)
}

const standoutsOf = (rows: Standout[]): HTMLElement => {
  const list = el('ul', 'country-preview-metric-list')
  for (const s of rows) {
    const row = el('li', 'country-preview-metric country-preview-standout')
    row.append(
      el('span', 'country-preview-metric-label', metricName(s.label)),
      el('span', 'country-preview-metric-value t-tabular', s.value),
      el('span', 'country-preview-metric-year t-tabular', s.year ? String(s.year) : ''),
    )
    if (s.note) row.append(el('span', 'country-preview-standout-note', s.note))
    list.append(row)
  }
  return section('country-preview-highlights', 'Highlights', list)
}

const coverageOf = (data: CountryPreviewData): HTMLElement => {
  const list = el('ol', 'country-preview-coverage-list')
  for (const story of data.coverage) {
    const link = el('a', 'country-preview-coverage-row')
    link.href = `/a/${story.slug}`
    link.append(el('time', 't-tabular', story.dateFormatted), el('span', 'country-preview-coverage-title', story.title))
    const row = el('li')
    row.append(link)
    list.append(row)
  }
  return section('country-preview-coverage', 'Recent coverage', list)
}

/** The sheet that is up. A second country closes the first, never stacks on it. */
let open: HTMLDialogElement | null = null

export function mount(container: HTMLElement, { iso, href }: Props): () => void {
  open?.close()

  const dialog = el('dialog', 'island-sheet country-preview-sheet')
  dialog.setAttribute('aria-label', 'Country preview')
  const form = el('form', 'island-sheet-close-form')
  form.method = 'dialog'
  form.setAttribute('aria-label', 'Close country preview')
  const button = el('button', 'island-sheet-close', '×')
  button.setAttribute('aria-label', 'Close')
  form.append(button)
  const inner = el('div', 'island-sheet-inner')
  inner.append(el('p', 'island-sheet-loading', 'Loading…'))
  dialog.append(form, inner)

  const request = new AbortController()
  // The loader adds a container per press and keeps nothing, so a shut sheet
  // takes its own out of the page.
  dialog.addEventListener(
    'close',
    () => {
      request.abort()
      if (open === dialog) open = null
      container.remove()
    },
    { once: true },
  )
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close()
  })

  container.replaceChildren(dialog)
  dialog.showModal()
  open = dialog

  void (async () => {
    try {
      const res = await fetch(`/api/country/${encodeURIComponent(iso)}.json`, { signal: request.signal })
      if (!res.ok) throw new Error(String(res.status))
      const data = (await res.json()) as CountryPreviewData
      const footer = el('footer', 'country-preview-footer')
      const full = el('a', 'country-preview-full-link', 'Full profile →')
      full.href = href || `/country/${iso}`
      footer.append(full)
      inner.replaceChildren(
        headerOf(data),
        ...(data.standouts?.length ? [standoutsOf(data.standouts)] : data.highlights.length ? [highlightsOf(data)] : []),
        ...(data.coverage.length ? [coverageOf(data)] : []),
        footer,
      )
      dialog.removeAttribute('aria-label')
      dialog.setAttribute('aria-labelledby', 'country-preview-name')
    } catch {
      if (!request.signal.aborted) inner.replaceChildren(el('p', 'island-sheet-error', 'Couldn’t load country preview.'))
    }
  })()

  return () => dialog.close()
}
