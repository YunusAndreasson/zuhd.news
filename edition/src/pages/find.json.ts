import { fortnight } from '../lib/edition'
import { people } from '../lib/format'
import { brief, change, measures, unusual } from '../lib/measures'
import { country, facts } from '../lib/regions'
import { trust } from '../lib/site'
import { pages as countries, peopleIn } from '../lib/world'

/** What search can open besides a story: kind, name, address, what stands beside it, other names. */
export type Place = [
  kind: 'country' | 'series' | 'page',
  name: string,
  href: string,
  note: string,
  also: string,
]

const told = Map.groupBy(fortnight, (p) => p.cc)
const stories = (cc: string) => told.get(cc)?.length ?? 0
// Names people type that the official one does not contain.
const also: Record<string, string> = {
  US: 'USA U.S. America',
  GB: 'UK U.K. Britain England Scotland Wales',
  AE: 'UAE U.A.E. Dubai Emirates',
  TR: 'Turkey Istanbul',
  PS: 'Palestine Gaza West Bank Jerusalem',
  CD: 'DRC Congo',
  NL: 'Holland',
  MM: 'Burma',
  CI: 'Ivory Coast',
  CZ: 'Czech Republic',
}
const wares: Record<string, string> = { brent: 'oil', wti: 'oil', btc: 'BTC', eth: 'ETH' }
const series = (m: (typeof measures)[number], note = brief(m)): Place => [
  'series',
  m.label,
  '/data#' + encodeURIComponent(m.id),
  note,
  wares[m.id] ?? '',
]
const pages: Record<string, [name: string, also: string]> = {
  '/': ['Front page', 'home'],
  '/latest': ['Latest news', 'new today'],
  '/ahead': ['Coming up', 'calendar next week ahead'],
  '/politics': ['Politics', ''],
  '/economy': ['Economy', 'business'],
  '/science': ['Science', 'health climate'],
  '/tech': ['Technology', ''],
  '/ai': ['AI', 'models labs artificial intelligence'],
  '/world': ['The world', 'population income life expectancy'],
  '/markets': ['Markets', 'stocks shares prices'],
  '/atlas': ['Map', 'atlas'],
  '/charts': ['Charts', 'graphs'],
  '/data': ['Data', 'series numbers'],
  '/country': ['Countries', ''],
  ...Object.fromEntries(Object.entries(trust).map(([id, name]) => ['/' + id, [name, '']])),
}

export const GET = () =>
  Response.json({
    places: [
      ...countries
        .toSorted((a, b) => stories(b) - stories(a) || peopleIn(b) - peopleIn(a))
        .map((cc): Place => {
          const n = stories(cc)
          const note = n
            ? `${n} ${n === 1 ? 'story' : 'stories'} in two weeks`
            : people(peopleIn(cc)) + ' people'
          return [
            'country',
            country(cc),
            '/country/' + cc,
            note,
            [facts(cc)?.capital, also[cc]].filter(Boolean).join(' '),
          ]
        }),
      // What people look up is named like a country or a person, and would pass for their page.
      ...measures.filter((m) => m.kind !== 'attention').map((m) => series(m)),
      ...Object.entries(pages).map(([href, [name, more]]): Place => ['page', name, href, '', more]),
    ],
    /** The series that have just moved furthest from their habit, for a reader who has typed nothing. */
    moved: unusual
      .filter((m) => m.kind !== 'odds')
      .slice(0, 3)
      .map((m) => series(m, brief(m) + ', ' + change(m, -2).text)),
  })
