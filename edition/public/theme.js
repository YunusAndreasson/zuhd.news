// Run in the head so a saved dark theme is applied before the first paint.
function applyPreferences() {
  const { dataset } = document.documentElement
  dataset.size = localStorage.getItem('edition-size') || '0'
  dataset.face = localStorage.getItem('edition-face') || 'serif'
  dataset.theme =
    localStorage.getItem('edition-theme') ||
    (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
}
applyPreferences()

// Keep the section links and market readings in place across page changes.
const strips = ['header nav', '.bar > ul']
const position = (selector) => Number(sessionStorage.getItem('edition-scroll-' + selector))
function restoreStrips() {
  for (const selector of strips) {
    const strip = document.querySelector(selector)
    if (!strip || strip.scrollWidth <= strip.clientWidth) continue
    let left = position(selector)
    // Keep an active section in view when landing directly on a deep link.
    const current = strip.querySelector('[aria-current]')
    if (current) {
      const start =
        current.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft
      const end = start + current.offsetWidth
      if (start < left || end > left + strip.clientWidth - 14)
        left = start - (strip.clientWidth - current.offsetWidth) / 2
    }
    strip.scrollTo({ left, behavior: 'instant' })
  }
}
addEventListener('pagehide', () => {
  for (const selector of strips) {
    const strip = document.querySelector(selector)
    if (strip) sessionStorage.setItem('edition-scroll-' + selector, String(strip.scrollLeft))
  }
})
addEventListener('pageshow', (event) => {
  if (event.persisted) applyPreferences()
})
if (document.prerendering) {
  document.addEventListener(
    'prerenderingchange',
    () => {
      applyPreferences()
      restoreStrips()
    },
    { once: true },
  )
} else if (strips.some(position) || matchMedia('(max-width: 990px)').matches) {
  // Wait for layout so the strips have a scroll range, but restore before paint.
  const layout = new ResizeObserver(() => {
    if (!document.getElementById('search')) return
    layout.disconnect()
    restoreStrips()
  })
  layout.observe(document.documentElement)
}
// Initial fragment navigation must be instant. A click (including a keyboard
// activation) enables the normal in-page scrolling preference.
addEventListener('click', () => document.documentElement.classList.add('ready'), { once: true })

// A headline or picture that is pressed grows into its story, and goes back to its place on return.
// The stylesheet says how pages change; this only tells the browser which two things are the same.
let pressed
addEventListener('click', (event) => (pressed = event.target.closest?.('a[href]')), true)
const path = (address) => new URL(address, location.href).pathname.replace(/\.html$/, '')
const isStory = (at) => at.startsWith('/a/')
function seen(el) {
  if (!el?.checkVisibility()) return false
  const box = el.getBoundingClientRect()
  const top = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0
  return box.width > 0 && box.top >= top && box.bottom <= innerHeight
}
function pair(transition, here, there) {
  // A browser may drop a transition. The page has changed all the same.
  transition.ready.catch(() => {})
  let title, picture
  if (isStory(here)) {
    title = document.querySelector('main h1')
    picture = document.querySelector('main article figure img')
  } else if (isStory(there)) {
    const links = [...document.querySelectorAll('main a[href="' + there + '"]')]
    if (pressed && path(pressed.href) === there) links.unshift(pressed)
    title = links.find((a) => a.matches('dialog a, :is(h1, h2, h3) a') && seen(a))
    title = title?.querySelector('b') ?? title
    picture = links.map((a) => a.querySelector('img') ?? a.closest('article')?.querySelector('img')).find(seen)
  }
  const named = []
  for (const [el, name] of [
    [title, 'story-title'],
    [picture, 'story-picture'],
  ])
    if (seen(el)) {
      el.style.viewTransitionName = name
      named.push(el)
    }
  const clear = () => {
    for (const el of named) el.style.viewTransitionName = ''
  }
  transition.finished.then(clear, clear)
}
addEventListener('pageswap', ({ viewTransition, activation }) => {
  if (viewTransition) pair(viewTransition, path(location.href), path(activation?.entry?.url ?? '/'))
})
addEventListener('pagereveal', ({ viewTransition }) => {
  const from = window.navigation?.activation?.from?.url
  if (viewTransition) pair(viewTransition, path(location.href), path(from ?? '/'))
})
