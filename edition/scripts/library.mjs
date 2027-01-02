// The picture library: every photograph we have printed or been offered, with what must be said beside it.
//
// The free libraries answer about ten questions a minute, and news returns to the same people, ships and
// buildings. So whatever was found once is kept here, and looked through before anybody else is asked.
// `library/index.json` holds a line for each picture and what each shelf held when it was last opened.
// `library/files/` holds the pictures that were printed, each with its maker and licence in a file beside it, and
// `library/small/` the copies others were judged by. None of it belongs in git; all of it outlives an edition.
//
//   EDITION_LIBRARY       another folder
//   EDITION_LIBRARY_MB    the most it may take on the disk, 600 unless set
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { cleared } from './screen.mjs'

const ROOT = process.env.EDITION_LIBRARY || fileURLToPath(new URL('../library/', import.meta.url))
const FILES = join(ROOT, 'files')
const INDEX = join(ROOT, 'index.json')
const SMALL = join(ROOT, 'small')
const MOST = (Number(process.env.EDITION_LIBRARY_MB) || 600) * 1e6
/** Lines of pictures nobody printed, and of shelves. At about 900 bytes each the index stays near 20 MB. */
const LINES = 20_000
mkdirSync(FILES, { recursive: true })
mkdirSync(SMALL, { recursive: true })

/** The line that goes with a printed file. It stands beside the file too, so that neither is ever without the other. */
const beside = (file) => join(FILES, file.replace(/\.webp$/, '.json'))
const index = { pictures: {}, shelves: {} }
const { pictures, shelves } = index
let seen = 0
/** Take in what the index on the disk says. Another process may have written there since it was last read. */
const load = () => {
  if (!existsSync(INDEX)) return
  const { mtimeMs } = statSync(INDEX)
  if (mtimeMs === seen) return
  try {
    const disk = JSON.parse(readFileSync(INDEX, 'utf8'))
    for (const [page, p] of Object.entries(disk.pictures ?? {})) {
      const own = pictures[page]
      pictures[page] = own ? { ...p, ...own, names: [...new Set([...p.names, ...own.names])] } : p
    }
    for (const [name, s] of Object.entries(disk.shelves ?? {}))
      if (!shelves[name] || shelves[name].at < s.at) shelves[name] = s
  } catch (error) {
    // Put aside rather than written over.
    renameSync(INDEX, `${INDEX}.broken`)
    console.error('  library: the index could not be read and starts anew:', error.message)
  }
  seen = mtimeMs
}
load()
// A printed picture the index has lost comes back with the line beside it.
for (const file of readdirSync(FILES))
  if (file.endsWith('.json'))
    try {
      const line = JSON.parse(readFileSync(join(FILES, file), 'utf8'))
      if (!pictures[line.page]?.file && existsSync(join(FILES, line.file))) pictures[line.page] = line
    } catch {}

const words = (t) =>
  (
    String(t ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .match(/[\p{L}\p{N}]{2,}/gu) ?? []
  )
    .filter(
      (w) =>
        !/^(the|of|in|on|at|and|for|with|by|to|from|jpg|file|20\d\d|january|february|march|april|may|june|july|august|september|october|november|december)$/.test(
          w,
        ),
    )
    // "Oil tankers" finds an oil tanker.
    .map((w) => (w.length > 4 ? w.replace(/(?<![su])s$/, '') : w))

/** Remember pictures, and under which name they were found. */
const remember = (list, name) => {
  for (const { bytes, ...p } of list) {
    if (!p.page) continue
    const old = pictures[p.page] ?? {}
    pictures[p.page] = {
      ...old,
      ...p,
      at: Date.now(),
      // When it first came here. An older line has no such date and is taken for an old picture.
      born: pictures[p.page] ? old.born : Date.now(),
      names: [...new Set([...(old.names ?? []), ...(name ? [name] : [])])].slice(-12),
    }
  }
}
/** Whether a picture may be printed: true, false, or null if it has not been looked at. See screen.mjs. */
export const verdict = ({ page }) => cleared(pictures[page])
/** Keep what was said of a picture, so that it is asked once. */
export const mark = (photo, screen) => remember([{ ...photo, screen }])
/** What a shelf held, if it was opened lately enough: this month's fill up daily, the others slowly. */
export const opened = (name, at = Date.now()) => {
  const s = shelves[name]
  const days =
    /\b(January|February|March|April|May|June|July|August|September|October|November|December) 20\d\d$/.test(
      name,
    )
      ? 0.75
      : /\b20\d\d\b/.test(name)
        ? 3
        : 30
  return s && at - s.at < days * 864e5 ? s.pages.map((p) => pictures[p]).filter(Boolean) : null
}
export const close = (name, list, at = Date.now()) => {
  remember(list, name)
  shelves[name] = { at, pages: list.map((p) => p.page) }
  // Asked for slowly, so not to be lost if the step is stopped.
  if (list.length && Date.now() - stored > 3000) store()
}
/** The name a picture was found under, without what kind of shelf it was or its month and year. */
const bare = (name) => {
  if (!bares.has(name))
    bares.set(
      name,
      words(name.replace(/^(article|inside) /, ''))
        .toSorted()
        .join(' '),
    )
  return bares.get(name)
}
const bares = new Map()
/** The words of a picture's title and description. */
const own = (p) => {
  const text = `${p.subject} ${p.caption ?? ''} ${p.about ?? ''}`
  if (owns.get(p.page)?.text !== text) owns.set(p.page, { text, words: new Set(words(text)) })
  return owns.get(p.page).words
}
const owns = new Map()
/**
 * Pictures filed under any of these names, or whose title or description has every word of one.
 * @param {string[]} names the ones that fit best first
 * @param {number} most
 * @param {string} [day] today. One printed in the last days waits behind those that were not.
 */
export const lookup = (names, most = 6, day) => {
  const wanted = names.map((n) => ({ w: words(n), own: bare(n) })).filter(({ w }) => w.length)
  const since = day ? new Date(Date.parse(day) - 3 * 864e5).toISOString().slice(0, 10) : '9999'
  const found = []
  for (const p of Object.values(pictures)) {
    if ((!p.file && !p.from) || cleared(p) === false) continue
    const filed = new Set(p.names?.map(bare))
    const title = new Set(words(p.subject))
    const told = own(p)
    const long = (n) => n.w.join('').length > 4
    const bears = wanted.findIndex((n) => filed.has(n.own) || (long(n) && n.w.every((x) => title.has(x))))
    // Filed under a later name says more than an earlier one mentioned in the description.
    const at = bears >= 0 ? bears : wanted.findIndex((n) => long(n) && n.w.every((x) => told.has(x)))
    if (at >= 0) found.push({ p, at, sure: bears >= 0 })
  }
  const age = (p) => p.day ?? p.taken ?? ''
  const late = (p) => (p.used >= since ? 1 : 0)
  // What is only mentioned in a description comes after what was filed under the name or bears it.
  const lists = wanted.map((_, i) =>
    found
      .filter((f) => f.at === i)
      .sort((a, b) => b.sure - a.sure || late(a.p) - late(b.p) || age(b.p).localeCompare(age(a.p)))
      .map((f) => f.p),
  )
  // One from each name in turn, so that a leader with a hundred portraits does not fill the sheet.
  const out = []
  for (let n = 0; out.length < most && lists.some((l) => l[n]); n++)
    for (const l of lists) if (l[n] && out.length < most) out.push({ ...l[n] })
  return out
}
/** A printed picture's file, copied in the first time and out again whenever it returns. */
export const keep = (photo, folder, day) => {
  const path = join(folder, photo.file)
  if (existsSync(path) && !existsSync(join(FILES, photo.file))) copyFileSync(path, join(FILES, photo.file))
  const { fit, ...rest } = photo
  remember([{ ...rest, used: day }])
  writeFileSync(beside(photo.file), JSON.stringify(pictures[photo.page]))
}
export const fetchKept = (photo, folder) => {
  const mine = photo.file && join(FILES, photo.file)
  if (!mine || !existsSync(mine)) return false
  if (!existsSync(join(folder, photo.file))) copyFileSync(mine, join(folder, photo.file))
  return true
}
const name = (photo) => createHash('sha1').update(photo.page).digest('hex').slice(0, 16) + '.jpg'
export const bytesOf = (photo) => {
  const mine = photo.file && join(FILES, photo.file)
  if (mine && existsSync(mine)) return readFileSync(mine)
  const small = join(SMALL, name(photo))
  return existsSync(small) ? readFileSync(small) : null
}
/** The small copy a picture was judged by, so that judging it again costs no download. Some 40 KB each. */
export const keepSmall = async (photo, bytes) => {
  const small = await sharp(bytes)
    .rotate()
    .resize({ width: 500, height: 500, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 78 })
    .toBuffer()
  writeFileSync(join(SMALL, name(photo)), small)
  return small
}
let stored = 0
export const store = () => {
  stored = Date.now()
  load()
  const own = `${INDEX}.${process.pid}`
  writeFileSync(own, JSON.stringify(index))
  renameSync(own, INDEX)
  seen = statSync(INDEX).mtimeMs
  return {
    pictures: Object.keys(pictures).length,
    files: Object.values(pictures).filter((p) => p.file).length,
  }
}
/**
 * Keep the folder within its size. What was never printed goes first, the longest unseen before the rest; then
 * the printed files longest unused. Their lines stay, and lead to where they can be had again. A file whose maker
 * and licence are not known is not kept at all.
 * @param {number} [most] bytes
 */
export const trim = (most = MOST) => {
  load()
  const list = Object.values(pictures)
  for (const p of list) if (p.file && !existsSync(join(FILES, p.file))) delete p.file
  const plain = list
    .filter((p) => !p.used && !p.file)
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
    .slice(LINES)
  for (const p of plain) delete pictures[p.page]
  const ages = Object.entries(shelves).sort((a, b) => b[1].at - a[1].at)
  for (const [shelf] of ages.slice(LINES)) delete shelves[shelf]

  const mine = new Map(list.map((p) => [name(p), p]))
  const printed = new Map(list.filter((p) => p.file).map((p) => [p.file, p]))
  const files = []
  for (const [folder, known] of [
    [SMALL, mine],
    [FILES, printed],
  ])
    for (const file of readdirSync(folder)) {
      if (folder === FILES && file.endsWith('.json')) continue
      const { size } = statSync(join(folder, file))
      const p = known.get(file)
      if (p?.license && pictures[p.page]) files.push({ path: join(folder, file), file, size, p, folder })
      else rmSync(join(folder, file), { force: true })
    }
  let total = files.reduce((n, f) => n + f.size, 0)
  const first = (f) => (f.folder === SMALL ? (f.p.used ? 1 : 0) : 2)
  files.sort(
    (a, b) =>
      first(a) - first(b) ||
      String(a.p.used ?? '').localeCompare(String(b.p.used ?? '')) ||
      (a.p.at ?? 0) - (b.p.at ?? 0),
  )
  let gone = 0
  for (const f of files) {
    if (total <= most) break
    rmSync(f.path, { force: true })
    if (f.folder === FILES) {
      rmSync(beside(f.file), { force: true })
      delete f.p.file
    }
    total -= f.size
    gone++
  }
  // What was dropped must not come back from the disk.
  seen = existsSync(INDEX) ? statSync(INDEX).mtimeMs : 0
  store()
  return { mb: Math.round(total / 1e6), gone }
}
