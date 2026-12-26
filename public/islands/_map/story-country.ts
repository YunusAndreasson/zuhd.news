// The figures of the country the open story is about, in the box in the map's
// top right corner, under the metric the land is shaded by.
//
// The box named one metric for the whole world and nothing for the country
// being read about, whose five figures were a press away on a card that takes
// the story's place. Here they stand beside the story, and a press on one
// shades the land by it, which the picker above then says.

import { el } from '../_dom'

export interface StoryCountryOptions {
  /** A country's name as the map prints it. */
  nameOf(iso: string): string
  /** Its figures as the country card lists them, or null for a country with none. */
  figuresOf(iso: string): Promise<HTMLElement | null>
}

export interface StoryCountry {
  element: HTMLElement
  /** The open story's countries, the first shown. Empty puts the block away. */
  show(slug: string | null, countries: string[]): void
}

/** The rows a country opens with (`country-standouts.ts`): the block's height before they land. */
const ROWS = 5

export const createStoryCountry = (opts: StoryCountryOptions): StoryCountry => {
  const element = el('section', 'map-story-country')
  element.hidden = true
  const names = el('div', 'map-story-country-names')
  const rows = el('div', 'map-story-country-rows')
  rows.style.setProperty('--rows', String(ROWS))
  element.append(names, rows)

  let story: string | null = null
  let shown: string | null = null

  const fill = async (iso: string) => {
    shown = iso
    element.setAttribute('aria-label', opts.nameOf(iso))
    for (const b of names.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.iso === iso))
    const list = await opts.figuresOf(iso)
    // Another country, or another story, while the fetch was out.
    if (shown !== iso) return
    rows.replaceChildren(...(list ? [list] : []))
  }

  return {
    element,
    show(slug, countries) {
      // Told again as the story loads: the country the reader chose stays.
      if (slug === story) return
      story = slug
      const [first] = countries
      element.hidden = !first
      if (!first) {
        shown = null
        rows.replaceChildren()
        return
      }
      // One country is a heading. Several are a choice between them.
      names.replaceChildren(
        ...countries.map((iso) => {
          if (countries.length === 1) return el('span', 'map-story-country-name', opts.nameOf(iso))
          const button = el('button', 'map-story-country-name', opts.nameOf(iso))
          button.type = 'button'
          button.dataset.iso = iso
          button.addEventListener('click', () => void fill(iso))
          return button
        }),
      )
      if (first !== shown) rows.replaceChildren()
      void fill(first)
    },
  }
}
