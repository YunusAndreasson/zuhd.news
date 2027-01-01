// Keep the comparison fixed across pages and tabs until the next edition.
// Older installations stored just the latest edition's timestamp.
function visit(edition: number) {
  try {
    let saved
    try {
      saved = JSON.parse(localStorage.getItem('edition-seen') ?? '0')
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error
    }
    const seen = Number(typeof saved === 'number' ? saved : saved?.seen) || 0
    if (edition < seen) return 0
    if (edition === seen) return Number(saved?.from) || 0
    localStorage.setItem('edition-seen', JSON.stringify({ seen: edition, from: seen }))
    return seen
  } catch {
    return 0
  }
}

// Which reports were opened here, newest last. It stays in this browser and is never sent.
const READ = 'edition-read'
const MOST = 300
export function opened(): Set<string> {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(READ) ?? '[]')
    return new Set(Array.isArray(list) ? list.filter((slug) => typeof slug === 'string') : [])
  } catch {
    return new Set()
  }
}
export function remember(slug: string) {
  try {
    const list = opened()
    list.delete(slug)
    list.add(slug)
    localStorage.setItem(READ, JSON.stringify([...list].slice(-MOST)))
  } catch {
    // Reading works the same where nothing can be stored.
  }
}

export function onVisit(edition: number, show: (from: number) => void) {
  const activate = () => show(visit(edition))
  if ('prerendering' in document && document.prerendering)
    document.addEventListener('prerenderingchange', activate, { once: true })
  else activate()
}
