// Figures, dates and series as a chart needs them: read from what a source prints, never supplied.
const num = (n) => String(Math.round(n * 100) / 100)
const SCALE = {
  thousand: 1e3,
  k: 1e3,
  lakh: 1e5,
  million: 1e6,
  m: 1e6,
  crore: 1e7,
  billion: 1e9,
  bn: 1e9,
  trillion: 1e12,
}
/** "$3.13 billion" as a number and a unit. A figure with a second number in it has no one length. */
export const amount = (shown) => {
  const [, whole, per = ''] = String(shown ?? '').match(/^(.*?)(\s(?:per|in every)\s.*)?$/s)
  const text = whole.replace(/(\d)[, ](?=\d{3}\b)/g, '$1')
  const found = text.match(/\d+(?:\.\d+)?/g) ?? []
  if (found.length !== 1) return { value: NaN, unit: '' }
  const [head, tail] = text.split(found[0])
  const words = tail
    .toLowerCase()
    .split(/[\s-]+/)
    .filter(Boolean)
  const scale = SCALE[words[0]] ?? 1
  const sign = head
    .replace(/about|around|nearly|over|more than|at least|up to|some|almost|[~\s]/gi, '')
    .replace(/^US\$/, '$')
  const unit = /%|per ?cent/i.test(tail) ? '%' : sign.trim() + per.toLowerCase()
  return { value: Number(found[0]) * scale, unit }
}

const MONTHS = 'January February March April May June July August September October November December'.split(
  ' ',
)
/** Whether a text bears a date out: its year named or the text's own, and its month named or the text's own. */
export const dated = (date, text, written) => {
  if (!/^(1[5-9]|20)\d\d(-\d\d(-\d\d)?)?$/.test(date ?? '')) return false
  const [year, month] = date.split('-')
  const near = [0, 1, -1].map((n) => String(Number(written.slice(0, 4)) + n))
  if (!text.includes(year) && !near.includes(year)) return false
  if (!month) return true
  const name = MONTHS[Number(month) - 1]
  if (!name) return false
  const gap = Math.abs(Date.parse(date.length === 7 ? date + '-15' : date) - Date.parse(written)) / 864e5
  return new RegExp(`\\b${name.slice(0, 3)}`, 'i').test(text) || gap < 32
}

const TELLING =
  /\d|per ?cent|\b(half|thirds?|quarters?|fifths?|tenths?|double|twice|triple|dozens?|hundreds?|thousands?|millions?|billions?|trillions?)\b/i
const sentences = (text) => text.split(/(?<=[.!?]["”’]?) +(?=["“‘]?[\p{Lu}\d])/u)
/** The sentences of a text that a chart could be drawn from, and its first, which says what it is about. */
export const figured = (text, most = 2600) => {
  let out = ''
  for (const [i, sentence] of sentences(text).entries())
    if ((i === 0 || TELLING.test(sentence)) && out.length + sentence.length < most) out += sentence + ' '
  return out.trim()
}
/** What stands around the figures in a text, for somebody who checks what they count. */
export const around = (text, figures, wide = 420) => {
  const spots = figures
    .flatMap((f) => String(f).match(/\d[\d.,]*/)?.[0] ?? [])
    .map((f) => text.indexOf(f.replace(/[.,]$/, '')))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b)
  const parts = []
  for (const i of spots) {
    const last = parts.at(-1)
    if (last && i - wide <= last[1]) last[1] = i + wide
    else parts.push([Math.max(0, i - wide), i + wide])
  }
  return parts.length ? parts.map(([a, b]) => text.slice(a, b)).join(' ... ') : text.slice(0, 2 * wide)
}

/** Ships come in bunches, so the site draws each day as the mean of the seven that end on it. */
const weekly = (values, periods) => {
  const keep = values.map((v, i) => [v, periods[i]]).filter(([v]) => typeof v === 'number')
  return [
    keep
      .slice(6)
      .map((_, i) => Math.round((keep.slice(i, i + 7).reduce((n, [v]) => n + v, 0) / 7) * 10) / 10),
    keep.slice(6).map(([, p]) => p),
  ]
}
/** Every series we keep, by the id the site knows it by. */
export const series = (json) => {
  const rows = [
    ...(json('trends', {}).indicators ?? [])
      .filter((i) => !i.id.startsWith('portwatch-') && !i.id.startsWith('wiki-'))
      .map((i) => [
        i.id,
        i.id === 'us-cpi'
          ? 'US inflation, consumer price index (not the PCE index the Fed aims at)'
          : i.label,
        i.unit,
        i.values,
        i.periods,
        i.asOf,
      ]),
    ...(json('markets', {}).exchanges ?? []).map((m) => [
      'mkt:' + m.id,
      `${m.indexName}, ${m.city}`,
      'index points',
      m.series.values,
      m.series.periods,
      m.asOf,
    ]),
    ...(json('chokepoints', {}).chokepoints ?? []).map((c) => [
      'cp:' + c.id,
      `Ships that broadcast their position through ${c.name} (in a war many sail without, so it is not all traffic and never call it that: write "tracked ships")`,
      'ships a day, average of seven days',
      ...weekly(c.series.total, c.series.periods),
      c.asOf,
    ]),
    ...(json('companies', {}).companies ?? []).map((c) => [
      'co:' + c.id,
      `${c.name} shares`,
      c.currency,
      c.series.values,
      c.series.periods,
      c.asOf,
    ]),
    // Official counts, kept because a story turns on them. The label says what is counted, and how.
    ...(json('records', {}).records ?? []).map((r) => [
      r.id,
      `${r.label} (${r.sourceLabel}). ${r.standing}`,
      r.unit || 'count',
      r.values,
      r.periods,
      r.asOf,
    ]),
  ]
  return new Map(
    rows
      .filter(([, , , values]) => values?.filter((v) => typeof v === 'number').length > 1)
      .map(([id, label, unit, values, periods, asOf]) => {
        const real = values.filter((v) => typeof v === 'number')
        // `Sep 30` has no year. Counting back from the end gives it one.
        const end = Date.parse(asOf) || Date.now()
        let start = Date.parse(
          `${periods[0]}${/\d{4}/.test(periods[0]) ? '' : ' ' + new Date(end).getUTCFullYear()} UTC`,
        )
        if (start > end) start -= 365 * 864e5
        const step = Math.max(1, Math.floor(values.length / 24))
        return [
          id,
          {
            label,
            about: `${label}, ${unit}, ${periods[0]} to ${periods.at(-1)}, ${num(real[0])} then, ${num(real.at(-1))} now`,
            brief: values.flatMap((v, i) => (i % step ? [] : [`${periods[i]} ${v}`])).join(', '),
            covers: (date) => Date.parse(date) >= start && Date.parse(date) <= end + 864e5,
          },
        ]
      }),
  )
}
