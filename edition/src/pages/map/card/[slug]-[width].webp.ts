import { webp } from '../../../lib/images'
import type { APIContext, InferGetStaticPropsType } from 'astro'
import { learn } from '../../../lib/learn'
import { stories } from '../../../lib/edition'
import { frame, placed, storyView } from '../../../lib/map'
import { MAP, cardWidths } from '../../../lib/size'
import { composite } from '../../../lib/terrain'

// Cards repeat on many pages. Keep the labels and markers as live SVG, but draw the
// unchanging borders once with the terrain, instead of embedding long paths in every card.
export const getStaticPaths = () =>
  stories
    .filter((s) => !learn(s).photo && placed(s))
    .flatMap((s) =>
      cardWidths.map((width) => ({
        params: { slug: s.slug, width: String(width) },
        props: { view: storyView(s), width },
      })),
    )
export const GET = async ({
  props: { view, width },
}: APIContext<InferGetStaticPropsType<typeof getStaticPaths>>) =>
  webp(await composite(frame(view, ...MAP), width, false))
