import { webp } from '../../../lib/images'
import type { APIContext, InferGetStaticPropsType } from 'astro'
import { frame } from '../../../lib/map'
import { mapPaths } from '../../../lib/map-paths'
import { MAP, mapWidths } from '../../../lib/size'
import { composite } from '../../../lib/terrain'

export const getStaticPaths = () =>
  mapPaths().flatMap(({ params, props }) =>
    mapWidths.map((width) => ({
      params: { ...params, width: String(width) },
      props: { ...props, width },
    })),
  )
export const GET = async ({
  props: { view, width },
}: APIContext<InferGetStaticPropsType<typeof getStaticPaths>>) =>
  webp(await composite(frame(view, ...MAP), width, true))
