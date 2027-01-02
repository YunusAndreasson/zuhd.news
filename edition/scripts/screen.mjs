// No picture is printed that shows a woman without hijab, or anything else indecent. A small model looks at every
// picture twice: at the small copy, before the picture editor is offered it, and at the file as it will be printed.
//
// What it says is kept with the picture in the library, so each is looked at once. A picture nobody has looked at
// is treated as one that may not be printed: no answer is never a yes.
import sharp from 'sharp'
import { see } from './see.mjs'
import { HAIKU } from '../../scripts/lib/models.js'

/** Goes up when the question changes, and every picture is looked at again. */
export const RULE = 1
const ASK = `You check photographs for a Muslim newspaper before they are printed. Below are numbered photographs. Look at each one closely, also at its edges, its background, and at people on screens, posters, paintings, statues and packaging.

For each give:

"who": in at most 12 words, the people you can make out, or "nobody".
"women": a list with every woman and every girl of about ten or older, each on her own, also those in the background, cut off by the edge or seen from behind. Somebody near enough to be looked at who may be a woman goes in the list too. Ten or more alike, such as a crowd, may be one entry for the least covered of them. Leave out tiny figures in a street, a square or a landscape of whom no face, hair or bare skin can be told, and hands of which nobody else is seen. For each:
  "where": at most 6 words.
  "hair": "covered" only if a scarf or veil, or a closed protective hood, lies over all of her hair and her ears. "shows" if any hair or an ear can be seen, or if she wears a hat, a cap, a helmet, a crown, a turban or an ornament instead. "unsure" if you cannot tell.
  "neck": "covered", "shows" or "unsure".
  "body": "covered" if loose clothes leave only face and hands bare, "shows" if arms, legs or chest are bare or the clothes are tight, or "unsure".
"indecent": "" or, in at most 8 words, what else a Muslim family should not be shown: nakedness, a man in swimwear, in underwear or without a shirt, kissing or anything sexual, somebody drinking alcohol or a picture advertising it, gambling, a corpse, blood or open wounds. Weapons, ships, soldiers and damaged buildings are ordinary news and not indecent.

Judge only what can be seen, not who the person is or where it was taken.

Return only JSON, with every photograph in it: {"photos":[{"n":1,"who":"","women":[{"where":"","hair":"","neck":"","body":""}],"indecent":""}]}`

/** What is against printing it, or an empty text. Anything but a clear answer is against it. */
export const fault = ({ women, indecent }) => {
  if (!Array.isArray(women) || typeof indecent !== 'string') return 'no clear answer'
  const bare = women.find((w) => ['hair', 'neck', 'body'].some((part) => w?.[part] !== 'covered'))
  return bare ? `a woman without hijab: ${bare.where ?? 'somewhere'}` : indecent.trim()
}

/** Whether a picture may be printed, as far as is known: true, false, or null if nobody has looked at it. */
export const cleared = (p) => (p?.screen?.rule === RULE ? p.screen.ok : null)
/** Whether it passed the last look too. Nothing else is printed. */
export const printable = (p) => cleared(p) === true && p.screen.last === true

/**
 * Look at pictures. Returns an answer for each, in the same order, and null where there was none.
 * @param {Buffer[]} list
 * @param {{ timeFor: () => number, side?: number, together?: number, model?: string }} options `side`: the longest
 *   side they are shown in. `together`: how many with one question; with more than six, small figures are missed
 * @returns {Promise<({ rule: number, ok: boolean, who: string, why?: string } | null)[]>}
 */
export async function screen(list, { timeFor, side = 800, together = 6, model = HAIKU }) {
  const out = list.map(() => null)
  const look = async (some) => {
    const timeout = timeFor()
    if (!timeout) return
    const parts = [ASK]
    for (const [k, i] of some.entries())
      parts.push(
        `Photograph ${k + 1}:`,
        await sharp(list[i])
          .rotate()
          .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
          .flatten({ background: '#fff' })
          .jpeg({ quality: 85 })
          .toBuffer(),
      )
    const res = await see(parts, { model, timeout, what: 'screen' })
    if (res.error) console.error('  screen:', res.error)
    for (const a of Array.isArray(res.out?.photos) ? res.out.photos : []) {
      const i = some[a.n - 1]
      if (i === undefined) continue
      const why = fault(a)
      out[i] = { rule: RULE, ok: !why, who: String(a.who ?? '').slice(0, 120), ...(why && { why }) }
    }
  }
  const all = list.map((_, i) => i)
  const groups = (some) =>
    Array.from({ length: Math.ceil(some.length / together) }, (_, g) =>
      some.slice(g * together, (g + 1) * together),
    )
  await Promise.all(groups(all).map(look))
  // One bad answer spoils its group, so what has none is shown once more.
  await Promise.all(groups(all.filter((i) => !out[i])).map(look))
  return out
}
