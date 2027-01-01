// Whether a sentence a model wrote says only what its source says: every number, every name and every date in
// it must be in the source. It cannot catch a wrong verb, but it catches the invented and the misremembered.
//
// A thing may be written in another form than the source has: 8.5bn for 8.5 billion, EU-wide for EU, the United
// States for the US, 440亿 for 44 billion. It may not be another thing: 8.5 million is not 8.5 billion.
const flat = (s) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[-–—/]/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
/** Words that stand for more than their own letters, and what shows that the source speaks of the same. */
const ALSO = [
  [
    /^(us|american?|americans)$/,
    /\bU\.?S\b|\bUSA\b|United States|America|Washington|Pentagon|White House|Trump|Congress|Senate/,
  ],
  [/^(uk|british|britain)$/, /\bU\.?K\b|Brit(ain|ish|on)|England|English|Scot|Wales|Welsh|London/],
  [/^eu$/, /\bE\.?U\b|European|Brussels/],
  [/^un$/, /\bU\.?N|United Nations|WHO\b|World Food Programme/],
  [/^ai$/, /\bA\.?I\b|artificial intelligence|machine.learning|chatbot|language model|neural/i],
  [/^(chinese|china)$/, /Chin(a|ese)|Beijing/],
  [/^russian?$/, /Russia|Moscow|Kremlin|Putin/],
  [/^ukrainian?$/, /Ukrain|Ky?iev|Kyiv|Zelensk/],
  [/^israeli?$/, /Israel|Netanyahu|\bIDF\b|Tel Aviv|Jerusalem/],
  [/^iranian?$/, /Iran|Te(h?)ran|\bIRGC\b|Khamenei/],
  [/^(french|france)$/, /French|France|Paris|Macron/],
  [/^german(y)?$/, /German|Berlin|Bundes/],
  [/^indian?$/, /India|Delhi|Modi\b/],
  [/^(turkish|turkey|turkiye)$/, /Turk|Türk|Ankara|Erdo[gğ]an/],
  [/^pakistani?$/, /Pakistan|Islamabad|Karachi|Lahore|Punjab/],
  [/^nigerian?$/, /Nigeria|Abuja|Lagos/],
  [/^egyptian?$/, /Egypt|Cairo|Sisi\b/],
  [/^african?$/, /Africa/],
  [/^european?$/, /Europe|\bEU\b/],
  [/^south(ern)?$/, /south|Seoul|Pretoria/i],
  [/^north(ern)?$/, /north|Pyongyang/i],
  [/^west(ern)?$/, /west/i],
  [/^east(ern)?$/, /east/i],
  [/^prime$/, /\bprime\b|premier\b|\bPM\b/i],
  [/^minister$/, /minist|premier\b|\bPM\b/i],
  [/^(january|february|march|april|may|june|july|august|september|october|november|december)$/, /./],
  [/^(sunday|monday|tuesday|wednesday|thursday|friday|saturday)$/, /./],
]
/** Names whose first five letters are another's. */
const ALIKE = { austria: 'austria', austrian: 'austria', niger: 'niger\\b', australia: 'austral' }

const WORDS =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(
    ' ',
  )
const UNITS = [
  [/^(万亿|萬億)/, 1e12],
  [/^(亿|億|억)/, 1e8],
  [/^(万|萬|만)/, 1e4],
  [/^(trillion|tn|trn|трлн|تريليون)(?!\p{L})/iu, 1e12],
  [
    /^(miles de millones|mil millones|billion|bn|milliarden?|mrd|milliards?|miliardi|млрд|مليار|milyar)(?!\p{L})/iu,
    1e9,
  ],
  [/^(million(en|s)?|mn|mio|millones|milioni|milhões|млн|مليون|milyon)(?!\p{L})/iu, 1e6],
  [/^crores?(?!\p{L})/i, 1e7],
  [/^lakhs?(?!\p{L})/i, 1e5],
  [/^(thousand|тыс|ألف)(?!\p{L})/iu, 1e3],
  // Glued to the number only, and never metres or kilometres where the source spells them out.
  [/^b(?!\p{L})/u, 1e9, true],
  [/^m(?!\p{L})/u, 1e6, true],
  [/^k(?!\p{L})/iu, 1e3, true],
]
/** The numbers of a text: as written, what follows, and how much that makes. */
const numbers = (text, foreign) => {
  const plain = text
    .replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660)
    .replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 0x6f0)
    .replace(/[０-９]/g, (d) => d.charCodeAt(0) - 0xff10)
  return [...plain.matchAll(/(?<![\d.,])\d(?:[\d.,]*\d)?/g)].map((m) => {
    const after = plain.slice(m.index + m[0].length, m.index + m[0].length + 24)
    const near = after.replace(/^[\s-]/, '')
    const unit = UNITS.find(([re, , glued]) => re.test(glued ? after : near))?.[1] ?? 1
    const ways = [/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(m[0]) ? Number(m[0].replaceAll(',', '')) : Number(m[0])]
    // 1.234,5 is how much of the world writes 1,234.5.
    if (foreign && /^\d{1,3}(\.\d{3})*(,\d+)?$/.test(m[0]))
      ways.push(Number(m[0].replaceAll('.', '').replace(',', '.')))
    return { raw: m[0], unit, sums: ways.filter((n) => !Number.isNaN(n)).map((n) => n * unit) }
  })
}
const same = (a, b) => Math.abs(a - b) <= Math.abs(b) * 1e-9
/** The numbers in the text that are not in the source, or are there as so many of something else. */
const unheld = (source, text, foreign) => {
  const theirs = numbers(source, foreign)
  const spelt = new Set(source.toLowerCase().match(/\b[a-z]+\b/g) ?? [])
  return numbers(text)
    .filter(({ raw, unit, sums }) => {
      if (theirs.some((n) => n.sums.some((a) => sums.some((b) => same(a, b))))) return false
      // One without a unit may share the next one's: "8 to 10 billion".
      if (theirs.some((n) => n.raw === raw && (n.unit === 1 || unit === 1))) return false
      return !(unit === 1 && Number(raw) > 1 && WORDS[Number(raw)] && spelt.has(WORDS[Number(raw)]))
    })
    .map((n) => n.raw)
}

const MONTHS = 'January February March April May June July August September October November December'.split(
  ' ',
)
const DAYS = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ')
const DAY = 864e5
/**
 * The text without the dates that are right. A report says "December 27" or "on Saturday" and was written on a
 * day we know, so a sentence from it may say 27 December 2026. Any other day or year is left for the check above.
 */
const undated = (source, text, dates) => {
  const days = dates.map((d) => new Date(d)).filter((d) => !Number.isNaN(d.getTime()))
  if (!days.length) return text
  const names = (d, m) =>
    new RegExp(`(?<!\\d)${d}(st|nd|rd|th)? (of )?${m}|${m.slice(0, 3)}[a-z]*\\.? ${d}(?!\\d)`, 'i').test(
      source,
    )
  /** The year a month without one belongs to: the nearest to the day of the report. */
  const nearest = (m, on) => {
    const gap = m - on.getUTCMonth()
    return on.getUTCFullYear() + (gap > 6 ? -1 : gap < -6 ? 1 : 0)
  }
  const told = (d, m) =>
    names(d, MONTHS[m]) ||
    days.some((on) =>
      // The day it was written, or the weekday it names in the week before or after.
      Array.from({ length: 13 }, (_, i) => new Date(on.getTime() + (i - 6) * DAY)).some(
        (x, i) =>
          x.getUTCDate() === d &&
          x.getUTCMonth() === m &&
          (i === 6 ||
            source.includes(DAYS[x.getUTCDay()]) ||
            (i === 5 && /\b(yesterday|overnight)\b/i.test(source))),
      ),
    )
  const month = `(${MONTHS.join('|')})`
  const year = (y, m) => !y || days.some((on) => nearest(m, on) === Number(y)) || source.includes(y)
  return text
    .replace(new RegExp(`(?<![\\d.,])(\\d{1,2}) ${month}(?:,? (20\\d\\d))?`, 'g'), (all, d, m, y) =>
      told(Number(d), MONTHS.indexOf(m)) && year(y, MONTHS.indexOf(m)) ? m : all,
    )
    .replace(new RegExp(`${month} (\\d{1,2})(?![\\d.,]\\d|\\d)(?:,? (20\\d\\d))?`, 'g'), (all, m, d, y) =>
      told(Number(d), MONTHS.indexOf(m)) && year(y, MONTHS.indexOf(m)) ? m : all,
    )
    .replace(new RegExp(`${month} (20\\d\\d)`, 'g'), (all, m, y) =>
      (source.includes(m) || days.some((on) => on.getUTCMonth() === MONTHS.indexOf(m))) &&
      days.some((on) => nearest(MONTHS.indexOf(m), on) === Number(y))
        ? m
        : all,
    )
    .replace(new RegExp(`(?<![\\d.,]|${month} (?:\\d{1,2},? )?)20\\d\\d(?![\\d.,]*\\d)`, 'g'), (y) =>
      days.some(
        (on) =>
          on.getUTCFullYear() === Number(y) ||
          (on.getUTCFullYear() - 1 === Number(y) &&
            /\blast (year|January|February|March|April|May|June|July|August|September|October|November|December)\b/i.test(
              source,
            )) ||
          (on.getUTCFullYear() + 1 === Number(y) && /\bnext year\b/i.test(source)),
      )
        ? ''
        : y,
    )
}

/** Countries as other languages write them, in their own letters, for the outlets that are not in English. */
const abroad = (() => {
  let all
  return () => {
    if (all) return all
    const here = new Intl.DisplayNames(['en'], { type: 'region' })
    const codes = []
    for (let a = 65; a < 91; a++)
      for (let b = 65; b < 91; b++) {
        const code = String.fromCharCode(a, b)
        if (here.of(code) !== code && !/^(EU|EZ|UN|XA|XB|ZZ|QO)$/.test(code)) codes.push(code)
      }
    all = [
      'zh',
      'ja',
      'ko',
      'de',
      'fr',
      'es',
      'pt',
      'it',
      'nl',
      'sv',
      'pl',
      'tr',
      'ru',
      'uk',
      'ar',
      'fa',
      'ur',
      'id',
    ]
      .map((lang) => new Intl.DisplayNames([lang], { type: 'region' }))
      .flatMap((names) => codes.map((code) => [names.of(code).toLowerCase(), here.of(code)]))
    return all
  }
})()
/** Whether a text is in English, by its letters and its small words. A few words alone are taken to be. */
export const english = (text) => {
  const words = text.match(/\p{L}+/gu) ?? []
  const latin = words.filter((w) => /^\p{Script=Latin}/u.test(w)).length
  if (latin * 2 < words.length) return false
  const small = text.match(/\b(the|and|of|that|with|for|to)\b/gi) ?? []
  return words.length < 12 || small.length > words.length * 0.06
}
const countries = (source) => {
  const theirs = ' ' + source.toLowerCase().replace(/[^\p{L}\p{M}]+/gu, ' ')
  return abroad()
    .filter(([name]) => {
      if (/^[\u3000-\u9fff\uac00-\ud7af]+$/.test(name)) return name.length > 1 && source.includes(name)
      // Without its ending, so that ungarisch is Ungarn.
      return name.length > 3 && theirs.includes(' ' + (name.length > 6 ? name.slice(0, -2) : name))
    })
    .map(([, name]) => name)
    .join(' ')
}

const INITIALS = /\b\p{Lu}[\p{L}.]+(?:(?: (?:of|the|and|for|on|in|to|de|du))* \p{Lu}[\p{L}.]+){2,}/gu
const initials = (name) => (name.match(/(?<=^| )\p{Lu}/gu) ?? []).join('')
/** Every run of three capitals or more that a name makes: "the World Health Organization said" holds WHO. */
const short = (text) =>
  (text.match(INITIALS) ?? []).flatMap((name) => {
    const all = initials(name)
    return Array.from({ length: all.length }, (_, i) =>
      Array.from({ length: all.length - i }, (_, k) => all.slice(i, i + k + 1)),
    ).flat()
  })

/**
 * The numbers and names in the text that its source does not have.
 * @param {string} source
 * @param {string} text
 * @param {{ dates?: string[], as?: Record<string, string> }} [known] `dates`: the days its reports were written, which
 *   make a year or a day of the month right; `as`: for an outlet in another language, its own words for a name
 */
export const missing = (source, text, { dates = [], as = {} } = {}) => {
  const foreign = !english(source)
  const more = foreign ? countries(source) : ''
  // A translated name counts only if the words it stands for are there.
  const given = Object.entries(as)
    .filter(([, own]) => typeof own === 'string' && own.trim().length > 1 && source.includes(own.trim()))
    .map(([name]) => name)
  const all = `${source} ${more} ${given.join(' ')}`.replace(/United States( of America)?/g, 'US')
  const seen = ` ${flat(all).replace(/\s+/g, ' ')} `
  const capitals = all.match(/\p{Lu}[\p{L}\p{N}]*/gu) ?? []
  const starts = new Set(capitals.map((w) => flat(w)))
  const bodies = new Set(short(all))
  const spelt = text
    .replace(/United States( of America)?/g, 'US')
    .replace(/United Kingdom/g, 'UK')
    .replace(/European Union/g, 'EU')
    .replace(/United Nations/g, 'UN')
    // An institution written out, where the source has its initials.
    .replace(INITIALS, (name) => {
      const own = name.split(' ')
      const big = own.flatMap((w, i) => (/^\p{Lu}/u.test(w) ? [i] : []))
      for (let from = 0; from < big.length - 2; from++)
        for (let to = big.length; to > from + 2; to--) {
          const run = big.slice(from, to)
          if (new RegExp(`\\b${run.map((i) => own[i][0]).join('')}\\b`).test(all))
            for (const i of run) own[i] = own[i].toLowerCase()
        }
      return own.join(' ')
    })
  const names = spelt
    .split(/(?<=[.!?]) /)
    .flatMap((s) => s.trim().split(/\s+/).slice(1))
    .flatMap((w) => w.split(/[-–—/]/))
    .filter((w) => {
      if (!/^[^\p{L}\p{N}]*\p{Lu}/u.test(w)) return false
      const bare = flat(w.replace(/[’']s\b.*$/, '')).trim()
      const other = ALSO.find(([re]) => re.test(bare))
      if (other) return !other[1].test(all)
      if (ALIKE[bare]) return !new RegExp(` ${ALIKE[bare]}`).test(seen)
      if (bodies.has(w.replace(/[’']s\b.*$/, '').replace(/[^\p{L}]/gu, ''))) return false
      // The people of a place with a short name: Cubans, Iraqis, Peruvians.
      if (starts.has(bare.replace(/(?<=^\p{L}{4})(v?ian|an|n|i|ese)s?$/u, ''))) return false
      if (bare.length > 4) return !seen.includes(bare.slice(0, 5))
      // A short name is the whole of a word, or the start of a longer name: Cuba and Cuban, never Ali and alive.
      return !seen.includes(` ${bare} `) && !(bare.length > 2 && [...starts].some((s) => s.startsWith(bare)))
    })
  return [...unheld(all, undated(source, text, dates), foreign), ...names]
}
export const supported = (source, text, known) =>
  !/[<>]/.test(text) && missing(source, text, known).length === 0
