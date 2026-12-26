// Article IDs are used in both asset paths and fragment identifiers.
export const SLUG = /^\d{4}-\d{2}-\d{2}-[a-z0-9][a-z0-9-]{0,120}$/

// The day page contains the full story. Only redirect if its exact anchor
// still exists, so withdrawn articles and mistyped URLs keep their 404.
export async function archiveRedirect({ request, env }, slug) {
  if (!SLUG.test(slug)) return null
  const destination = new URL(request.url)
  destination.pathname = `/day/${slug.slice(0, 10)}`
  const day = await env.ASSETS.fetch(new URL(destination.pathname, destination))
  if (!day.ok || !(await day.text()).includes(`id="${slug}"`)) return null
  destination.hash = slug
  return Response.redirect(destination.href, 301)
}
