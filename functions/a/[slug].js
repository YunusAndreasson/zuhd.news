import { archiveRedirect } from '../../shared/archive-route.js'

export async function onRequestGet(context) {
  const page = await context.next()
  if (page.status !== 404) return page
  return (await archiveRedirect(context, String(context.params.slug ?? ''))) ?? page
}

export const onRequestHead = onRequestGet
