import { COUNTRY_DATA } from '../../../shared/countries/country-data'
import { CC_TO_TOPOJSON_NAME, codeFromTopojsonName } from '../../../shared/countries/iso'

// Four regions, as Gapminder draws them, and one colour each on every page.
export const regions = {
  africa: 'Africa',
  americas: 'The Americas',
  asia: 'Asia and the Pacific',
  europe: 'Europe',
} as const
export type Region = keyof typeof regions

const regionOf = (sub: string | null): Region | undefined =>
  !sub
    ? undefined
    : sub.includes('Africa')
      ? 'africa'
      : /America|Caribbean/.test(sub)
        ? 'americas'
        : sub.includes('Europe')
          ? 'europe'
          : /Asia|Australia|Melanesia/.test(sub)
            ? 'asia'
            : undefined

const byCode = new Map<string, Region>()
for (const [name, data] of Object.entries(COUNTRY_DATA)) {
  const cc = codeFromTopojsonName(name)
  const region = regionOf(data.region)
  if (cc && region) byCode.set(cc, region)
}
for (const cc of ['SG', 'HK', 'MO', 'BH', 'MV', 'TW', 'PS']) if (!byCode.has(cc)) byCode.set(cc, 'asia')
for (const cc of ['EU', 'MT', 'MC', 'SM', 'AD', 'LI', 'VA', 'XK'])
  if (!byCode.has(cc)) byCode.set(cc, 'europe')
export const region = (cc: string | null | undefined) => (cc ? byCode.get(cc) : undefined)

const names: Record<string, string> = {
  BA: 'Bosnia and Herzegovina',
  CF: 'Central African Republic',
  CD: 'DR Congo',
  DO: 'Dominican Republic',
  GQ: 'Equatorial Guinea',
  SB: 'Solomon Islands',
  SS: 'South Sudan',
  EH: 'Western Sahara',
  US: 'United States',
  FK: 'Falkland Islands',
  EU: 'European Union',
  SG: 'Singapore',
  HK: 'Hong Kong',
  BH: 'Bahrain',
  MV: 'Maldives',
}
export const country = (cc: string) => names[cc] ?? CC_TO_TOPOJSON_NAME[cc] ?? cc
/** The name inside a sentence: "in the United States". */
export const inSentence = (cc: string) =>
  (/^(US|GB|AE|NL|PH|CF|DO|BS|SB|GM)$/.test(cc) ? 'the ' : '') + country(cc)
export const facts = (cc: string) => COUNTRY_DATA[CC_TO_TOPOJSON_NAME[cc]]
