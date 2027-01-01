import type { headlines } from './edition'
import type { Place } from '../pages/find.json'

type Headline = (typeof headlines)[number]
type Entry = Omit<Headline, 'addedAt'> & { text?: string }

// Ignore accents, typographic apostrophes, joining characters and punctuation
// between words. Keep the original text for display and links.
export const fold = (text: string) =>
  text
    .normalize('NFD')
    .toLowerCase()
    .replace(/[\p{M}\p{Cf}]/gu, '')
    .replace(/\b([a-z])\.(?=[a-z]\b)/g, '$1')
    .replace(/['’]s\b/g, '')
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{N}'%$]+/gu, ' ')
    .trim()

// A word matches from its start: "oil" finds "oilfield", not "boiled". Short initialisms are whole words:
// "AI" should not find "aid" or "air".
const contains = (text: string, word: string) => {
  const from = ' ' + text + ' '
  if (/^[a-z]{2}$/.test(word)) return from.includes(' ' + word + ' ')
  return [' ', " '", ' $'].some((before) => from.includes(before + word))
}

export function prepare(stories: Entry[]) {
  return stories.map((story) => {
    const title = fold(story.title)
    const place = fold(story.location)
    const meta = fold(story.desk + ' ' + story.date)
    return { story, title, place, meta, text: [title, place, meta, fold(story.text ?? '')].join(' ') }
  })
}

export function find(entries: ReturnType<typeof prepare>, query: string) {
  const phrase = fold(query)
  const words = [...new Set(phrase.split(' ').filter(Boolean))]
  if (!words.length) return { words, stories: query.trim() ? [] : entries.map((e) => e.story) }
  // Every word must occur. Prefer a named place or a whole headline phrase
  // over scattered mentions. Stable ties keep editorial order or archive recency.
  const matches = []
  for (const { story, title, place, meta, text } of entries) {
    if (!words.every((word) => contains(text, word))) continue
    let score = title === phrase ? 100 : place === phrase ? 60 : contains(title, phrase) ? 30 : 0
    for (const word of words) {
      if (contains(title, word)) score += 5
      if (contains(place, word)) score += 4
      if (contains(meta, word)) score++
    }
    matches.push({ story, score })
  }
  return { words, stories: matches.sort((a, b) => b.score - a.score).map((m) => m.story) }
}

const kinds = { country: 'Countries', series: 'Figures', page: 'Pages' }
const preparePlaces = (places: Place[]) =>
  places.map((place) => {
    const name = fold(place[1])
    const also = ' ' + fold(place[4])
    return { place, name, also, text: ' ' + name + also + ' ' }
  })

/** Countries, figures and pages whose names hold every word typed, each from its start. */
function findPlaces(entries: ReturnType<typeof preparePlaces>, query: string) {
  const phrase = fold(query)
  const words = phrase.split(' ').filter(Boolean)
  if (!words.length || phrase.length < 2) return { named: false, groups: [] }
  const score = (e: (typeof entries)[number]) => {
    if (e.name === phrase) return 4
    if ((e.also + ' ').includes(' ' + phrase + ' ')) return 3
    if (e.name.startsWith(phrase)) return 2
    return 0
  }
  // Two letters are a word of their own, as in the news: AI is not Air China.
  const end = phrase.length === 2 ? ' ' : ''
  const found = entries
    .filter((e) => words.every((word) => e.text.includes(' ' + word + end)))
    .map((e) => ({ place: e.place, score: score(e) }))
    .sort((a, b) => b.score - a.score)
  const groups = Map.groupBy(found, (f) => f.place[0])
  return {
    /** Someone who types a name wants that page. A word found inside one comes after the news. */
    named: found.some((f) => f.score > 0),
    groups: [...groups].map(([kind, list]) => ({
      title: kinds[kind],
      places: list.slice(0, kind === 'series' ? 4 : 3).map((f) => f.place),
    })),
  }
}

// The return-visit panel and search share the same headline links.
export function item(story: Entry) {
  const template = document.querySelector<HTMLTemplateElement>('#result')!
  const li = template.content.firstElementChild!.cloneNode(true) as HTMLLIElement
  li.querySelector('a')!.href = story.href
  li.querySelector('b')!.textContent = story.title
  li.querySelector('small')!.textContent = story.location
  return li
}

function highlight(el: Element, words: string[]) {
  const parts = el.textContent!.split(/([\p{L}\p{N}\p{M}’'%$]+)/gu)
  el.replaceChildren(
    ...parts.map((part, i) => {
      if (!(i % 2)) return part
      const token = fold(part)
      if (!words.some((word) => contains(token, word))) return part
      const mark = document.createElement('mark')
      mark.textContent = part
      return mark
    }),
  )
}

export function setupSearch(current: Headline[], edition: number) {
  const dialog = document.querySelector<HTMLDialogElement>('#search')!
  const query = dialog.querySelector('input')!
  const results = dialog.querySelector('ul')!
  const hits = results.parentElement!
  const status = dialog.querySelector('#matches')!
  const empty = dialog.querySelector<HTMLElement>('#empty')!
  const limited = dialog.querySelector<HTMLElement>('#limited')!
  const more = dialog.querySelector<HTMLButtonElement>('#more')!
  const retry = dialog.querySelector<HTMLButtonElement>('#retry')!
  const further = dialog.querySelector<HTMLButtonElement>('#further')
  const places = dialog.querySelector<HTMLElement>('#places')!
  const group = dialog.querySelector<HTMLTemplateElement>('#group')!
  const scopes = dialog.querySelectorAll<HTMLButtonElement>('.scope button')
  const indexes = new Map<string, ReturnType<typeof prepare>>()
  const pending = new Set<string>()
  let scope = 'current'
  let fallback: ReturnType<typeof prepare> | undefined
  let matches: Entry[] = []
  let terms: string[] = []
  let known: ReturnType<typeof preparePlaces> = []
  let idle: { title: string; places: Place[] }[] = []
  const rows = () =>
    [...hits.querySelectorAll<HTMLElement>('a, #further')].filter((el) => el.checkVisibility())
  const open = () => {
    if (dialog.open || document.querySelector('dialog[open]')) return
    dialog.showModal()
    query.select()
  }
  const showPlaces = (words: string[]) => {
    const typed = query.value.trim() !== ''
    const { named, groups } = typed
      ? findPlaces(known, query.value)
      : { named: true, groups: scope === 'current' ? idle : [] }
    places.toggleAttribute('data-idle', !typed)
    places.replaceChildren(
      ...groups.map(({ title, places }) => {
        const section = group.content.firstElementChild!.cloneNode(true) as HTMLElement
        section.querySelector('h3')!.textContent = title
        section.querySelector('ul')!.append(
          ...places.map(([, title, href, location]) => {
            const row = item({ title, href, location } as Entry)
            if (words.length) highlight(row.querySelector('b')!, words)
            return row
          }),
        )
        return section
      }),
    )
    if (named) hits.prepend(places)
    else results.after(places)
    return groups.length
  }
  const append = () => {
    const start = results.childElementCount
    const end = scope === 'current' ? matches.length : start + 30
    const batch = matches.slice(start, end).map((story) => {
      const row = item(story)
      row.querySelector('small')!.textContent = [story.desk, story.location, story.date]
        .filter(Boolean)
        .join(' · ')
      if (terms.length) for (const el of row.querySelectorAll('b, small')) highlight(el, terms)
      return row
    })
    results.append(...batch)
    more.hidden = results.childElementCount >= matches.length
    if (start) batch[0]?.querySelector('a')?.focus()
  }
  const render = () => {
    const archive = scope === 'earlier'
    const loading = pending.has(scope)
    const index = indexes.get(scope)
    const data = index ?? (archive ? [] : (fallback ??= prepare(current)))
    const { stories, words } = find(data, query.value)
    terms = words
    matches = stories
    results.replaceChildren()
    hits.scrollTop = 0
    append()
    const elsewhere = showPlaces(words)
    const typed = query.value.trim() !== ''
    if (further) further.hidden = archive || !typed
    // The row that Enter opens says so.
    if (typed)
      rows()
        .find((row) => row.matches('a'))
        ?.toggleAttribute('data-enter', true)
    empty.hidden = loading || !!stories.length || !!elsewhere || (archive && !index)
    limited.hidden = archive || !!index || loading
    retry.hidden = loading || !!index
    const nouns = archive ? ['report', 'reports'] : ['story', 'stories']
    const noun = stories.length === 1 ? nouns[0] : nouns[1]
    status.textContent = loading
      ? archive
        ? 'Loading earlier reports…'
        : 'Searching headlines…'
      : archive && !index
        ? 'Earlier reports could not be loaded.'
        : !typed && !archive
          ? 'This edition, most important first'
          : !stories.length && elsewhere
            ? 'No ' + nouns[1] + ' match'
            : stories.length.toLocaleString('en-GB') + ' ' + noun
  }
  const load = async () => {
    const key = scope
    if (indexes.has(key) || pending.has(key)) return render()
    pending.add(key)
    render()
    try {
      const archive = key === 'earlier'
      const response = await fetch((archive ? '/earlier.json?v=' : '/search.json?v=') + edition)
      if (!response.ok) throw new Error(response.statusText)
      const data = await response.json()
      const entries: Entry[] = archive ? data : current.map((s) => ({ ...s, text: data[s.href] }))
      indexes.set(key, prepare(entries))
    } catch {
      // The embedded headlines work offline. Retry on request or when reopened.
    } finally {
      pending.delete(key)
      if (dialog.open && scope === key) render()
    }
  }
  // Names and latest figures, fetched once. Without them search still finds the news.
  const loadPlaces = async () => {
    if (known.length) return
    try {
      const response = await fetch('/find.json?v=' + edition)
      if (!response.ok) return
      const data: { places: Place[]; moved: Place[] } = await response.json()
      known = preparePlaces(data.places)
      // Countries come in the order of how much we have written from them.
      const most = data.places
        .filter((p) => p[0] === 'country')
        .slice(0, data.moved.length)
        .map(([kind, name, href, note, also]): Place => [
          kind,
          name,
          href,
          note.replace(' in two weeks', ''),
          also,
        ])
      idle = most.length
        ? [
            { title: 'Most stories in two weeks', places: most },
            { title: 'Figures that moved unusually', places: data.moved },
          ]
        : []
      if (dialog.open) render()
    } catch {
      // Tried again when search is next opened.
    }
  }
  for (const button of scopes)
    button.addEventListener('click', () => {
      scope = button.id
      for (const tab of scopes) tab.setAttribute('aria-pressed', String(tab === button))
      query.focus()
      void load()
    })
  retry.addEventListener('click', () => {
    query.focus()
    void load()
  })
  more.addEventListener('click', append)
  further?.addEventListener('click', () => dialog.querySelector<HTMLButtonElement>('#earlier')!.click())
  query.addEventListener('input', render)
  dialog.addEventListener('toggle', () => {
    if (!dialog.open) return
    void load()
    void loadPlaces()
  })
  // The one door: / from anywhere outside a field, or Ctrl or Cmd with K.
  document.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.isComposing || event.altKey) return
    const command = (event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'k'
    const field = (event.target as Element).closest?.(
      'input:not([type=range]), textarea, select, [contenteditable]',
    )
    const slash = event.key === '/' && !event.ctrlKey && !event.metaKey && !field
    if (!command && !slash) return
    event.preventDefault()
    if (command && dialog.open) dialog.close()
    else open()
  })
  dialog.addEventListener('keydown', (event) => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
    const list = rows()
    if (event.target === query && event.key === 'Enter') {
      const first = query.value.trim() ? list[0] : results.querySelector('a')
      if (!first) return
      event.preventDefault()
      first.click()
      return
    }
    const at = list.indexOf((event.target as Element).closest<HTMLElement>('a, #further')!)
    if (at < 0 && event.target !== query) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (at === list.length - 1 && !more.hidden) append()
      else list[at + 1]?.focus()
    } else if (event.key === 'ArrowUp' && at >= 0) {
      event.preventDefault()
      const previous = list[at - 1] ?? query
      previous.focus()
    }
  })
}
