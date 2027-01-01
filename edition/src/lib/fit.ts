// The opening of the front page in three columns of one length, whatever the day brings.
//
// An edition may open on a photograph, a map or a chart, with four reports beneath it or none, and three things
// may have changed or nothing. So each block's height on a wide screen is reckoned from its words, and the
// numbers of stories in the columns are those that end them closest together.
import { depth } from './depth'
import type { Chart } from './charts'
import type { Story } from './edition'
import { told } from './format'
import { learn, upright } from './learn'
import { visual } from './visual'

/** Lines taken by a text, of which so many letters go in one. The last words of a line seldom fill it. */
const lines = (text: string, letters: number) => Math.ceil(text.length / letters)
/** A chart on its grey plate, in a column of so many pixels. */
const plate = (c: Chart, wide: boolean) => {
  const head = 30 + lines(c.title, wide ? 62 : 38) * 21 + (wide ? 24 : 0)
  if (c.form === 'line') return head + (wide ? 200 : 150)
  if (c.form === 'share') return head + (wide ? 270 : 170) + c.rows.length * 24
  return head + c.rows.length * (c.form === 'dates' ? 40 : 46)
}
/** Heights at 1440 pixels, where the columns are 586, 370 and 275 wide. */
const seen = (s: Story, large: boolean, chart = true) => {
  const v = visual(s, { large, chart })
  if (!v) return 0
  if (v.kind === 'plate') return plate(v.plate, large) + 12
  // A picture higher than wide gets a higher frame across the first column.
  if (large && v.kind === 'photo') return upright(learn(s).photo!) ? 534 : 358
  return large ? 372 : v.kind === 'photo' ? 186 : 262
}
const claimed = (s: Story, letters: number) => {
  const claim = depth(s).claim
  return claim && told(claim, `${s.title} ${s.lead}`) < 0.6 ? 8 + lines(claim, letters) * 20 : 0
}
export const tall = {
  lead: (s: Story) =>
    24 + lines(s.title, 21) * 56 + lines(s.lead, 53) * 30 + claimed(s, 75) + 28 + seen(s, true),
  chart: (c: Chart) => (c.form === 'dates' ? 95 + c.rows.length * 37 : plate(c, true)),
  mid: (s: Story, chart: boolean) =>
    24 + lines(s.title, 21) * 35 + lines(s.lead, 45) * 24 + claimed(s, 48) + seen(s, false, chart) + 10,
  row: (s: Story) => {
    const small = !!visual(s, { thumb: true })
    return 21 + Math.max(small ? 69 : 0, lines(s.title, small ? 27 : 41) * 21 + 23)
  },
  card: (s: Story) =>
    30 + lines(s.title, 24) * 24 + (learn(s).photo ? 195 : lines(s.lead, 33) * 24 + claimed(s, 36)),
  line: (s: Story) => 33 + lines(s.title, 33) * 21,
  change: (c: { was: string; now: string }) => 41 + lines(c.was, 31) * 19 + lines(c.now, 26) * 20,
  due: (text: string) => 13 + lines(text, 29) * 20,
}
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)

interface Given {
  /** What the first column holds without the cards that may fill it. */
  lead: number
  /** The stories in order, once so many rows are to stand beneath the first. */
  rest: (rows: number) => Story[]
  /** Whether a story's chart may stand with it. */
  free: (s: Story) => boolean
  /** Everything in the third column but the headlines. */
  rail: number
}
export interface Fit {
  rows: number
  cards: number
  heads: number
}
export const fit = ({ lead, rest, free, rail }: Given): Fit => {
  let best: Fit & { cost: number } = { rows: 4, cards: 0, heads: 6, cost: Infinity }
  for (const cards of [0, 2, 4])
    for (let rows = 3; rows <= 12; rows++) {
      const [first, ...others] = rest(rows)
      if (!first) return best
      const beneath = others.slice(rows, rows + cards)
      const a =
        lead +
        sum([0, 2].map((i) => Math.max(0, ...beneath.slice(i, i + 2).map(tall.card)) + (beneath[i] ? 24 : 0)))
      const b = tall.mid(first, free(first)) + sum(others.slice(0, rows).map(tall.row))
      for (let heads = 3; heads <= 12; heads++) {
        const c = rail + sum(others.slice(rows + cards, rows + cards + heads).map(tall.line))
        const top = Math.max(a, b, c)
        const cost = 3 * top - a - b - c + Math.abs(top - 1150) * 0.3
        if (cost < best.cost) best = { rows, cards, heads, cost }
      }
    }
  return best
}
