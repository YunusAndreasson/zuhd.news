// The same UTC day heads the category and indicator story lists.
// The loader can relabel a dated heading Today or Yesterday after midnight.
import { escHtml } from '../lib/html.js'

const dayFormat = new Intl.DateTimeFormat('en-GB', {
  weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC',
})

const row = ({ title, slug, sources, source }) => {
  const outlet = sources?.[0]?.name ?? source
  return `<li><a class="list-row" href="/a/${escHtml(slug)}"><span class="list-row-title">${escHtml(title)}</span>${
    outlet ? `<span class="t-source-host list-row-source">${escHtml(outlet)}</span>` : ''
  }</a></li>`
}

export const storyDays = (articles, { heading = 'h2' } = {}) => {
  const groups = new Map()
  for (const article of articles) {
    const date = Date.parse(article.meta?.date ?? article.date)
    const day = Number.isFinite(date) ? new Date(date).toISOString().slice(0, 10) : ''
    if (!groups.has(day)) groups.set(day, [])
    groups.get(day).push(article)
  }
  return [...groups.keys()].sort().reverse().map(day => {
    const when = day ? `<time datetime="${day}" data-day>${dayFormat.format(new Date(day))}</time>` : 'Undated'
    return `<li class="category-day-group"><${heading} class="category-day-heading">${when}</${heading}>
      <ol class="category-day-list">${groups.get(day).map(row).join('')}</ol></li>`
  }).join('\n')
}
