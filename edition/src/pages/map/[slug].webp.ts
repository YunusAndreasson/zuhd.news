import { webp } from '../../lib/images'
import type { InferGetStaticPropsType, APIContext } from 'astro'
import { frame } from '../../lib/map'
import { mapPaths } from '../../lib/map-paths'
import { MAP } from '../../lib/size'
import { paint } from '../../lib/terrain'
export const getStaticPaths = mapPaths
export const GET = async ({ props }: APIContext<InferGetStaticPropsType<typeof getStaticPaths>>) =>
  webp(await paint(frame(props.view, ...MAP)))
