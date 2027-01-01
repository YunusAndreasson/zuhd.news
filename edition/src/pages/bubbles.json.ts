import { bubbleCountries, first, type BubbleRow } from '../lib/world'
import { country, region } from '../lib/regions'
export const GET = () =>
  Response.json({
    first,
    rows: bubbleCountries.map(([cc, c]): BubbleRow => [
      cc,
      country(cc),
      region(cc)!,
      c.population!,
      c.income!,
      c.life!,
      c.child ?? [],
      c.births ?? [],
    ]),
  })
