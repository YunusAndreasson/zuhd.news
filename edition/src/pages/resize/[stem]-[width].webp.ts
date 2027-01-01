import type { APIContext, InferGetStaticPropsType } from 'astro'
import { hash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { stories } from '../../lib/edition'
import { cached, webp } from '../../lib/images'
import { learn } from '../../lib/learn'
import { photoWidths } from '../../lib/size'

export function getStaticPaths() {
  const photos = new Map<string, number>()
  for (const story of stories) {
    const photo = learn(story).photo
    if (photo) photos.set(photo.file, photo.width)
  }
  return [...photos].flatMap(([file, original]) =>
    photoWidths
      .filter((width) => width < original)
      .map((width) => ({
        params: { stem: file.replace(/\.webp$/, ''), width: String(width) },
        props: { file, width },
      })),
  )
}

export const GET = async ({
  props: { file, width },
}: APIContext<InferGetStaticPropsType<typeof getStaticPaths>>) => {
  const source = readFileSync('public/photo/' + file)
  return webp(
    await cached(['photo', hash('sha256', source), width], () =>
      sharp(source).resize(width).webp({ quality: 75 }).toBuffer(),
    ),
  )
}
