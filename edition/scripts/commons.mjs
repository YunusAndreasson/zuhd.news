// Free photographs from Wikipedia and Wikimedia Commons, asked for slowly and remembered in the library.
import { close, opened } from './library.mjs'

let until = Infinity
let margin = 0
/** Nothing is asked after this, and no answer waited for. No new shelf is opened in the last `late` milliseconds. */
export const stopAt = (time, late = 0) => {
  until = time
  margin = late
}
const wait = (ms) => new Promise((done) => setTimeout(done, Math.max(0, ms)))
/** How many questions at once, and the pause after each. Commons answers about ten a minute from someone it
 * does not know, and the originals are soon refused for ten minutes. The smaller copies are made for handing out. */
export const PACE = {
  'commons.wikimedia.org': { lanes: 1, pause: 6000 },
  'upload.wikimedia.org': { lanes: 1, pause: 6000 },
  // The same limit, but it lets somebody who has been quiet ask a few things quickly.
  'en.wikipedia.org': { lanes: 1, pause: 1000 },
  'thumb.wikimedia.org': { lanes: 4, pause: 250 },
}
/** After this many failures in a row a host is left alone for a while, and everyone in its queue sent home. */
const ENOUGH = 3
const ALONE = 60_000
const hosts = new Map()
const hostOf = (host) => {
  if (!hosts.has(host))
    hosts.set(host, {
      ...(PACE[host] ?? { lanes: 1, pause: 1000 }),
      busy: 0,
      line: [],
      rest: 0,
      failed: 0,
      shut: 0,
      asked: 0,
    })
  return hosts.get(host)
}
/** Whether a host has stopped answering, so that what it could not give is not held against a story. */
export const down = () => [...hosts.values()].some((h) => h.failed >= ENOUGH)
/** How many questions each host was asked. */
export const asked = () => Object.fromEntries([...hosts].map(([name, h]) => [name, h.asked]))
const failing = (h, why) => {
  if (++h.failed >= ENOUGH) h.shut = Date.now() + ALONE
  return Error(why)
}
// The libraries are free and shared, so each is asked a few things at a time at most, with a pause between,
// and is left alone for as long as it says when it has had enough.
const ask = async (h, url) => {
  for (const again of [true, false]) {
    await wait(h.rest - Date.now())
    if (Date.now() > until) throw Error('no time left')
    if (Date.now() < h.shut) throw Error('not answering')
    h.asked++
    const res = await fetch(url, {
      headers: { 'user-agent': 'news-edition/1.0' },
      signal: AbortSignal.timeout(Math.max(1, Math.min(20_000, until - Date.now()))),
    }).catch((error) => {
      throw Date.now() >= until ? Error('no time left') : failing(h, error.message)
    })
    if (res.ok) {
      h.failed = 0
      return res
    }
    await res.body?.cancel()
    if (res.status === 429) {
      const rest = (Number(res.headers.get('retry-after')) || 15) * 1000
      h.rest = Math.max(h.rest, Date.now() + Math.min(60_000, rest))
      // A long rest is not waited for.
      if (again && rest <= 60_000 && h.rest < until) continue
      throw failing(h, 'HTTP 429')
    }
    // One missing file says nothing about the host. Being refused or an error of its own does.
    if (res.status === 403 || res.status >= 500) throw failing(h, 'HTTP ' + res.status)
    h.failed = 0
    throw Error('HTTP ' + res.status)
  }
}
const pump = (h) => {
  while (h.busy < h.lanes && h.line.length) {
    const { url, pause, done, fail } = h.line.shift()
    h.busy++
    ask(h, url)
      .then(done, fail)
      .then(() => wait(Date.now() < h.shut ? 0 : pause))
      .then(() => {
        h.busy--
        pump(h)
      })
  }
}
export const get = (url, pause = 0) => {
  const h = hostOf(new URL(url).host)
  return new Promise((done, fail) => {
    h.line.push({ url, pause: Math.max(pause, h.pause), done, fail })
    pump(h)
  })
}
const api = async (host, params) => {
  const url =
    `https://${host}/w/api.php?` + new URLSearchParams({ format: 'json', formatversion: '2', ...params })
  for (const again of [true, false]) {
    const { query, error } = await (await get(url)).json()
    if (!error) return query ?? { pages: [] }
    // A question it cannot answer is our fault. One it is too busy for is asked once more.
    if (!/ratelimited|maxlag|readonly|internal|timeout/.test(error.code)) throw Error(error.info)
    if (!again) throw failing(hostOf(host), error.info)
    await wait(6000)
  }
}
const strip = (html) =>
  String(html ?? '')
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
const FREE =
  /^(CC0|CC BY(-SA)? [\d.]+|CC BY(-SA)? [\d.]+ [a-z]{2}|Public domain|PDM.*|GODL-India|OGL.*|KOGL Type 1|Attribution)/i
/** The address of a smaller copy, in one of the widths the library keeps ready: 500, 960, 1280 or 1920. */
const sized = (url, width) => {
  const [, kind, path, name] = String(url).match(/\/wikipedia\/(\w+)\/(?:thumb\/)?(\w\/\w\w\/([^/?]+))/) ?? []
  return name && `https://thumb.wikimedia.org/wikipedia/${kind}/thumb/${path}/${width}px-${name}`
}
/** A picture from the library or from a list, by the first address that answers. The original comes last. */
export const file = async (p, widths) => {
  const from = p.from ?? p.small
  const urls = [...widths.map((w) => sized(from, w)), from].filter(Boolean)
  for (const url of new Set(urls))
    try {
      return Buffer.from(await (await get(url)).arrayBuffer())
    } catch (error) {
      // Only a copy wider than its original is worth asking for in another size.
      if (!/^HTTP 4(?!29|03)/.test(error.message) || url === urls.at(-1)) throw error
    }
}
/** What must be known of a Commons file to print it, or null when it may not be. */
const describe = (file, subject) => {
  const meta = file.extmetadata ?? {}
  const license = strip(meta.LicenseShortName?.value)
  const author = strip(meta.Artist?.value).slice(0, 80)
  if (!FREE.test(license) || (!author && !/public domain|CC0/i.test(license))) return null
  return {
    subject,
    about: strip(meta.ImageDescription?.value).slice(0, 260),
    taken: (strip(meta.DateTimeOriginal?.value).match(/\b(1[89]|20)\d{2}\b/) ?? [''])[0],
    day: strip(meta.DateTimeOriginal?.value).match(/\b20\d{2}-\d{2}-\d{2}\b/)?.[0],
    author: author || 'Unknown author',
    license,
    licenseUrl: /^https?:\/\//.test(meta.LicenseUrl?.value ?? '') ? meta.LicenseUrl.value : undefined,
    page: file.descriptionurl,
    from: file.url ?? file.thumburl,
    wide: file.width,
  }
}
const SHAPE = (w, h) => w >= 900 && h >= 500 && w / h < 2.6 && h / w < 1.6
/** Free photographs printed inside a Wikipedia article, the largest first. */
export const inside = async (title) => {
  const kept = opened(`inside ${title}`)
  if (kept) return kept
  try {
    const { pages } = await api('en.wikipedia.org', {
      action: 'query',
      generator: 'images',
      gimlimit: '40',
      redirects: '1',
      titles: title,
      prop: 'imageinfo',
      iiprop: 'url|size|extmetadata',
    })
    const list = (pages ?? [])
      .filter(
        (p) =>
          /\.jpe?g$/i.test(p.title) &&
          !/\b(map|logo|flag|chart|diagram|seal|signature)\b/i.test(p.title) &&
          p.imageinfo?.[0] &&
          SHAPE(p.imageinfo[0].width, p.imageinfo[0].height),
      )
      .map((p) => ({ ...p.imageinfo[0], name: p.title.replace(/^File:|\.jpe?g$/gi, '') }))
      .sort((a, b) => (b.width > b.height) - (a.width > a.height) || b.width - a.width)
      .map((i) => describe(i, i.name))
      .filter(Boolean)
      .slice(0, 5)
    close(`inside ${title}`, list)
    return list
  } catch (error) {
    console.error(`  inside "${title}": ${error.message}`)
    return []
  }
}
const MONTHS = [0, 1].map((back) => {
  const d = new Date(Date.now())
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() - back)
  return d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
})
export const YEAR = new Date().getUTCFullYear()
/** In the first weeks of a year its own shelves are still empty. */
export const YEARS = new Date().getUTCMonth() < 2 ? [YEAR, YEAR - 1] : [YEAR]
/** The shelves of a person, the narrowest and newest first. */
export const shelvesOf = (who) => [...MONTHS, ...YEARS].map((when) => `${who} in ${when}`).concat(who)
/** How many files lie under a name itself, going by the last survey. */
export const filed = (name) => files.get(name) ?? 0
const files = new Map()
/** What Commons keeps on one shelf, the newest first. Governments and armies put this week's pictures there, and
 * volunteers sort them by who, what and month: "JD Vance in December 2026". The search is often too busy
 * to answer; the shelves are not. */
const shelves = new Map()
/** How many files and shelves each name holds, asked for all at once: most guesses do not exist. */
const holds = new Map()
export const wanted = ({ people = [], events = [] }) => [...people.flatMap(shelvesOf), ...events]
export const survey = async (names) => {
  const ask = [...new Set(names)].filter((n) => {
    const kept = opened(n)
    if (kept) holds.set(n, kept.length)
    return !holds.has(n)
  })
  for (let i = 0; i < ask.length; i += 50) {
    const { pages, normalized } = await api('commons.wikimedia.org', {
      action: 'query',
      prop: 'categoryinfo',
      titles: ask
        .slice(i, i + 50)
        .map((n) => `Category:${n}`)
        .join('|'),
    })
    const real = new Map((normalized ?? []).map((n) => [n.from, n.to]))
    for (const n of ask.slice(i, i + 50)) {
      const page = pages.find((p) => p.title === (real.get(`Category:${n}`) ?? `Category:${n}`))
      if (page?.missing) close(n, [])
      files.set(n, page?.categoryinfo?.files ?? 0)
      holds.set(n, page?.missing ? 0 : (page?.categoryinfo?.files ?? 0) + (page?.categoryinfo?.subcats ?? 0))
    }
  }
}
export const shelf = (name, deeper = true) => {
  const kept = opened(name)
  if (kept) return Promise.resolve(kept)
  if (holds.get(name) === 0 || Date.now() > until - margin) return Promise.resolve([])
  if (!shelves.has(name))
    shelves.set(
      name,
      (async () => {
        const { pages } = await api('commons.wikimedia.org', {
          action: 'query',
          generator: 'categorymembers',
          gcmtitle: `Category:${name}`,
          gcmtype: 'file|subcat',
          gcmsort: 'timestamp',
          gcmdir: 'desc',
          gcmlimit: '40',
          prop: 'imageinfo',
          iiprop: 'url|size|extmetadata',
        })
        const files = (pages ?? [])
          .filter(
            (p) =>
              /\.jpe?g$/i.test(p.title) &&
              p.imageinfo?.[0] &&
              p.imageinfo[0].width > p.imageinfo[0].height &&
              SHAPE(p.imageinfo[0].width, p.imageinfo[0].height),
          )
          .map((p) => describe(p.imageinfo[0], p.title.replace(/^File:|\.jpe?g$/gi, '')))
          .filter((p) => p && Number(p.taken) >= YEAR - 1)
        if (files.length || !deeper) {
          close(name, files)
          return files
        }
        const below = (pages ?? [])
          .filter((p) => /^Category:/.test(p.title) && !/video|audio|cropped|screenshot|map/i.test(p.title))
          .slice(0, 1)
          .map((p) => p.title.slice(9))
        for (const sub of below) files.push(...(await shelf(sub, false)))
        close(name, files)
        return files
      })().catch((error) => {
        console.error(`  shelf "${name}": ${error.message}`)
        return []
      }),
    )
  return shelves.get(name)
}
/** The most recent pictures of those who act in a story and of the event itself. */
export const hunt = async ({ people = [], events = [] }) => {
  const found = []
  for (const who of people.slice(0, 2)) {
    // The fullest of the narrow shelves: one question for each person.
    const [first] = shelvesOf(who).filter((n) => holds.get(n))
    if (first) found.push(await shelf(first))
  }
  for (const what of events.filter((e) => holds.get(e)).slice(0, 2)) found.push(await shelf(what))
  // A few from each, the latest first, so that no one of them fills the sheet.
  for (const list of found) list.sort((a, b) => (b.day ?? b.taken).localeCompare(a.day ?? a.taken))
  return [0, 1, 2, 3].flatMap((n) => found.flatMap((list) => list[n] ?? [])).slice(0, 6)
}
/** Titles waiting to be asked about, and who waits for each. */
const waiting = new Map()
let asking = false
/** Fifty titles are one question, so whatever has gathered while the last was answered goes together. */
const askAll = async () => {
  asking = true
  await wait(200)
  while (waiting.size) {
    const some = [...waiting].slice(0, 50)
    for (const [title] of some) waiting.delete(title)
    const found = await leads(some.map(([title]) => title)).catch((error) => {
      console.error(`  articles: ${error.message}`)
      return new Map()
    })
    for (const [title, { resolve }] of some) resolve(found.get(title))
  }
  asking = false
}
/** The lead photograph of each Wikipedia article that has a free one, with what must be printed beside it. */
const leads = async (titles) => {
  const found = new Map()
  const pages = await api('en.wikipedia.org', {
    action: 'query',
    redirects: '1',
    prop: 'pageimages',
    piprop: 'name',
    pilimit: '50',
    pilicense: 'free',
    titles: titles.join('|'),
  })
  const wanted = (pages.pages ?? []).filter((p) => /\.jpe?g$/i.test(p.pageimage ?? ''))
  const names = [...new Set(wanted.map((p) => 'File:' + p.pageimage.replaceAll('_', ' ')))]
  // Wikipedia knows the files on Commons too, and answers sooner.
  const files = names.length
    ? await api('en.wikipedia.org', {
        action: 'query',
        prop: 'imageinfo',
        iiprop: 'url|size|extmetadata',
        titles: names.join('|'),
      })
    : { pages: [] }
  const info = new Map((files.pages ?? []).map((f) => [f.title, f.imageinfo?.[0]]))
  const moved = new Map([...(pages.normalized ?? []), ...(pages.redirects ?? [])].map((r) => [r.from, r.to]))
  for (const title of titles) {
    let name = title
    for (let hop = 0; hop < 3 && moved.has(name); hop++) name = moved.get(name)
    const page = wanted.find((p) => p.title === name)
    const file = page && info.get('File:' + page.pageimage.replaceAll('_', ' '))
    const photo = file && file.width >= 900 && file.height >= 500 ? describe(file, page.title) : null
    if (photo) found.set(title, photo)
    // A file nothing was said about is asked for again another time.
    if (!page || file) close(`article ${title}`, photo ? [photo] : [])
  }
  return found
}
/** Free photographs for Wikipedia titles. Whoever asks at the same time shares the question. */
export const pictures = async (all) => {
  const found = new Map()
  await Promise.all(
    [...new Set(all)].map(async (title) => {
      const kept = opened(`article ${title}`)
      if (!kept && !waiting.has(title)) waiting.set(title, Promise.withResolvers())
      const answer = kept ? kept[0] : waiting.get(title).promise
      if (!kept && !asking) askAll()
      const photo = await answer
      if (photo) found.set(title, { ...photo })
    }),
  )
  return found
}
