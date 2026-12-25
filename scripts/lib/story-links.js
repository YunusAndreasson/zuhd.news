// The thread a story belongs to: what the newsroom published before it on the
// same matter, and since.
//
// By words, not by a model. The corpus is short and dense: a headline of four
// words, a slug of eight, five sentences with the names in them. Two articles
// that share `epstein`, `files`, `veto` and `massie` are one story whoever
// reads them, and a term's weight is how rare it is in fifteen thousand
// articles (tf–idf, cosine). Nothing is spent a cycle and nothing is guessed.
//
// What goes wrong with that is one loud name. Everything Samsung has announced
// is near everything else it has, and everything Ursula von der Leyen has said
// is near her third term, on a name worth four rare words. So the words of one
// shared subject count as one piece of evidence, and a pair is kept only when
// what is left without its strongest piece still says the same story
// (`MIN_REST`) from at least `MIN_PIECES` directions. A story with no such
// neighbour has no thread, and the page says nothing: a link that is only
// nearly right costs more than none.

const STOP = new Set(
  ('a an the and or but nor of in on at to for from by with as into onto over under after before between among during ' +
    'against about across through without within while until since amid than then that this these those there here it its ' +
    'is are was were be been being am do does did has have had having will would can could may might must shall should ' +
    'not no yes also just only even still yet more most less least much many some any all each every both few other others ' +
    'another such same own too very now again ever never always often he she they them his her their hers theirs we our us ' +
    'you your i me my who whom whose which what when where why how one two three four five six seven eight nine ten first ' +
    'second third last next new old says said say told tells tell according reported report reports year years month months ' +
    'week weeks day days today yesterday tomorrow monday tuesday wednesday thursday friday saturday sunday january ' +
    'february march april june july august september october november december per cent percent million billion trillion ' +
    'von der van del bin ibn').split(' '),
)

/** A term in more of the corpus than this is grammar with a capital. */
const COMMON = 1 / 10

/** How alike a pair has to be, in all. */
const MIN_SCORE = 0.28
/**
 * And how alike when the two name countries and none in common: a mine that
 * falls in on its miners in Sudan is not the next step of one in Bolivia, and
 * two central banks raising rates are two stories in the same eight words.
 */
const MIN_SCORE_ABROAD = 0.38
/** And with its strongest piece of evidence taken away. */
const MIN_REST = 0.15
/** How many separate things the two have to share. */
const MIN_PIECES = 3
/** A shared term counts as a thing shared from here. */
const PIECE = 0.012

const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Singular enough: `tankers` and `tanker` are one word, `sanctions` and `sanction`. */
const stem = (w) =>
  w.length < 4 ? w : w.replace(/ies$/, 'y').replace(/(ss|x|ch|sh)es$/, '$1').replace(/([^su])s$/, '$1')

/** @param {string} text */
export const terms = (text) =>
  (fold(text).replace(/[’']s\b/g, '').match(/[\p{L}\p{N}][\p{L}\p{N}-]*/gu) ?? [])
    .filter((w) => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w))
    .map(stem)

/**
 * @typedef {object} Link
 * @property {import('./archive.js').ArchiveStory} story
 * @property {number} score
 */

/**
 * @param {import('./archive.js').ArchiveStory[]} stories the whole archive
 * @param {(slug: string) => { id: string, label: string, kind: string }[]} subjectsOf a story's subjects and countries
 */
export function linkStories(stories, subjectsOf) {
  const index = new Map(stories.map((s, i) => [s.slug, i]))
  const bags = stories.map((story) => {
    /** @type {Map<string, number>} */
    const bag = new Map()
    const add = (words, weight) => {
      for (const w of words) bag.set(w, (bag.get(w) ?? 0) + weight)
    }
    // The slug is the wire's headline and the published one is the desk's:
    // between them they name the thing twice, in different words.
    add(terms(story.title), 2)
    add(terms(story.slug.slice(11).replace(/-/g, ' ')), 2)
    add(terms(story.blocks.join(' ')), 1)
    return bag
  })
  const df = new Map()
  for (const bag of bags) for (const w of bag.keys()) df.set(w, (df.get(w) ?? 0) + 1)

  /** @type {Map<string, number[]>} term → story index, weight, story index, weight… */
  const postings = new Map()
  const vectors = bags.map((bag, i) => {
    let norm = 0
    /** @type {Array<[string, number]>} */
    const v = []
    for (const [w, f] of bag) {
      const n = df.get(w)
      if (n < 2) continue
      const x = (1 + Math.log(f)) * Math.log(stories.length / n)
      norm += x * x
      if (n <= Math.max(20, stories.length * COMMON)) v.push([w, x])
    }
    norm = Math.sqrt(norm) || 1
    for (const pair of v) {
      pair[1] /= norm
      const p = postings.get(pair[0])
      if (p) p.push(i, pair[1])
      else postings.set(pair[0], [i, pair[1]])
    }
    return new Map(v)
  })

  const countriesOf = (slug) => subjectsOf(slug).filter((s) => s.kind === 'country').map((s) => s.id)

  /** The words of each of a story's subjects, as one piece of evidence each. */
  const pieceOf = (story) => {
    const piece = new Map()
    for (const s of subjectsOf(story.slug)) for (const w of terms(s.label)) if (!piece.has(w)) piece.set(w, s.label)
    return piece
  }

  /** A story's score against each of the others, zeroed again as it is read. */
  const sums = new Float64Array(stories.length)

  /**
   * The stories on the same matter, most alike first.
   *
   * @param {string} slug
   * @returns {Link[]}
   */
  const neighbours = (slug) => {
    const i = index.get(slug)
    if (i === undefined) return []
    /** @type {number[]} */
    const touched = []
    for (const [w, x] of vectors[i]) {
      const p = postings.get(w)
      for (let k = 0; k < p.length; k += 2) {
        const j = p[k]
        if (j === i) continue
        if (sums[j] === 0) touched.push(j)
        sums[j] += x * p[k + 1]
      }
    }
    const piece = pieceOf(stories[i])
    const here = countriesOf(slug)
    /** @type {Link[]} */
    const out = []
    for (const j of touched) {
      const score = sums[j]
      sums[j] = 0
      if (score < MIN_SCORE) continue
      const there = countriesOf(stories[j].slug)
      const abroad = here.length > 0 && there.length > 0 && !here.some((c) => there.includes(c))
      if (abroad && score < MIN_SCORE_ABROAD) continue
      const pieces = new Map()
      for (const [w, x] of vectors[i]) {
        const y = vectors[j].get(w)
        if (!y) continue
        const key = piece.get(w) ?? w
        pieces.set(key, (pieces.get(key) ?? 0) + x * y)
      }
      const strengths = [...pieces.values()]
      if (strengths.filter((s) => s >= PIECE).length < MIN_PIECES) continue
      if (score - Math.max(...strengths) < MIN_REST) continue
      out.push({ story: stories[j], score })
    }
    return out.sort((a, b) => b.score - a.score || b.story.t - a.story.t)
  }

  /**
   * The story that stands for a set: a subject's month, a subject's week, a day.
   *
   * The one nearest the middle of them, in the same terms, since a set's own
   * centre is what it is about. The wire's count of articles on the event
   * settles between near-equals and no more than that: by coverage alone Gaza's
   * August was Ratko Mladić dying in The Hague, a story every outlet carried
   * and Gaza is one sentence of.
   *
   * @param {import('./archive.js').ArchiveStory[]} set
   * @param {(story: import('./archive.js').ArchiveStory) => boolean} [about] whether a story names the subject where a reader would see it
   * @returns {import('./archive.js').ArchiveStory}
   */
  const leadOf = (set, about = () => true) => {
    if (set.length === 1) return set[0]
    const centre = new Map()
    for (const s of set) for (const [w, x] of vectors[index.get(s.slug)]) centre.set(w, (centre.get(w) ?? 0) + x)
    let best = set[0]
    let top = -1
    for (const s of set) {
      let score = 0
      for (const [w, x] of vectors[index.get(s.slug)]) score += x * centre.get(w)
      score *= (1 + 0.12 * Math.log1p(s.coverage)) * (about(s) ? 1 : 0.5)
      if (score > top) {
        top = score
        best = s
      }
    }
    return best
  }

  return { neighbours, leadOf }
}

/** One day's worth of a story is one entry in its thread. */
const APART_MS = 36 * 3_600_000

/**
 * A step has to be at least this much of the best one. Where a thread has a
 * neighbour at 0.6, one at 0.28 is the same week's news and not the same story.
 */
const OF_BEST = 0.5

/**
 * The thread to print under a story: up to `before` earlier steps and `after`
 * later ones, each oldest first.
 *
 * The most alike are taken first and one that stands within a day and a half
 * of a step already taken is passed over, because a thread is read for how a
 * thing moved: five reports of one Tuesday are one step. So is a headline
 * printed twice.
 *
 * @param {Link[]} links `neighbours`, most alike first
 * @param {number} t the story's own time, ms
 * @param {{ before?: number, after?: number }} [size]
 * @returns {{ before: import('./archive.js').ArchiveStory[], since: import('./archive.js').ArchiveStory[] }}
 */
export function threadOf(links, t, { before = 4, after = 3 } = {}) {
  const floor = OF_BEST * (links[0]?.score ?? 0)
  const take = (side, limit) => {
    /** @type {import('./archive.js').ArchiveStory[]} */
    const taken = []
    for (const { story, score } of side) {
      if (taken.length === limit || score < floor) break
      if (Math.abs(story.t - t) < APART_MS / 6) continue
      if (taken.some((s) => Math.abs(s.t - story.t) < APART_MS || s.title === story.title)) continue
      taken.push(story)
    }
    return taken.sort((a, b) => a.t - b.t)
  }
  return {
    before: take(links.filter((l) => l.story.t < t), before),
    since: take(links.filter((l) => l.story.t > t), after),
  }
}
