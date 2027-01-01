import { events, stories } from './edition'
import { countryView, eventView, placed, storyView } from './map'
import { pages } from './world'
export const mapPaths = () => [
  ...stories
    .filter((s) => placed(s))
    .map((s) => ({ params: { slug: s.slug }, props: { view: storyView(s) } })),
  ...events.flatMap((e) => {
    const view = eventView(e)
    return view ? [{ params: { slug: e.id }, props: { view } }] : []
  }),
  ...pages.flatMap((cc) => {
    const view = countryView(cc)
    return view ? [{ params: { slug: cc.toLowerCase() }, props: { view } }] : []
  }),
]
