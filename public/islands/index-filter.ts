// The subject index, narrowed as the reader types.
//
// Nine hundred names in the page already, so this hides the ones that do not
// match and asks nobody anything. Words match anywhere and without their
// marks: `sanchez` finds Pedro Sánchez and `party` every party.

import { el } from './_dom'

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function mount(page: HTMLElement): void {
  const bar = page.querySelector('.index-letters')
  if (!bar) return
  const letters = [...page.querySelectorAll<HTMLElement>('.index-letter')].map((section) => ({
    section,
    items: [...section.querySelectorAll('li')].map((li) => ({ li, name: fold(li.querySelector('a')?.textContent ?? '') })),
  }))

  const field = el('input', 'index-filter')
  field.type = 'search'
  field.placeholder = 'Find a subject'
  field.setAttribute('aria-label', 'Find a subject')
  field.autocomplete = 'off'
  field.spellcheck = false
  const none = el('p', 'index-none')
  none.setAttribute('role', 'status')

  const apply = () => {
    const words = fold(field.value).split(/\s+/).filter(Boolean)
    let shown = 0
    for (const { section, items } of letters) {
      let any = false
      for (const { li, name } of items) {
        const hit = words.every((w) => name.includes(w))
        li.hidden = !hit
        if (hit) {
          any = true
          shown++
        }
      }
      section.hidden = !any
    }
    none.textContent = shown ? '' : `No subject called “${field.value.trim()}”. A subject gets a page at its eighth story.`
  }
  field.addEventListener('input', apply)
  // One match and Enter is a wish to go there.
  field.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return
    const hits = letters.flatMap(({ items }) => items).filter(({ li }) => !li.hidden)
    if (hits.length === 1) hits[0].li.querySelector('a')?.click()
  })
  bar.prepend(field)
  bar.after(none)
  // A reader who came back finds the field as they left it.
  if (field.value) apply()
}
